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
  'Calls are never stopped automatically when credit runs out. Alerts repeat below the low-credit level, at about one day of credit left, at zero and within the negative grace limit. Only an admin can pause the phone line.';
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
const MANAGER_NOTE = 'Only admins can record a top-up.';
const VIEWER_NOTE = 'Viewer accounts are read-only.';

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

      const [summaryRes, usageRes, topupRes, adjRes, alertsRes, guardRes] = await Promise.allSettled([
        summaryPromise,
        usagePromise,
        topupPromise,
        adjustmentPromise,
        alertsPromise,
        guardPromise,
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

        {canShowSummary ? (
          <section className="p8-card p8-hero" aria-labelledby="credit-balance-heading">
            <p className="p8-label" id="credit-balance-heading">
              Prepaid credit balance
            </p>
            <p
              className="p8-big-number p8-numeric"
              data-negative={balanceValue !== null && balanceValue < 0 ? 'true' : 'false'}
            >
              {formatRupees(summaryView.balance)}
            </p>
            <p className="p8-muted">
              Sum of top-ups, per-call charges, adjustments and refunds.
            </p>
            <p className="p8-days">{formatDaysCredit(summaryView.days_of_credit_left, summaryView)}</p>
            {summaryView.average_daily_usage ? (
              <p className="p8-meta">
                Estimated from the last {summaryView.average_daily_usage.window_days} days of
                charges.
              </p>
            ) : null}

            <div
              className="p8-meter"
              role="meter"
              aria-label="Credit balance against the low-credit level"
              aria-valuemin={0}
              aria-valuemax={meterMax}
              aria-valuenow={meterNow}
              aria-valuetext={meterText}
            >
              <span
                className="p8-meter-fill"
                style={{ width: `${meterPercent}%` }}
                data-state={balanceValue !== null && balanceValue < 0 ? 'negative' : 'normal'}
                aria-hidden="true"
              />
            </div>
            <p className="p8-meter-text">
              {meterLabel}
              {balanceValue !== null && balanceValue < 0 ? '. Balance is below zero.' : ''}
            </p>

            {summaryView.rate_in_force ? (
              <p className="p8-rate">
                Call rate: {formatRupees(summaryView.rate_in_force.client_rate_per_min)} per
                minute (effective from {summaryView.rate_in_force.effective_from}).
              </p>
            ) : (
              <p className="p8-rate">
                Call cost tracking is not set up yet. Add your per-minute rate to show call
                charges.
              </p>
            )}
            <details className="p8-disclosure p8-disclosure--inline">
              <summary className="p8-disclosure__summary">How call charges work</summary>
              <p className="p8-muted">
                Past calls keep their stored charge; a rate change applies from its effective date.
              </p>
              <p className="p8-note">{HONESTY_RATE_ONLY}</p>
            </details>
          </section>
        ) : null}

        {balanceValue !== null && balanceValue <= 0 ? (
          <p className="p8-banner p8-banner-warning" role="status">
            Credit balance is {formatRupees(balanceValue)}. The AI phone line still answers calls;
            add a top-up to keep credit ready.
          </p>
        ) : null}

        {canTopup ? (
          <section className="p8-card p8-topup-card" aria-labelledby="credit-topup-heading">
            <div className="p8-card-head">
              <div>
                <h2 className="p8-section-title" id="credit-topup-heading">
                  Add a top-up
                </h2>
                <p className="p8-muted">
                  Enter any amount. GST is calculated automatically at 18%.
                </p>
              </div>
              <span className="p8-chip p8-chip-info">Admin</span>
            </div>
            <p className="p8-muted">
              Adds a top-up entry to the credit ledger. Entries cannot be edited or deleted.
            </p>
            <button
              type="button"
              ref={openerRef}
              className="p8-btn p8-btn-primary"
              onClick={openDialog}
              disabled={saving || !online}
            >
              Record a top-up
            </button>
            {!online ? <p className="p8-muted">Changes are turned off while offline.</p> : null}
          </section>
        ) : null}

        {summary !== null && view.alert.tone === 'warning' ? (
          <p className="p8-banner p8-banner-warning" role="status">
            {alertCopy}
          </p>
        ) : summary !== null ? (
          <div className="p8-note">
            <p>{alertCopy}</p>
            {view.alert.level === 'unset' && canAlerts ? (
              <p>
                <Link href="/settings#settings-notifications">
                  Set a low-credit level in Settings
                </Link>
              </p>
            ) : null}
          </div>
        ) : null}

        <details className="p8-card p8-disclosure">
          <summary className="p8-disclosure__summary">
            <span className="p8-section-title" id="credit-honesty-heading">
              How credit alerts work
            </span>
          </summary>
          <p>{HONESTY_CREDIT_NEVER_STOPS}</p>
        </details>

        {mode === 'agent' ? <p className="p8-note">{AGENT_NOTE}</p> : null}
        {mode === 'manager' ? <p className="p8-note">{MANAGER_NOTE}</p> : null}
        {mode === 'viewer' ? <p className="p8-note">{VIEWER_NOTE}</p> : null}

        {canLedger ? (
          <>
            <section className="p8-card" aria-labelledby="credit-charges-heading">
              <div className="p8-card-head">
                <h2 className="p8-section-title" id="credit-charges-heading">
                  Charges
                </h2>
                <div className="p8-toggle" role="group" aria-label="Charges view">
                  <button
                    type="button"
                    aria-pressed={chargesView === 'day'}
                    onClick={() => setChargesView('day')}
                  >
                    By day
                  </button>
                  <button
                    type="button"
                    aria-pressed={chargesView === 'per_call'}
                    onClick={() => setChargesView('per_call')}
                  >
                    Per-call charges
                  </button>
                </div>
              </div>
              <p className="p8-muted">
                Charges appear after a completed call is processed. Charge = billed minutes × the
                client rate in force on the call date. Unconnected outbound callbacks are not
                charged; uncharged calls are not listed.
              </p>

              {sectionErrors.calls ? (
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
              ) : chargesView === 'day' ? (
                hasCharges ? (
                  <div className="p8-day-list">
                    {view.charges_by_day.map((day) => {
                      const open = expandedDates[day.date] === true;
                      const controlsId = `credit-day-${day.date}`;
                      return (
                        <article className="p8-day-row" key={day.date}>
                          <div className="p8-day-summary">
                            <span className="p8-day-date">{day.label}</span>
                            <span className="p8-numeric">{formatRupees(day.total)}</span>
                            <span>{formatCount(day.count, 'call')}</span>
                            <button
                              type="button"
                              className="p8-btn p8-btn-secondary"
                              aria-expanded={open}
                              aria-controls={controlsId}
                              onClick={() => toggleDay(day)}
                            >
                              {open ? 'Hide calls' : 'Show calls'}
                            </button>
                          </div>
                          {open ? (
                            <ul className="p8-call-list" id={controlsId}>
                              {day.calls.map((call, index) => (
                                <li
                                  className="p8-call-row"
                                  key={`${day.date}-${call.id ?? call.call_id ?? index}`}
                                >
                                  {call.call_record_unavailable ? (
                                    <span>Call record unavailable</span>
                                  ) : (
                                    <Link href={`/call?id=${call.call_id}`}>
                                      Call · {formatDateTime(call.started_at)}
                                    </Link>
                                  )}
                                  {call.call_details_unavailable ? (
                                    <span>Call details unavailable</span>
                                  ) : null}
                                  {call.duration_sec !== null ? (
                                    <span>{formatDuration(call.duration_sec)}</span>
                                  ) : null}
                                  {call.billed_minutes !== null ? (
                                    <span className="p8-numeric">
                                      {call.billed_minutes} billed min
                                    </span>
                                  ) : null}
                                  <span>{directionLabel(call.direction)}</span>
                                  <span className="p8-numeric">{formatRupees(call.charge)}</span>
                                </li>
                              ))}
                            </ul>
                          ) : null}
                        </article>
                      );
                    })}
                  </div>
                ) : (
                  <div className="p8-empty">
                    <strong className="p8-empty-title">No charges in the last 30 days.</strong>
                    <p>
                      Charges appear here after a completed call is processed. Unconnected
                      outbound callbacks are not charged.
                    </p>
                  </div>
                )
              ) : hasPerCall ? (
                <div className="p8-table-wrap">
                  <table className="p8-table p8-table--cards">
                    <thead>
                      <tr>
                        <th scope="col">Call</th>
                        <th scope="col">Started</th>
                        <th scope="col">Direction</th>
                        <th scope="col">Billed minutes</th>
                        <th scope="col">Charge</th>
                        <th scope="col">Charged at</th>
                      </tr>
                    </thead>
                    <tbody>
                      {view.per_call_charges.map((call, index) => (
                        <tr key={`per-call-${call.id ?? call.call_id ?? index}`}>
                          <td data-label="Call" data-primary="true">
                            {call.call_record_unavailable ? (
                              <span>Call record unavailable</span>
                            ) : (
                              <Link href={`/call?id=${call.call_id}`}>
                                Call · {formatDateTime(call.started_at)}
                              </Link>
                            )}
                            {call.call_details_unavailable ? (
                              <span> Call details unavailable</span>
                            ) : null}
                          </td>
                          <td data-label="Started">{formatDateTime(call.started_at)}</td>
                          <td data-label="Direction">{directionLabel(call.direction)}</td>
                          <td data-label="Billed minutes" className="p8-numeric">
                            {call.billed_minutes !== null ? call.billed_minutes : '—'}
                          </td>
                          <td data-label="Charge" data-primary="true" className="p8-numeric">
                            {formatRupees(call.charge)}
                          </td>
                          <td data-label="Charged at">{formatDateTime(call.created_at)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="p8-empty">
                  <strong className="p8-empty-title">No charges in the last 30 days.</strong>
                  <p>
                    Charges appear here after a completed call is processed. Unconnected outbound
                    callbacks are not charged.
                  </p>
                </div>
              )}
            </section>

            <section className="p8-card" aria-labelledby="credit-topups-heading">
              <h2 className="p8-section-title" id="credit-topups-heading">
                Top-ups
              </h2>
              <p className="p8-muted">
                Latest 50 top-ups, newest first. GST is recorded on each entry and invoiced outside
                the dashboard; it is not added to the credit balance.
              </p>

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

            {view.has_adjustments ? (
              <section className="p8-card" aria-labelledby="credit-adjustments-heading">
                <h2 className="p8-section-title" id="credit-adjustments-heading">
                  Adjustments &amp; refunds
                </h2>
                <p className="p8-muted">
                  Entries already included in the balance. They are not created from this screen.
                </p>
                <div className="p8-table-wrap">
                  <table className="p8-table p8-table--cards">
                    <thead>
                      <tr>
                        <th scope="col">Kind</th>
                        <th scope="col">Recorded</th>
                        <th scope="col">Amount</th>
                        <th scope="col">Reference</th>
                        <th scope="col">Note</th>
                        <th scope="col">Recorded by</th>
                      </tr>
                    </thead>
                    <tbody>
                      {view.adjustments.map((row, index) => (
                        <tr key={`adjustment-${row.id ?? index}`}>
                          <td data-label="Kind" data-primary="true">
                            <span className="p8-chip p8-chip-neutral">
                              {row.kind === 'refund' ? 'Refund' : 'Adjustment'}
                            </span>
                          </td>
                          <td data-label="Recorded" data-primary="true">
                            {formatDateTime(row.created_at)}
                          </td>
                          <td data-label="Amount" className="p8-numeric">
                            {formatRupees(row.amount)}
                          </td>
                          <td data-label="Reference">
                            {row.reference.length > 0 ? row.reference : '—'}
                          </td>
                          <td data-label="Note">{row.note.length > 0 ? row.note : '—'}</td>
                          <td data-label="Recorded by">{row.recorded_by_name || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            ) : null}
          </>
        ) : null}

        {canAlerts ? (
          <section className="p8-card" aria-labelledby="credit-alert-settings-heading">
            <h2 className="p8-section-title" id="credit-alert-settings-heading">
              Alert settings
            </h2>
            <p className="p8-muted">
              These settings are managed in Settings. Alerts repeat while credit is low, at about
              one day of credit left, at zero and within the negative grace limit.
            </p>
            {sectionErrors.alerts ? (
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
            ) : (
              <dl className="p8-dl">
                <div>
                  <dt>Low-credit level</dt>
                  <dd>
                    {settings && settings.low_balance_amount !== null &&
                    settings.low_balance_amount !== undefined
                      ? formatRupees(settings.low_balance_amount)
                      : 'Not set'}
                  </dd>
                </div>
                <div>
                  <dt>Negative grace</dt>
                  <dd>
                    {settings && settings.negative_grace !== null &&
                    settings.negative_grace !== undefined
                      ? formatRupees(settings.negative_grace)
                      : 'Not set'}
                  </dd>
                </div>
                <div>
                  <dt>Alert email</dt>
                  <dd>
                    {alertEmailLabel(settings)}
                    <p className="p8-meta">{HONESTY_EMAIL}</p>
                  </dd>
                </div>
                <div>
                  <dt>Daily summary</dt>
                  <dd>
                    {dailySummaryLabel(settings)}
                    <p className="p8-meta">{HONESTY_DIGEST}</p>
                  </dd>
                </div>
                <div>
                  <dt>Alert WhatsApp</dt>
                  <dd>Not available yet.</dd>
                </div>
              </dl>
            )}
            <p className="p8-meta">
              <Link href="/settings#settings-notifications">Edit alert settings in Settings</Link>
            </p>
          </section>
        ) : null}

        {canGuard ? (
          <section className="p8-card" aria-labelledby="credit-guard-heading">
            <h2 className="p8-section-title" id="credit-guard-heading">
              Credit guard
            </h2>
            {sectionErrors.guard ? (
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
            ) : jobRun ? (
              <div className="p8-row">
                <p className="p8-muted">
                  Credit guard last run: {formatDateTime(jobRun.started_at)} —{' '}
                  {jobRun.ok === true ? 'OK' : 'Failed'}.
                </p>
                <span
                  className={
                    jobRun.ok === true
                      ? 'p8-chip p8-chip-success'
                      : 'p8-chip p8-chip-danger'
                  }
                >
                  <StatusIcon ok={jobRun.ok === true} />
                  {jobRun.ok === true ? 'OK' : 'Failed'}
                </span>
                {mode === 'admin' && jobRun.id !== null && jobRun.id !== undefined ? (
                  <span className="p8-meta">Job {String(jobRun.id)}</span>
                ) : null}
              </div>
            ) : (
              <p className="p8-muted">No run recorded yet.</p>
            )}
            <p className="p8-muted">
              Credit guard runs every 5 minutes and raises low-credit, one-day-credit and zero/grace
              alerts; calls are never stopped automatically.
            </p>
          </section>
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
                Record a top-up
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

        {footer}
      </main>
    </>
  );
}
