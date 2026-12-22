'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useDashboardSession } from '../../lib/session-context.jsx';
import { invokeDashboardFunction } from '../../lib/edge-client.mjs';
import { useLiveRefresh } from '../../lib/use-live-refresh.mjs';
import { fetchAllRows } from '../../lib/paging.mjs';
import { istDayRangeUtc, toIstDateString } from '../../lib/ist.mjs';
import {
  IST_TIME_ZONE,
  formatRupees,
  formatDateTime,
  formatRelativeTime,
  formatDuration,
  formatCount,
} from '../../lib/format.mjs';
import {
  HOLD_TO_CONFIRM_MS,
  TOAST_MS,
  creditViewMode,
  canRecordTopup,
  canSeeCreditAlerts,
  canSeeCreditGuard,
  canSeeCreditLedger,
  validateTopupForm,
  buildWalletTopupBody,
  generateIdempotencyKey,
  buildTopupConsequence,
  mapWalletError,
  formatDaysCredit,
  buildCreditViewModel,
} from '../../lib/credit.mjs';

const EMPTY_FORM = {
  amount: '',
  gst_amount: '',
  reference: '',
  note: '',
};

const LOAD_ERROR_COPY = 'We couldn’t load this. Check your connection and try again.';
const NO_PERMISSION_COPY =
  'You don’t have permission to view this page. Ask an owner, manager, or admin for access.';
const OFFLINE_COPY = 'Connection lost. Showing the last loaded data. Changes are turned off.';
const SUPPORT_COPY = 'If it keeps happening, contact your administrator or support.';
const FOOTER_TIMEZONE_COPY = 'All times shown in IST.';
const HONESTY_CREDIT_NEVER_STOPS =
  'Incoming calls pause automatically when the balance reaches the negative grace limit and resume after a top-up. An admin can also pause or resume the phone line from the Agent page. Alerts repeat below the low-credit level, at about one day of credit left, at zero and within the negative grace limit.';
const HONESTY_RATE_ONLY =
  'Only the client rate is stored. Provider cost and margin are not stored in the database and are never shown here.';
const HONESTY_GST =
  'GST is recorded on the top-up entry and invoiced outside the dashboard; it is not added to the credit balance.';
const HONESTY_EMAIL =
  'Email alerts use the HTTPS email sender (Resend). The dashboard records job status and whether the provider accepted a message; it does not confirm inbox delivery or verify the sender from the browser.';
const HONESTY_DIGEST =
  'The daily summary email sends only when enabled at the client’s chosen time.';
const AGENT_NOTE =
  'Credit is topped up by an admin. Charges, top-ups and alert settings are available to the owner or manager.';
const MANAGER_NOTE = 'Pay via UPI QR and submit your payment reference. Credits are added after admin verification.';
const VIEWER_NOTE = 'Viewer accounts are read-only.';

const UPI_ID = 'kpabhi7@axl';
const PAYEE_NAME = 'Nataraj Electricals';
const GST_RATE = 0.18;
const REQUEST_COLUMNS =
  'id, requested_by, amount, gst_amount, total_amount, reference, note, status, reviewed_by, reviewed_at, created_at';

function roundMoney(value) {
  return Math.round(Number(value) * 100) / 100;
}

function calculateGst(amount) {
  const numeric = Number(amount);
  if (!Number.isFinite(numeric) || numeric <= 0) return 0;
  return roundMoney(numeric * GST_RATE);
}

function buildUpiUri(total) {
  const amount = Number(total);
  const am = Number.isFinite(amount) && amount > 0 ? amount.toFixed(2) : '';
  const params = new URLSearchParams();
  params.set('pa', UPI_ID);
  params.set('pn', PAYEE_NAME);
  if (am) params.set('am', am);
  params.set('cu', 'INR');
  params.set('tn', 'Nataraj credits');
  return `upi://pay?${params.toString()}`;
}

const WALLET_ENTRY_COLUMNS =
  'id, kind, amount, gst_amount, reference, note, call_id, created_by, created_at';
const CALL_COLUMNS = 'id, started_at, duration_sec, billed_minutes, charge, direction, outcome';
const PROFILE_COLUMNS = 'id, full_name';
const SETTINGS_COLUMNS =
  'low_balance_amount, negative_grace, alert_email, alert_whatsapp, digest_enabled, digest_time';
const JOB_RUN_COLUMNS = 'id, job, started_at, ok, detail';

const MODE_ROLE_LABELS = {
  admin: 'Admin',
  manager: 'Manager',
  agent: 'Branch staff',
  viewer: 'Viewer · read-only',
};

const EMPTY_SECTION_ERRORS = {
  summary: '',
  ledger: '',
  alerts: '',
  guard: '',
  calls: '',
};

function usageWindowStartIso(nowMs) {
  try {
    const fromDate = new Date(nowMs - 29 * 24 * 60 * 60 * 1000);
    const ymd = toIstDateString(fromDate);
    if (!ymd) return null;
    const range = istDayRangeUtc(ymd);
    return range ? range.fromUtc : null;
  } catch {
    return null;
  }
}

function directionLabel(direction) {
  if (direction === 'inbound') return 'Inbound';
  if (direction === 'outbound' || direction === 'outbound_callback') return 'Outbound callback';
  return '—';
}

function dailySummaryLabel(settings) {
  if (!settings || settings.digest_enabled !== true) return 'Off';
  const rawTime = typeof settings.digest_time === 'string' ? settings.digest_time.trim() : '';
  if (rawTime.length === 0) return 'On — time not set';
  const time = rawTime.length > 5 ? rawTime.slice(0, 5) : rawTime;
  return `On — daily at ${time} IST`;
}

function alertEmailLabel(settings) {
  const email =
    settings && typeof settings.alert_email === 'string' ? settings.alert_email.trim() : '';
  if (email.length === 0) return 'Not set — email alerts are not sent until an address is set';
  return email;
}

function StatusIcon({ ok }) {
  return (
    <svg
      className="p8-chip-icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {ok ? <path d="m5 12 4 4L19 6" /> : <><path d="M12 8v5" /><path d="M12 16h.01" /></>}
    </svg>
  );
}

function LedgerLiveRefresh({ client, load }) {
  useLiveRefresh(client, ['wallet_entries'], load);
  return null;
}

export default function CreditPage() {
  const { client, profile, status } = useDashboardSession();
  const role = profile?.role;
  const mode = creditViewMode(role);
  const canTopup = mode !== null && canRecordTopup(mode);
  const canLedger = mode !== null && canSeeCreditLedger(mode);
  const canAlerts = mode !== null && canSeeCreditAlerts(mode);
  const canGuard = mode !== null && canSeeCreditGuard(mode);
  const canRequestTopup = mode === 'manager';
  const canReviewRequests = mode === 'admin';
  const canResetCredits = mode === 'admin';

  const [summary, setSummary] = useState(null);
  const [entries, setEntries] = useState([]);
  const [callsById, setCallsById] = useState({});
  const [profilesById, setProfilesById] = useState({});
  const [settings, setSettings] = useState(null);
  const [jobRun, setJobRun] = useState(null);
  const [sectionErrors, setSectionErrors] = useState({ ...EMPTY_SECTION_ERRORS });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadedOnce, setLoadedOnce] = useState(false);
  const [lastLoadedAt, setLastLoadedAt] = useState(null);
  const [online, setOnline] = useState(true);
  const [chargesView, setChargesView] = useState('day');
  const [expandedDates, setExpandedDates] = useState({});
  const [liveMessage, setLiveMessage] = useState('');
  const [showNewItems, setShowNewItems] = useState(false);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [form, setForm] = useState({ ...EMPTY_FORM });
  const [fieldErrors, setFieldErrors] = useState({});
  const [formSummaryError, setFormSummaryError] = useState('');
  const [step, setStep] = useState('form');
  const [validatedValue, setValidatedValue] = useState(null);
  const [keyboardStep, setKeyboardStep] = useState(false);
  const [holding, setHolding] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [toast, setToast] = useState('');
  const [requests, setRequests] = useState([]);
  const [requestsError, setRequestsError] = useState('');
  const [requestsActionError, setRequestsActionError] = useState('');
  const [reviewingId, setReviewingId] = useState(null);
  const [requestDialogOpen, setRequestDialogOpen] = useState(false);
  const [requestForm, setRequestForm] = useState({ amount: '', reference: '', note: '' });
  const [requestError, setRequestError] = useState('');
  const [requestSaving, setRequestSaving] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [qrError, setQrError] = useState('');
  const [resetDialogOpen, setResetDialogOpen] = useState(false);
  const [resetSaving, setResetSaving] = useState(false);
  const [resetError, setResetError] = useState('');
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState('');
  const [editAmount, setEditAmount] = useState('');
  const [clearDialogOpen, setClearDialogOpen] = useState(false);
  const [clearSaving, setClearSaving] = useState(false);
  const [clearError, setClearError] = useState('');

  const requestSeqRef = useRef(0);
  const loadedOnceRef = useRef(false);
  const mountedRef = useRef(true);
  const savingRef = useRef(false);
  const hadOpenRef = useRef(false);
  const livePendingRef = useRef(false);
  const dialogRef = useRef(null);
  const openerRef = useRef(null);
  const amountInputRef = useRef(null);
  const confirmButtonRef = useRef(null);
  const holdTimerRef = useRef(null);
  const toastTimerRef = useRef(null);
  const idempotencyKeyRef = useRef(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      requestSeqRef.current += 1;
      if (holdTimerRef.current !== null) {
        clearTimeout(holdTimerRef.current);
        holdTimerRef.current = null;
      }
      if (toastTimerRef.current !== null) {
        clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const updateOnline = () => {
      setOnline(typeof navigator === 'undefined' || navigator.onLine !== false);
    };
    updateOnline();
    window.addEventListener('online', updateOnline);
    window.addEventListener('offline', updateOnline);
    return () => {
      window.removeEventListener('online', updateOnline);
      window.removeEventListener('offline', updateOnline);
    };
  }, []);

  const load = useCallback(async () => {
    if (!client || status !== 'active' || mode === null) return null;
    const seq = requestSeqRef.current + 1;
    requestSeqRef.current = seq;
    if (!loadedOnceRef.current) setLoading(true);
    else setRefreshing(true);
    try {
      if (mode === 'agent') {
        const result = await invokeDashboardFunction(client, 'wallet-summary', {});
        if (!mountedRef.current || seq !== requestSeqRef.current) return null;
        if (result && result.ok && result.data && result.data.ok === true) {
          setSummary(result.data);
          setSectionErrors((prev) => ({ ...prev, summary: '' }));
          setLastLoadedAt(new Date().toISOString());
          return result.data;
        }
        setSectionErrors((prev) => ({ ...prev, summary: LOAD_ERROR_COPY }));
        return null;
      }

      const usageFrom = usageWindowStartIso(Date.now());
      const buildUsageQuery = () => {
        const base = client
          .from('wallet_entries')
          .select(WALLET_ENTRY_COLUMNS)
          .eq('kind', 'usage')
          .order('created_at', { ascending: false })
          .order('id', { ascending: true });
        return usageFrom ? base.gte('created_at', usageFrom) : base;
      };

      const summaryPromise = invokeDashboardFunction(client, 'wallet-summary', {});
      const usagePromise = fetchAllRows(buildUsageQuery);
      const topupPromise = client
        .from('wallet_entries')
        .select(WALLET_ENTRY_COLUMNS)
        .eq('kind', 'topup')
        .eq('history_cleared', false)
        .order('created_at', { ascending: false })
        .limit(50);
      const adjustmentPromise = client
        .from('wallet_entries')
        .select(WALLET_ENTRY_COLUMNS)
        .in('kind', ['adjustment', 'refund'])
        .order('created_at', { ascending: false })
        .limit(20);
      const alertsPromise = canAlerts
        ? client.from('settings').select(SETTINGS_COLUMNS).eq('id', 1).maybeSingle()
        : Promise.resolve({ data: null, error: null });
      const guardPromise = canGuard
        ? client
            .from('job_runs')
            .select(JOB_RUN_COLUMNS)
            .eq('job', 'wallet-guard')
            .order('started_at', { ascending: false })
            .limit(1)
            .maybeSingle()
        : Promise.resolve({ data: null, error: null });
      const requestsPromise =
        mode === 'admin' || mode === 'manager'
          ? client
              .from('topup_requests')
              .select(REQUEST_COLUMNS)
              .order('created_at', { ascending: false })
              .limit(50)
          : Promise.resolve({ data: [], error: null });

      const [summaryRes, usageRes, topupRes, adjRes, alertsRes, guardRes, requestsRes] =
        await Promise.allSettled([
          summaryPromise,
          usagePromise,
          topupPromise,
          adjustmentPromise,
          alertsPromise,
          guardPromise,
          requestsPromise,
        ]);
      if (!mountedRef.current || seq !== requestSeqRef.current) return null;

      const nextErrors = { summary: '', ledger: '', alerts: '', guard: '' };
      let anySuccess = false;
      let refreshedSummary = null;

      if (
        summaryRes.status === 'fulfilled' &&
        summaryRes.value &&
        summaryRes.value.ok &&
        summaryRes.value.data &&
        summaryRes.value.data.ok === true
      ) {
        refreshedSummary = summaryRes.value.data;
        setSummary(refreshedSummary);
        anySuccess = true;
      } else {
        nextErrors.summary = LOAD_ERROR_COPY;
      }

      const usageOk =
        usageRes.status === 'fulfilled' &&
        usageRes.value &&
        !usageRes.value.error &&
        Array.isArray(usageRes.value.data);
      const topupOk =
        topupRes.status === 'fulfilled' &&
        topupRes.value &&
        !topupRes.value.error &&
        Array.isArray(topupRes.value.data);
      const adjOk =
        adjRes.status === 'fulfilled' &&
        adjRes.value &&
        !adjRes.value.error &&
        Array.isArray(adjRes.value.data);

      if (usageOk && topupOk && adjOk) {
        const usageRows = usageRes.value.data;
        const topupRows = topupRes.value.data;
        const adjRows = adjRes.value.data;
        setEntries([...usageRows, ...topupRows, ...adjRows]);
        anySuccess = true;

        const creatorIds = [];
        const seen = new Set();
        for (const row of [...topupRows, ...adjRows]) {
          if (
            row &&
            typeof row.created_by === 'string' &&
            row.created_by.length > 0 &&
            !seen.has(row.created_by)
          ) {
            seen.add(row.created_by);
            creatorIds.push(row.created_by);
          }
        }
        if (creatorIds.length > 0) {
          try {
            const profileResult = await client
              .from('profiles')
              .select(PROFILE_COLUMNS)
              .in('id', creatorIds);
            if (!mountedRef.current || seq !== requestSeqRef.current) return null;
            if (profileResult && !profileResult.error && Array.isArray(profileResult.data)) {
              const nextProfiles = {};
              for (const profileRow of profileResult.data) {
                if (profileRow && typeof profileRow.id === 'string') {
                  nextProfiles[profileRow.id] = profileRow;
                }
              }
              setProfilesById(nextProfiles);
            }
          } catch {
            // Recorded-by names are optional; the ledger rows stay visible.
          }
        } else {
          setProfilesById({});
        }
      } else {
        nextErrors.ledger = LOAD_ERROR_COPY;
      }

      if (canAlerts) {
        if (alertsRes.status === 'fulfilled' && alertsRes.value && !alertsRes.value.error) {
          setSettings(
            alertsRes.value.data && typeof alertsRes.value.data === 'object'
              ? alertsRes.value.data
              : {},
          );
          anySuccess = true;
        } else {
          nextErrors.alerts = LOAD_ERROR_COPY;
        }
      } else {
        setSettings(null);
      }

      if (canGuard) {
        if (guardRes.status === 'fulfilled' && guardRes.value && !guardRes.value.error) {
          setJobRun(
            guardRes.value.data && typeof guardRes.value.data === 'object'
              ? guardRes.value.data
              : null,
          );
          anySuccess = true;
        } else {
          nextErrors.guard = LOAD_ERROR_COPY;
        }
      } else {
        setJobRun(null);
      }

      if (mode === 'admin' || mode === 'manager') {
        if (
          requestsRes.status === 'fulfilled' &&
          requestsRes.value &&
          !requestsRes.value.error &&
          Array.isArray(requestsRes.value.data)
        ) {
          const requestRows = requestsRes.value.data;
          setRequests(requestRows);
          setRequestsError('');
          const requesterIds = [];
          const seenRequesters = new Set();
          for (const row of requestRows) {
            if (
              row &&
              typeof row.requested_by === 'string' &&
              row.requested_by.length > 0 &&
              !seenRequesters.has(row.requested_by)
            ) {
              seenRequesters.add(row.requested_by);
              requesterIds.push(row.requested_by);
            }
          }
          if (requesterIds.length > 0) {
            try {
              const profileResult = await client
                .from('profiles')
                .select(PROFILE_COLUMNS)
                .in('id', requesterIds);
              if (mountedRef.current && profileResult && !profileResult.error && Array.isArray(profileResult.data)) {
                setProfilesById((prev) => {
                  const next = { ...prev };
                  for (const profileRow of profileResult.data) {
                    if (profileRow && typeof profileRow.id === 'string') {
                      next[profileRow.id] = profileRow;
                    }
                  }
                  return next;
                });
              }
            } catch {
              // Requester names are optional.
            }
          }
        } else {
          setRequestsError('Could not load payment requests.');
        }
      } else {
        setRequests([]);
        setRequestsError('');
      }

      setSectionErrors((prev) => ({
        ...prev,
        ...nextErrors,
        calls: prev.calls,
      }));
      if (anySuccess) setLastLoadedAt(new Date().toISOString());
      return refreshedSummary;
    } catch {
      if (mountedRef.current && seq === requestSeqRef.current) {
        setSectionErrors((prev) => ({ ...prev, summary: LOAD_ERROR_COPY }));
      }
      return null;
    } finally {
      if (mountedRef.current && seq === requestSeqRef.current) {
        setLoading(false);
        setRefreshing(false);
        setLoadedOnce(true);
        loadedOnceRef.current = true;
        if (livePendingRef.current) {
          livePendingRef.current = false;
          setLiveMessage('Credit activity updated.');
          if (typeof window !== 'undefined' && window.scrollY > 80) setShowNewItems(true);
        }
      }
    }
  }, [client, status, mode, canAlerts, canGuard]);

  useEffect(() => {
    if (status === 'active' && client && mode !== null) {
      load();
    }
  }, [status, client, mode, load]);

  useEffect(() => {
    if (mode === null) {
      requestSeqRef.current += 1;
      setSummary(null);
      setEntries([]);
      setSettings(null);
      setJobRun(null);
      setLoading(false);
      setRefreshing(false);
      setSectionErrors({ ...EMPTY_SECTION_ERRORS });
    }
  }, [mode]);

  const handleLiveRefresh = useCallback(() => {
    livePendingRef.current = true;
    load();
  }, [load]);

  const view = useMemo(
    () =>
      buildCreditViewModel({
        summary: summary || {},
        entries,
        callsById,
        profilesById,
        settings: canAlerts ? settings : null,
        role: mode || '',
      }),
    [summary, entries, callsById, profilesById, settings, canAlerts, mode],
  );

  const fetchCallsForDay = useCallback(
    async (day) => {
      if (!client) return;
      const ids = [];
      for (const call of day.calls) {
        if (
          call &&
          typeof call.call_id === 'string' &&
          call.call_id.length > 0 &&
          !callsById[call.call_id]
        ) {
          ids.push(call.call_id);
        }
      }
      if (ids.length === 0) return;
      const uniqueIds = Array.from(new Set(ids));
      setSectionErrors((prev) => ({ ...prev, calls: '' }));
      try {
        const result = await client
          .from('v_calls_masked')
          .select(CALL_COLUMNS)
          .in('id', uniqueIds);
        if (!mountedRef.current) return;
        if (result && !result.error && Array.isArray(result.data)) {
          setCallsById((prev) => {
            const next = { ...prev };
            for (const row of result.data) {
              if (row && typeof row.id === 'string') next[row.id] = row;
            }
            return next;
          });
        } else {
          setSectionErrors((prev) => ({ ...prev, calls: LOAD_ERROR_COPY }));
        }
      } catch {
        if (mountedRef.current) {
          setSectionErrors((prev) => ({ ...prev, calls: LOAD_ERROR_COPY }));
        }
      }
    },
    [client, callsById],
  );

  const toggleDay = (day) => {
    const isOpen = expandedDates[day.date] === true;
    setExpandedDates((prev) => ({ ...prev, [day.date]: !isOpen }));
    if (!isOpen) fetchCallsForDay(day);
  };

  const clearHold = useCallback(() => {
    if (holdTimerRef.current !== null) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    setHolding(false);
  }, []);

  const resetDialogState = useCallback(() => {
    setForm({ ...EMPTY_FORM });
    setFieldErrors({});
    setFormSummaryError('');
    setStep('form');
    setValidatedValue(null);
    setKeyboardStep(false);
    setSaveError('');
    idempotencyKeyRef.current = null;
  }, []);

  const closeDialog = useCallback(() => {
    if (savingRef.current) return;
    clearHold();
    setDialogOpen(false);
    resetDialogState();
  }, [clearHold, resetDialogState]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialogOpen) {
      if (dialog) {
        if (typeof dialog.showModal === 'function') {
          if (!dialog.open) {
            try {
              dialog.showModal();
            } catch {
              if (typeof dialog.setAttribute === 'function') dialog.setAttribute('open', '');
            }
          }
        } else if (typeof dialog.setAttribute === 'function') {
          dialog.setAttribute('open', '');
        }
      }
      const firstField = amountInputRef.current;
      if (firstField && typeof firstField.focus === 'function') firstField.focus();
    } else {
      if (dialog) {
        if (typeof dialog.close === 'function' && dialog.open) {
          try {
            dialog.close();
          } catch {
            // Ignore close errors on browsers without full dialog support.
          }
        } else if (typeof dialog.removeAttribute === 'function') {
          dialog.removeAttribute('open');
        }
      }
      if (hadOpenRef.current) {
        const opener = openerRef.current;
        if (opener && typeof opener.focus === 'function') opener.focus();
      }
    }
    hadOpenRef.current = dialogOpen;
  }, [dialogOpen]);

  useEffect(() => {
    if (dialogOpen && step === 'confirm' && keyboardStep) {
      const target = confirmButtonRef.current;
      if (target && typeof target.focus === 'function') target.focus();
    }
  }, [dialogOpen, step, keyboardStep]);

  const openDialog = () => {
    if (!canTopup || savingRef.current || !online) return;
    clearHold();
    resetDialogState();
    setDialogOpen(true);
  };

  const handleDialogKeyDown = (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      if (savingRef.current) return;
      closeDialog();
      return;
    }
    if (event.key !== 'Tab' || !dialogRef.current) return;
    const focusable = dialogRef.current.querySelectorAll(
      'button:not([disabled]), input:not([disabled]), a[href], select:not([disabled]), textarea:not([disabled])',
    );
    if (focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      if (typeof last.focus === 'function') last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      if (typeof first.focus === 'function') first.focus();
    }
  };

  const handleFieldChange = (field) => (event) => {
    const value = event.target.value;
    setForm((current) => {
      if (field === 'amount') {
        const numeric = Number(value);
        const gst =
          value.trim() !== '' && Number.isFinite(numeric) && numeric > 0
            ? (Math.round(numeric * 0.18 * 100) / 100).toFixed(2)
            : '';
        return { ...current, amount: value, gst_amount: gst };
      }
      return { ...current, [field]: value };
    });
    setFieldErrors((current) => {
      if (!current[field] && !(field === 'amount' && current.gst_amount)) return current;
      const next = { ...current };
      delete next[field];
      if (field === 'amount') delete next.gst_amount;
      return next;
    });
  };

  const handleFormSubmit = (event) => {
    event.preventDefault();
    if (savingRef.current) return;
    const fallbackReference = form.reference.trim() ? form.reference : 'UPI top-up';
    const validated = validateTopupForm({ ...form, reference: fallbackReference });
    if (!validated.ok || !validated.value) {
      setFieldErrors(validated.errors || {});
      setFormSummaryError(
        validated.summary || 'Check the amount, GST and reference and try again.',
      );
      return;
    }
    setFieldErrors({});
    setFormSummaryError('');
    setSaveError('');
    if (!idempotencyKeyRef.current) {
      idempotencyKeyRef.current = generateIdempotencyKey();
    }
    setValidatedValue(validated.value);
    setKeyboardStep(false);
    setStep('confirm');
  };

  const triggerConfirm = useCallback(async () => {
    if (savingRef.current || !online) return;
    if (!client || !canTopup || mode !== 'admin' || !validatedValue) return;
    const body = buildWalletTopupBody(validatedValue, idempotencyKeyRef.current);
    if (!body) {
      setSaveError(mapWalletError('invalid_payload'));
      return;
    }
    savingRef.current = true;
    setSaving(true);
    setSaveError('');
    try {
      const result = await invokeDashboardFunction(client, 'wallet-topup', body);
      if (!mountedRef.current) return;
      if (result && result.ok && result.data && result.data.ok === true) {
        const immediateBalance =
          typeof result.data.balance_after === 'number' &&
          Number.isFinite(result.data.balance_after)
            ? result.data.balance_after
            : null;
        const refreshed = await load();
        if (!mountedRef.current) return;
        const refreshedBalance =
          refreshed && typeof refreshed.balance === 'number' && Number.isFinite(refreshed.balance)
            ? refreshed.balance
            : null;
        const newBalance = immediateBalance !== null ? immediateBalance : refreshedBalance;
        clearHold();
        setDialogOpen(false);
        resetDialogState();
        const message =
          newBalance !== null
            ? `Top-up recorded. New credit balance ${formatRupees(newBalance)}.`
            : 'Top-up recorded.';
        if (toastTimerRef.current !== null) clearTimeout(toastTimerRef.current);
        setToast(message);
        toastTimerRef.current = setTimeout(() => {
          toastTimerRef.current = null;
          if (mountedRef.current) setToast('');
        }, TOAST_MS);
        if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
          window.dispatchEvent(new Event('dashboard-wallet-updated'));
        }
      } else {
        const code =
          result && result.data && typeof result.data.error === 'string'
            ? result.data.error
            : result && result.status === 0
              ? 'network_error'
              : '';
        setSaveError(mapWalletError(code));
      }
    } catch {
      if (mountedRef.current) setSaveError(mapWalletError('network_error'));
    } finally {
      savingRef.current = false;
      if (mountedRef.current) setSaving(false);
    }
  }, [online, client, canTopup, mode, validatedValue, load, clearHold, resetDialogState]);

  const handleHoldStart = (event) => {
    if (savingRef.current || !online) return;
    if (event && typeof event.button === 'number' && event.button !== 0) return;
    if (step !== 'confirm') return;
    if (holdTimerRef.current !== null) clearTimeout(holdTimerRef.current);
    setHolding(true);
    holdTimerRef.current = setTimeout(() => {
      holdTimerRef.current = null;
      setHolding(false);
      triggerConfirm();
    }, HOLD_TO_CONFIRM_MS);
  };

  const handleHoldKeyDown = (event) => {
    if (event.key === 'Enter' || event.key === ' ' || event.key === 'Spacebar') {
      event.preventDefault();
      if (savingRef.current || !online) return;
      setKeyboardStep(true);
    }
  };

  const handleHoldClick = (event) => {
    if (event && event.detail === 0) {
      if (savingRef.current || !online) return;
      setKeyboardStep(true);
    }
  };

  const handleDialogCancel = (event) => {
    if (event && typeof event.preventDefault === 'function') event.preventDefault();
    if (savingRef.current) return;
    closeDialog();
  };

  const showToastMessage = useCallback((message) => {
    if (toastTimerRef.current !== null) clearTimeout(toastTimerRef.current);
    setToast(message);
    toastTimerRef.current = setTimeout(() => {
      toastTimerRef.current = null;
      if (mountedRef.current) setToast('');
    }, TOAST_MS);
  }, []);

  useEffect(() => {
    if (!requestDialogOpen) {
      setQrDataUrl('');
      setQrError('');
      return undefined;
    }
    const numeric = Number(requestForm.amount);
    if (!Number.isFinite(numeric) || numeric <= 0) {
      setQrDataUrl('');
      setQrError('');
      return undefined;
    }
    let cancelled = false;
    const total = roundMoney(numeric + calculateGst(numeric));
    import('qrcode')
      .then((mod) => {
        const QRCode = mod.default || mod;
        return QRCode.toDataURL(buildUpiUri(total), {
          width: 260,
          margin: 1,
          color: { dark: '#1f1a17', light: '#ffffff' },
        });
      })
      .then((url) => {
        if (!cancelled) {
          setQrDataUrl(url);
          setQrError('');
        }
      })
      .catch(() => {
        if (!cancelled) {
          setQrDataUrl('');
          setQrError('Could not generate the QR code.');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [requestDialogOpen, requestForm.amount]);

  const openRequestDialog = () => {
    if (!canRequestTopup || requestSaving || !online) return;
    setRequestForm({ amount: '', reference: '', note: '' });
    setRequestError('');
    setQrDataUrl('');
    setQrError('');
    setRequestDialogOpen(true);
  };

  const closeRequestDialog = () => {
    if (requestSaving) return;
    setRequestDialogOpen(false);
  };

  const handleRequestFieldChange = (field) => (event) => {
    const value = event.target.value;
    setRequestForm((current) => ({ ...current, [field]: value }));
    setRequestError('');
  };

  const handleRequestSubmit = async (event) => {
    event.preventDefault();
    if (requestSaving || !client || !canRequestTopup || !online) return;
    const numeric = Number(requestForm.amount);
    const reference = requestForm.reference.trim();
    const note = requestForm.note.trim();
    if (!Number.isFinite(numeric) || numeric <= 0 || numeric > 9999999) {
      setRequestError('Enter an amount greater than 0, up to 9,999,999.');
      return;
    }
    if (reference.length > 120) {
      setRequestError('Reference must be 120 characters or fewer.');
      return;
    }
    if (note.length > 500) {
      setRequestError('Note must be 500 characters or fewer.');
      return;
    }
    setRequestSaving(true);
    setRequestError('');
    try {
      const result = await invokeDashboardFunction(client, 'wallet-ops', {
        action: 'create_request',
        amount: roundMoney(numeric),
        reference: reference.length > 0 ? reference : 'UPI top-up',
        note: note.length > 0 ? note : null,
      });
      if (!mountedRef.current) return;
      if (result && result.ok) {
        setRequestDialogOpen(false);
        await load();
        if (!mountedRef.current) return;
        showToastMessage('Payment request submitted. Credits will be added after verification.');
      } else {
        const code = result && result.data && typeof result.data.error === 'string' ? result.data.error : '';
        setRequestError(
          code === 'forbidden'
            ? 'You do not have permission to request credits.'
            : 'Could not submit the payment request. Try again.',
        );
      }
    } catch {
      if (mountedRef.current) setRequestError('Could not submit the payment request. Try again.');
    } finally {
      if (mountedRef.current) setRequestSaving(false);
    }
  };

  const handleReviewRequest = async (requestRow, decision) => {
    if (!canReviewRequests || reviewingId !== null || !online || !client) return;
    setReviewingId(requestRow.id);
    setRequestsActionError('');
    try {
      const result = await invokeDashboardFunction(client, 'wallet-ops', {
        action: decision === 'approve' ? 'approve_request' : 'reject_request',
        request_id: requestRow.id,
      });
      if (!mountedRef.current) return;
      if (result && result.ok) {
        await load();
        if (!mountedRef.current) return;
        showToastMessage(
          decision === 'approve'
            ? `Payment verified. ${formatRupees(requestRow.amount)} credits added.`
            : 'Payment request rejected.',
        );
        if (
          decision === 'approve' &&
          typeof window !== 'undefined' &&
          typeof window.dispatchEvent === 'function'
        ) {
          window.dispatchEvent(new Event('dashboard-wallet-updated'));
        }
      } else {
        setRequestsActionError(
          decision === 'approve'
            ? 'Could not approve the request. Try again.'
            : 'Could not reject the request. Try again.',
        );
      }
    } catch {
      if (mountedRef.current) setRequestsActionError('Could not update the request. Try again.');
    } finally {
      if (mountedRef.current) setReviewingId(null);
    }
  };

  const openResetDialog = () => {
    if (!canResetCredits || resetSaving || !online) return;
    setResetError('');
    setResetDialogOpen(true);
  };

  const closeResetDialog = () => {
    if (resetSaving) return;
    setResetDialogOpen(false);
  };

  const handleResetSubmit = async () => {
    if (!canResetCredits || resetSaving || !online || !client) return;
    setResetSaving(true);
    setResetError('');
    try {
      const result = await invokeDashboardFunction(client, 'wallet-ops', {
        action: 'reset_credits',
        reference: 'Admin reset',
        note: 'Credits reset to zero',
        idempotency_key: generateIdempotencyKey(),
      });
      if (!mountedRef.current) return;
      if (result && result.ok) {
        setResetDialogOpen(false);
        await load();
        if (!mountedRef.current) return;
        showToastMessage('Credits reset to ₹0.');
        if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
          window.dispatchEvent(new Event('dashboard-wallet-updated'));
        }
      } else {
        setResetError('Could not reset credits. Try again.');
      }
    } catch {
      if (mountedRef.current) setResetError('Could not reset credits. Try again.');
    } finally {
      if (mountedRef.current) setResetSaving(false);
    }
  };

  const openEditDialog = () => {
    if (!canResetCredits || editSaving || !online) return;
    setEditError('');
    setEditAmount(
      summaryView.balance !== null && summaryView.balance !== undefined
        ? String(summaryView.balance)
        : '',
    );
    setEditDialogOpen(true);
  };

  const closeEditDialog = () => {
    if (editSaving) return;
    setEditDialogOpen(false);
  };

  const handleEditSubmit = async () => {
    if (!canResetCredits || editSaving || !online || !client) return;
    const raw = String(editAmount).trim();
    const value = Number(raw);
    if (
      raw === '' ||
      !Number.isFinite(value) ||
      value < 0 ||
      value > 9999999 ||
      Math.round(value * 100) !== value * 100
    ) {
      setEditError('Enter a valid credit amount (0 or more, up to 2 decimals).');
      return;
    }
    setEditSaving(true);
    setEditError('');
    try {
      const result = await invokeDashboardFunction(client, 'wallet-ops', {
        action: 'set_credits',
        balance: value,
        reference: 'Admin edit',
        note: 'Credits set by admin',
        idempotency_key: generateIdempotencyKey(),
      });
      if (!mountedRef.current) return;
      if (result && result.ok) {
        setEditDialogOpen(false);
        await load();
        if (!mountedRef.current) return;
        const shown =
          typeof result.balance_after === 'number' && Number.isFinite(result.balance_after)
            ? result.balance_after
            : value;
        showToastMessage(`Credits set to ${formatRupees(shown)}.`);
        if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
          window.dispatchEvent(new Event('dashboard-wallet-updated'));
        }
      } else {
        setEditError('Could not update credits. Try again.');
      }
    } catch {
      if (mountedRef.current) setEditError('Could not update credits. Try again.');
    } finally {
      if (mountedRef.current) setEditSaving(false);
    }
  };

  const openClearDialog = () => {
    if (!canResetCredits || clearSaving || !online) return;
    setClearError('');
    setClearDialogOpen(true);
  };

  const closeClearDialog = () => {
    if (clearSaving) return;
    setClearDialogOpen(false);
  };

  const handleClearHistory = async () => {
    if (!canResetCredits || clearSaving || !online || !client) return;
    setClearSaving(true);
    setClearError('');
    try {
      const result = await invokeDashboardFunction(client, 'wallet-ops', {
        action: 'clear_history',
      });
      if (!mountedRef.current) return;
      if (result && result.ok) {
        setClearDialogOpen(false);
        await load();
        if (!mountedRef.current) return;
        showToastMessage('Top-up history cleared.');
      } else {
        setClearError('Could not clear top-up history. Try again.');
      }
    } catch {
      if (mountedRef.current) setClearError('Could not clear top-up history. Try again.');
    } finally {
      if (mountedRef.current) setClearSaving(false);
    }
  };

  const skipLink = (
    <a className="p8-skip-link" href="#main-content">
      Skip to main content
    </a>
  );

  const footer = (
    <footer className="p8-footer">
      <p>{FOOTER_TIMEZONE_COPY}</p>
      <p>{SUPPORT_COPY}</p>
    </footer>
  );

  if (status !== 'active') {
    return (
      <>
        {skipLink}
        <main id="main-content" className="p8-page">
          <p role="status" aria-live="polite">
            Checking session…
          </p>
        </main>
      </>
    );
  }

  if (mode === null) {
    return (
      <>
        {skipLink}
        <main id="main-content" className="p8-page">
          <header className="p8-header">
            <h1 className="p8-page-title">Credit</h1>
            <p className="p8-subtitle">Balance, charges and top-ups for the phone line.</p>
          </header>
          <p className="p8-banner p8-banner-warning" role="alert">
            {NO_PERMISSION_COPY}
          </p>
          {footer}
        </main>
      </>
    );
  }

  if (status === 'active' && (loading || !loadedOnce) && !summary) {
    return (
      <>
        {skipLink}
        <main id="main-content" className="p8-page">
          <header className="p8-header">
            <h1 className="p8-page-title">Credit</h1>
            <p className="p8-subtitle">Balance, charges and top-ups for the phone line.</p>
          </header>
          <div className="p8-skeleton p8-skeleton-hero" aria-hidden="true" />
          <div className="p8-skeleton p8-skeleton-card" aria-hidden="true" />
          <p role="status" aria-live="polite">
            Loading Credit…
          </p>
          {footer}
        </main>
      </>
    );
  }

  const summaryView = view.summary;
  const balanceValue = summaryView.balance !== null ? summaryView.balance : null;
  const threshold = view.alert.threshold;
  const meterMax =
    threshold !== null && threshold > 0
      ? threshold
      : Math.max(1, balanceValue !== null ? Math.abs(balanceValue) : 1);
  const meterNow =
    balanceValue !== null ? Math.max(0, Math.min(balanceValue, meterMax)) : 0;
  const meterPercent =
    threshold !== null && threshold > 0 && balanceValue !== null
      ? Math.max(0, Math.min(100, (balanceValue / threshold) * 100))
      : balanceValue !== null && balanceValue < 0
        ? 100
        : 0;
  const meterText =
    balanceValue !== null && threshold !== null
      ? `Balance ${formatRupees(balanceValue)} against low-credit level ${formatRupees(threshold)}.`
      : balanceValue !== null
        ? `Balance ${formatRupees(balanceValue)}; no low-credit level set.`
        : 'Balance unavailable; no low-credit level set.';
  const meterLabel =
    threshold !== null
      ? `Low-credit level ${formatRupees(threshold)}`
      : 'No low-credit level set';
  const alertCopy = view.alert.copy[mode] || view.alert.copy.viewer;
  const roleLabel = MODE_ROLE_LABELS[mode] || '';
  const staleLabel =
    lastLoadedAt !== null ? `Updated ${formatRelativeTime(lastLoadedAt, Date.now())}` : '';
  const consequence = validatedValue
    ? buildTopupConsequence(validatedValue, summaryView.balance)
    : null;
  const hasCharges = view.charges_by_day.length > 0;
  const hasPerCall = view.per_call_charges.length > 0;
  const canShowSummary = summary !== null;
  const requestAmountValue = Number(requestForm.amount);
  const requestCredits =
    Number.isFinite(requestAmountValue) && requestAmountValue > 0
      ? roundMoney(requestAmountValue)
      : 0;
  const requestGst = calculateGst(requestCredits);
  const requestTotal = roundMoney(requestCredits + requestGst);

  return (
    <>
      {skipLink}
      <main id="main-content" className="p8-page">
        {canLedger ? <LedgerLiveRefresh client={client} load={handleLiveRefresh} /> : null}

        <header className="p8-header">
          <div className="p8-header-row">
            <div>
              <h1 className="p8-page-title">Credit</h1>
              <p className="p8-subtitle">Balance, charges and top-ups for the phone line.</p>
            </div>
            <div className="p8-header-meta">
              <span className="p8-chip p8-chip-neutral">{roleLabel}</span>
              {lastLoadedAt !== null ? (
                <time
                  className="p8-meta"
                  dateTime={lastLoadedAt}
                  title={formatDateTime(lastLoadedAt)}
                >
                  {staleLabel}
                </time>
              ) : null}
              <button
                type="button"
                className="p8-btn p8-btn-secondary"
                onClick={() => load()}
                disabled={refreshing || saving}
              >
                Refresh
              </button>
            </div>
          </div>
        </header>

        {!online ? (
          <p className="p8-banner p8-banner-warning" role="status">
            {OFFLINE_COPY}
          </p>
        ) : null}

        {sectionErrors.summary ? (
          <div className="p8-banner p8-banner-danger" role="alert">
            <p>{LOAD_ERROR_COPY}</p>
            <button
              type="button"
              className="p8-btn p8-btn-secondary"
              onClick={() => load()}
              disabled={refreshing}
            >
              Retry
            </button>
          </div>
        ) : null}

        {showNewItems ? (
          <button
            type="button"
            className="p8-new-items"
            onClick={() => {
              setShowNewItems(false);
              if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }
            }}
          >
            New items
          </button>
        ) : null}

        {liveMessage ? (
          <p className="p8-sr-only" role="status" aria-live="polite">
            {liveMessage}
          </p>
        ) : null}

        {canTopup ? (
          <section className="p8-card p8-topup-card" aria-labelledby="credit-topup-heading">
            <div className="p8-card-head">
              <div>
                <h2 className="p8-section-title" id="credit-topup-heading">
                  Add credits
                </h2>
                <p className="p8-muted">
                  Add credits after verifying the payment. GST is calculated automatically at 18%.
                </p>
              </div>
              <span className="p8-chip p8-chip-info">Admin</span>
            </div>
            <p className="p8-muted">
              Current balance: <strong>{formatRupees(summaryView.balance)}</strong>. Top-up entries cannot be edited or deleted.
            </p>
            <div className="p8-row p8-row--actions">
              <button
                type="button"
                ref={openerRef}
                className="p8-btn p8-btn-primary"
                onClick={openDialog}
                disabled={saving || !online}
              >
                Add credits
              </button>
              {canResetCredits ? (
                <button
                  type="button"
                  className="p8-btn p8-btn-secondary"
                  onClick={openEditDialog}
                  disabled={saving || editSaving || !online}
                >
                  Edit credits
                </button>
              ) : null}
              {canResetCredits ? (
                <button
                  type="button"
                  className="p8-btn p8-btn-secondary"
                  onClick={openResetDialog}
                  disabled={saving || resetSaving || !online}
                >
                  Reset credits
                </button>
              ) : null}
            </div>
            {!online ? <p className="p8-muted">Changes are turned off while offline.</p> : null}
          </section>
        ) : canRequestTopup ? (
          <section className="p8-card p8-topup-card" aria-labelledby="credit-topup-heading">
            <div className="p8-card-head">
              <div>
                <h2 className="p8-section-title" id="credit-topup-heading">
                  Add credits
                </h2>
                <p className="p8-muted">
                  Pay via UPI QR, then submit your UTR / reference. Credits are added after admin verification.
                </p>
              </div>
              <span className="p8-chip p8-chip-info">Manager</span>
            </div>
            <button
              type="button"
              ref={openerRef}
              className="p8-btn p8-btn-primary"
              onClick={openRequestDialog}
              disabled={requestSaving || !online}
            >
              Pay &amp; request credits
            </button>
            {!online ? <p className="p8-muted">Changes are turned off while offline.</p> : null}
          </section>
        ) : null}

        {canReviewRequests || canRequestTopup ? (
          <section className="p8-card" aria-labelledby="credit-requests-heading">
            <h2 className="p8-section-title" id="credit-requests-heading">
              {canReviewRequests ? 'Payment requests' : 'My payment requests'}
            </h2>
            <p className="p8-muted">
              {canReviewRequests
                ? 'Verify the UPI payment in your bank app, then approve to add credits.'
                : 'Pending requests are verified by the admin before credits are added.'}
            </p>
            {requestsActionError ? (
              <p className="p8-banner p8-banner-danger" role="alert">
                {requestsActionError}
              </p>
            ) : null}
            {requestsError ? (
              <div className="p8-banner p8-banner-danger" role="alert">
                <p>{requestsError}</p>
                <button
                  type="button"
                  className="p8-btn p8-btn-secondary"
                  onClick={() => load()}
                  disabled={refreshing}
                >
                  Retry
                </button>
              </div>
            ) : requests.length === 0 ? (
              <div className="p8-empty">
                <strong className="p8-empty-title">No payment requests yet.</strong>
                <p>
                  {canReviewRequests
                    ? 'Requests submitted by the client will appear here.'
                    : 'Use Add credits to pay via UPI QR and submit a request.'}
                </p>
              </div>
            ) : (
              <div className="p8-table-wrap">
                <table className="p8-table p8-table--cards">
                  <thead>
                    <tr>
                      <th scope="col">Requested</th>
                      <th scope="col">Credits</th>
                      <th scope="col">GST</th>
                      <th scope="col">Total</th>
                      <th scope="col">Reference / UTR</th>
                      <th scope="col">Status</th>
                      {canReviewRequests ? <th scope="col">Action</th> : null}
                    </tr>
                  </thead>
                  <tbody>
                    {requests.slice(0, 30).map((requestRow, index) => {
                      const requesterName =
                        (profilesById[requestRow.requested_by] &&
                          profilesById[requestRow.requested_by].full_name) ||
                        (requestRow.requested_by === profile?.id ? profile?.full_name : '') ||
                        'Client';
                      const statusLabel =
                        requestRow.status === 'approved'
                          ? 'Approved'
                          : requestRow.status === 'rejected'
                            ? 'Rejected'
                            : 'Pending';
                      const statusClass =
                        requestRow.status === 'approved'
                          ? 'p8-chip p8-chip-success'
                          : requestRow.status === 'rejected'
                            ? 'p8-chip p8-chip-danger'
                            : 'p8-chip p8-chip-warning';
                      return (
                        <tr key={`request-${requestRow.id ?? index}`}>
                          <td data-label="Requested" data-primary="true">
                            {formatDateTime(requestRow.created_at)}
                            {canReviewRequests ? (
                              <span className="p8-meta"> · {requesterName}</span>
                            ) : null}
                          </td>
                          <td data-label="Credits" className="p8-numeric">
                            {formatRupees(requestRow.amount)}
                          </td>
                          <td data-label="GST" className="p8-numeric">
                            {formatRupees(requestRow.gst_amount)}
                          </td>
                          <td data-label="Total" data-primary="true" className="p8-numeric">
                            {formatRupees(requestRow.total_amount)}
                          </td>
                          <td data-label="Reference / UTR">{requestRow.reference || '—'}</td>
                          <td data-label="Status">
                            <span className={statusClass}>{statusLabel}</span>
                          </td>
                          {canReviewRequests ? (
                            <td data-label="Action">
                              {requestRow.status === 'pending' ? (
                                <div className="p8-row p8-row--actions">
                                  <button
                                    type="button"
                                    className="p8-btn p8-btn-primary"
                                    onClick={() => handleReviewRequest(requestRow, 'approve')}
                                    disabled={reviewingId !== null || !online}
                                  >
                                    {reviewingId === requestRow.id ? 'Working…' : 'Approve'}
                                  </button>
                                  <button
                                    type="button"
                                    className="p8-btn p8-btn-secondary"
                                    onClick={() => handleReviewRequest(requestRow, 'reject')}
                                    disabled={reviewingId !== null || !online}
                                  >
                                    Reject
                                  </button>
                                </div>
                              ) : (
                                '—'
                              )}
                            </td>
                          ) : null}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        ) : null}

        {mode === 'agent' ? <p className="p8-note">{AGENT_NOTE}</p> : null}
        {mode === 'manager' ? <p className="p8-note">{MANAGER_NOTE}</p> : null}
        {mode === 'viewer' ? <p className="p8-note">{VIEWER_NOTE}</p> : null}

        {canLedger ? (
          <>
            <section className="p8-card" aria-labelledby="credit-topups-heading">
              <div className="p8-card-head">
                <div>
                  <h2 className="p8-section-title" id="credit-topups-heading">
                    Top-up history
                  </h2>
                  <p className="p8-muted">
                    Latest 50 top-ups, newest first. GST is recorded on each entry and invoiced
                    outside the dashboard; it is not added to the credit balance.
                  </p>
                </div>
                {canResetCredits ? (
                  <button
                    type="button"
                    className="p8-btn p8-btn-secondary"
                    onClick={openClearDialog}
                    disabled={clearSaving || refreshing || !online}
                  >
                    Clear history
                  </button>
                ) : null}
              </div>

              {sectionErrors.ledger ? (
                <div className="p8-banner p8-banner-danger" role="alert">
                  <p>{LOAD_ERROR_COPY}</p>
                  <button
                    type="button"
                    className="p8-btn p8-btn-secondary"
                    onClick={() => load()}
                    disabled={refreshing}
                  >
                    Retry
                  </button>
                </div>
              ) : view.topups.length === 0 ? (
                <div className="p8-empty">
                  <strong className="p8-empty-title">No top-ups yet.</strong>
                  <p>
                    {mode === 'admin'
                      ? 'Record the first top-up after the client pays.'
                      : 'An admin can record the first top-up after the client pays.'}
                  </p>
                </div>
              ) : (
                <>
                  <div className="p8-table-wrap">
                    <table className="p8-table p8-table--cards">
                      <thead>
                        <tr>
                          <th scope="col">Recorded</th>
                          <th scope="col">Amount</th>
                          <th scope="col">GST</th>
                          <th scope="col">Reference</th>
                          <th scope="col">Note</th>
                          <th scope="col">Recorded by</th>
                        </tr>
                      </thead>
                      <tbody>
                        {view.topups.map((topup, index) => (
                          <tr key={`topup-${topup.id ?? index}`}>
                            <td data-label="Recorded" data-primary="true">
                              {formatDateTime(topup.created_at)}
                            </td>
                            <td data-label="Amount" data-primary="true" className="p8-numeric">
                              {formatRupees(topup.amount)}
                            </td>
                            <td data-label="GST" className="p8-numeric">
                              {formatRupees(topup.gst_amount)}
                            </td>
                            <td data-label="Reference">
                              {topup.reference.length > 0 ? topup.reference : '—'}
                            </td>
                            <td data-label="Note">{topup.note.length > 0 ? topup.note : '—'}</td>
                            <td data-label="Recorded by">
                              {topup.recorded_by_name || '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <p className="p8-meta">Showing the latest 50 top-ups.</p>
                </>
              )}
            </section>
          </>
        ) : null}

        {toast ? (
          <div className="p8-toast" role="status" aria-live="polite">
            {toast}
          </div>
        ) : null}

        {canTopup ? (
          <dialog
            ref={dialogRef}
            className="p8-dialog"
            aria-labelledby="credit-topup-title"
            onCancel={handleDialogCancel}
            onKeyDown={handleDialogKeyDown}
          >
            <div className="p8-dialog-body">
              <h2 className="p8-dialog-title" id="credit-topup-title">
                Add credits
              </h2>

              {step === 'form' ? (
                <form className="p8-form" onSubmit={handleFormSubmit} noValidate>
                  {Object.keys(fieldErrors).length > 0 ? (
                    <div className="p8-banner p8-banner-danger" role="alert">
                      <p>{formSummaryError}</p>
                      <ul>
                        {Object.entries(fieldErrors).map(([field, message]) => (
                          <li key={field}>{message}</li>
                        ))}
                      </ul>
                    </div>
                  ) : null}

                  <div className="p8-field">
                    <label className="p8-label" htmlFor="credit-topup-amount">
                      Amount (INR)
                    </label>
                    <input
                      id="credit-topup-amount"
                      ref={amountInputRef}
                      className="p8-input"
                      type="number"
                      min="0"
                      step="0.01"
                      required
                      value={form.amount}
                      disabled={saving}
                      aria-invalid={fieldErrors.amount ? 'true' : 'false'}
                      aria-describedby={`credit-topup-amount-hint${
                        fieldErrors.amount ? ' credit-topup-amount-error' : ''
                      }`}
                      onChange={handleFieldChange('amount')}
                    />
                    <p className="p8-field-hint" id="credit-topup-amount-hint">
                      Enter any amount greater than 0, up to 9,999,999. This amount is added to the
                      credit balance.
                    </p>
                    {fieldErrors.amount ? (
                      <p className="p8-field-error" id="credit-topup-amount-error">
                        {fieldErrors.amount}
                      </p>
                    ) : null}
                  </div>

                  <div className="p8-field">
                    <label className="p8-label" htmlFor="credit-topup-gst">
                      GST (INR)
                    </label>
                    <input
                      id="credit-topup-gst"
                      className="p8-input"
                      type="number"
                      min="0"
                      step="0.01"
                      readOnly
                      value={form.gst_amount}
                      disabled={saving}
                      aria-invalid={fieldErrors.gst_amount ? 'true' : 'false'}
                      aria-describedby={`credit-topup-gst-hint${
                        fieldErrors.gst_amount ? ' credit-topup-gst-error' : ''
                      }`}
                      onChange={handleFieldChange('gst_amount')}
                    />
                    <p className="p8-field-hint" id="credit-topup-gst-hint">
                      18% GST is calculated automatically from the amount. {HONESTY_GST}
                    </p>
                    {fieldErrors.gst_amount ? (
                      <p className="p8-field-error" id="credit-topup-gst-error">
                        {fieldErrors.gst_amount}
                      </p>
                    ) : null}
                  </div>

                  <div className="p8-field">
                    <label className="p8-label" htmlFor="credit-topup-reference">
                      Reference
                    </label>
                    <input
                      id="credit-topup-reference"
                      className="p8-input"
                      type="text"
                      maxLength={120}
                      value={form.reference}
                      disabled={saving}
                      aria-invalid={fieldErrors.reference ? 'true' : 'false'}
                      aria-describedby={`credit-topup-reference-hint${
                        fieldErrors.reference ? ' credit-topup-reference-error' : ''
                      }`}
                      onChange={handleFieldChange('reference')}
                    />
                    <p className="p8-field-hint" id="credit-topup-reference-hint">
                      Optional — receipt number, UTR or invoice reference. Leave blank and we will
                      use “UPI top-up”.
                    </p>
                    {fieldErrors.reference ? (
                      <p className="p8-field-error" id="credit-topup-reference-error">
                        {fieldErrors.reference}
                      </p>
                    ) : null}
                  </div>

                  <div className="p8-field">
                    <label className="p8-label" htmlFor="credit-topup-note">
                      Note (optional)
                    </label>
                    <input
                      id="credit-topup-note"
                      className="p8-input"
                      type="text"
                      maxLength={500}
                      value={form.note}
                      disabled={saving}
                      aria-invalid={fieldErrors.note ? 'true' : 'false'}
                      aria-describedby={`credit-topup-note-hint${
                        fieldErrors.note ? ' credit-topup-note-error' : ''
                      }`}
                      onChange={handleFieldChange('note')}
                    />
                    <p className="p8-field-hint" id="credit-topup-note-hint">
                      Optional ledger note. Do not enter caller personal data.
                    </p>
                    {fieldErrors.note ? (
                      <p className="p8-field-error" id="credit-topup-note-error">
                        {fieldErrors.note}
                      </p>
                    ) : null}
                  </div>

                  {!online ? <p className="p8-muted">Changes are turned off while offline.</p> : null}

                  <div className="p8-dialog-actions">
                    <button
                      type="button"
                      className="p8-btn p8-btn-secondary"
                      onClick={closeDialog}
                      disabled={saving}
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="p8-btn p8-btn-primary"
                      disabled={saving || !online}
                    >
                      Continue
                    </button>
                  </div>
                </form>
              ) : (
                <div className="p8-confirm-step">
                  <p className="p8-consequence" aria-live="polite">
                    {consequence
                      ? consequence.sentence
                      : 'Check the amount, GST and reference and try again.'}
                  </p>

                  {saveError ? (
                    <div className="p8-banner p8-banner-danger" role="alert">
                      <p>{saveError}</p>
                      <button
                        type="button"
                        className="p8-btn p8-btn-ghost"
                        onClick={() => setSaveError('')}
                        disabled={saving}
                      >
                        Dismiss
                      </button>
                    </div>
                  ) : null}

                  <p className="p8-field-hint" id="credit-topup-hold-help">
                    Hold the button for 1.5 seconds, or use the keyboard: press Enter or Space on
                    Record top-up, then Confirm and record.
                  </p>

                  {!online ? <p className="p8-muted">Changes are turned off while offline.</p> : null}

                  <div className="p8-dialog-actions">
                    <button
                      type="button"
                      className="p8-btn p8-btn-secondary"
                      onClick={closeDialog}
                      disabled={saving}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      className="p8-btn p8-btn-primary p8-hold-button"
                      data-holding={holding ? 'true' : 'false'}
                      disabled={saving || !online}
                      aria-describedby="credit-topup-hold-help"
                      onPointerDown={handleHoldStart}
                      onPointerUp={clearHold}
                      onPointerLeave={clearHold}
                      onPointerCancel={clearHold}
                      onKeyDown={handleHoldKeyDown}
                      onClick={handleHoldClick}
                    >
                      <span className="p8-hold-fill" aria-hidden="true" />
                      {saving ? (
                        <>
                          <span className="p8-spinner" aria-hidden="true" /> Recording…
                        </>
                      ) : (
                        'Hold to record top-up'
                      )}
                    </button>
                  </div>

                  {keyboardStep ? (
                    <div className="p8-dialog-actions">
                      <button
                        type="button"
                        ref={confirmButtonRef}
                        className="p8-btn p8-btn-primary"
                        onClick={() => triggerConfirm()}
                        disabled={saving || !online}
                      >
                        {saving ? (
                          <>
                            <span className="p8-spinner" aria-hidden="true" /> Recording…
                          </>
                        ) : (
                          'Confirm and record'
                        )}
                      </button>
                    </div>
                  ) : null}
                </div>
              )}
            </div>
          </dialog>
        ) : null}

        {requestDialogOpen ? (
          <div
            className="p8-modal-backdrop"
            role="presentation"
            onClick={closeRequestDialog}
          >
            <div
              className="p8-modal-card"
              role="dialog"
              aria-modal="true"
              aria-labelledby="credit-request-title"
              onClick={(event) => event.stopPropagation()}
            >
              <h2 className="p8-dialog-title" id="credit-request-title">
                Add credits — pay via UPI
              </h2>
              <form className="p8-form" onSubmit={handleRequestSubmit} noValidate>
                <div className="p8-field">
                  <label className="p8-label" htmlFor="credit-request-amount">
                    Credits amount (INR)
                  </label>
                  <input
                    id="credit-request-amount"
                    className="p8-input"
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    value={requestForm.amount}
                    disabled={requestSaving}
                    onChange={handleRequestFieldChange('amount')}
                  />
                  <p className="p8-field-hint">
                    Enter the credits you want to add. 18% GST is added to the total payable.
                  </p>
                </div>

                <div className="p8-bill" aria-label="Payment bill">
                  <div>
                    <span>Credits</span>
                    <strong className="p8-numeric">{formatRupees(requestCredits)}</strong>
                  </div>
                  <div>
                    <span>GST (18%)</span>
                    <strong className="p8-numeric">{formatRupees(requestGst)}</strong>
                  </div>
                  <div className="p8-bill__total">
                    <span>Total to pay</span>
                    <strong className="p8-numeric">{formatRupees(requestTotal)}</strong>
                  </div>
                </div>

                <div className="p8-qr-box">
                  {requestCredits > 0 ? (
                    qrDataUrl ? (
                      <img
                        className="p8-qr"
                        src={qrDataUrl}
                        alt={`UPI QR code to pay ${formatRupees(requestTotal)}`}
                      />
                    ) : (
                      <p className="p8-muted">{qrError || 'Generating QR code…'}</p>
                    )
                  ) : (
                    <p className="p8-muted">Enter an amount to generate the payment QR.</p>
                  )}
                  <p className="p8-qr-id">
                    UPI ID: <strong>{UPI_ID}</strong>
                  </p>
                  <p className="p8-field-hint">
                    Scan with any UPI app, pay the total amount, then submit this request. Adding
                    the UTR / reference number helps the admin verify faster, but it is optional.
                  </p>
                </div>

                <div className="p8-field">
                  <label className="p8-label" htmlFor="credit-request-reference">
                    UTR / payment reference (optional)
                  </label>
                  <input
                    id="credit-request-reference"
                    className="p8-input"
                    type="text"
                    maxLength={120}
                    value={requestForm.reference}
                    disabled={requestSaving}
                    onChange={handleRequestFieldChange('reference')}
                  />
                  <p className="p8-field-hint">
                    Add the UTR from your payment app if you have it. You can also submit without
                    it.
                  </p>
                </div>

                <div className="p8-field">
                  <label className="p8-label" htmlFor="credit-request-note">
                    Note (optional)
                  </label>
                  <input
                    id="credit-request-note"
                    className="p8-input"
                    type="text"
                    maxLength={500}
                    value={requestForm.note}
                    disabled={requestSaving}
                    onChange={handleRequestFieldChange('note')}
                  />
                </div>

                {requestError ? (
                  <p className="p8-banner p8-banner-danger" role="alert">
                    {requestError}
                  </p>
                ) : null}
                {!online ? <p className="p8-muted">Changes are turned off while offline.</p> : null}

                <div className="p8-dialog-actions">
                  <button
                    type="button"
                    className="p8-btn p8-btn-secondary"
                    onClick={closeRequestDialog}
                    disabled={requestSaving}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="p8-btn p8-btn-primary"
                    disabled={requestSaving || !online}
                  >
                    {requestSaving ? 'Submitting…' : 'Submit payment request'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        ) : null}

        {editDialogOpen ? (
          <div className="p8-modal-backdrop" role="presentation" onClick={closeEditDialog}>
            <div
              className="p8-modal-card"
              role="dialog"
              aria-modal="true"
              aria-labelledby="credit-set-title"
              onClick={(event) => event.stopPropagation()}
            >
              <h2 className="p8-dialog-title" id="credit-set-title">
                Edit credits
              </h2>
              <p className="p8-muted">
                Current balance: <strong>{formatRupees(summaryView.balance)}</strong>
              </p>
              <div className="p8-field">
                <label className="label" htmlFor="credit-set-amount">
                  New credit balance (INR)
                </label>
                <input
                  id="credit-set-amount"
                  type="number"
                  min="0"
                  step="0.01"
                  inputMode="decimal"
                  className="p8-input"
                  value={editAmount}
                  onChange={(event) => setEditAmount(event.target.value)}
                  disabled={editSaving}
                  autoFocus
                />
                {editAmount !== '' && Number.isFinite(Number(editAmount)) && Number(editAmount) >= 0 ? (
                  <p className="p8-field-hint">
                    Balance will be set to <strong>{formatRupees(Number(editAmount))}</strong>.
                  </p>
                ) : null}
              </div>
              <p>
                This adds one adjustment entry for the difference between the current balance and
                the amount you enter. Top-up history is not changed.
              </p>
              {editError ? (
                <p className="p8-banner p8-banner-danger" role="alert">
                  {editError}
                </p>
              ) : null}
              <div className="p8-dialog-actions">
                <button
                  type="button"
                  className="p8-btn p8-btn-secondary"
                  onClick={closeEditDialog}
                  disabled={editSaving}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="p8-btn p8-btn-primary"
                  onClick={handleEditSubmit}
                  disabled={editSaving || !online}
                >
                  {editSaving ? 'Saving...' : 'Save credits'}
                </button>
              </div>
            </div>
          </div>
        ) : null}

        {resetDialogOpen ? (
          <div className="p8-modal-backdrop" role="presentation" onClick={closeResetDialog}>
            <div
              className="p8-modal-card"
              role="dialog"
              aria-modal="true"
              aria-labelledby="credit-reset-title"
              onClick={(event) => event.stopPropagation()}
            >
              <h2 className="p8-dialog-title" id="credit-reset-title">
                Reset credits
              </h2>
              <p className="p8-muted">
                Current balance: <strong>{formatRupees(summaryView.balance)}</strong>
              </p>
              <p>
                This adds an adjustment entry and sets the credit balance to ₹0. This cannot be
                undone.
              </p>
              {resetError ? (
                <p className="p8-banner p8-banner-danger" role="alert">
                  {resetError}
                </p>
              ) : null}
              <div className="p8-dialog-actions">
                <button
                  type="button"
                  className="p8-btn p8-btn-secondary"
                  onClick={closeResetDialog}
                  disabled={resetSaving}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="p8-btn p8-btn-primary"
                  onClick={handleResetSubmit}
                  disabled={resetSaving || !online}
                >
                  {resetSaving ? 'Resetting…' : 'Reset credits to ₹0'}
                </button>
              </div>
            </div>
          </div>
        ) : null}

        {clearDialogOpen ? (
          <div className="p8-modal-backdrop" role="presentation" onClick={closeClearDialog}>
            <div
              className="p8-modal-card"
              role="dialog"
              aria-modal="true"
              aria-labelledby="credit-clear-title"
              onClick={(event) => event.stopPropagation()}
            >
              <h2 className="p8-dialog-title" id="credit-clear-title">
                Clear top-up history
              </h2>
              <p>
                This hides all top-up entries from the history list. The wallet balance is not
                changed.
              </p>
              {clearError ? (
                <p className="p8-banner p8-banner-danger" role="alert">
                  {clearError}
                </p>
              ) : null}
              <div className="p8-dialog-actions">
                <button
                  type="button"
                  className="p8-btn p8-btn-secondary"
                  onClick={closeClearDialog}
                  disabled={clearSaving}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="p8-btn p8-btn-primary"
                  onClick={handleClearHistory}
                  disabled={clearSaving || !online}
                >
                  {clearSaving ? 'Clearing…' : 'Clear history'}
                </button>
              </div>
            </div>
          </div>
        ) : null}

        {footer}
      </main>
    </>
  );
}
