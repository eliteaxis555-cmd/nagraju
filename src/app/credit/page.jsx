'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useDashboardSession } from '../../lib/session-context.jsx';
import { invokeDashboardFunction } from '../../lib/edge-client.mjs';
import { useLiveRefresh } from '../../lib/use-live-refresh.mjs';
import { formatRupees, formatDateTime, formatRelativeTime } from '../../lib/format.mjs';
import {
  HOLD_TO_CONFIRM_MS,
  TOAST_MS,
  creditViewMode,
  canRecordTopup,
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

function LedgerLiveRefresh({ client, onRefresh }) {
  useLiveRefresh(client, ['wallet_entries'], onRefresh);
  return null;
}

export default function CreditPage() {
  const { client, profile, status } = useDashboardSession();
  const role = profile?.role;
  const mode = creditViewMode(role);
  const canTopup = canRecordTopup(role);
  const canLedger = mode !== null && canSeeCreditLedger(mode);

  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [lastLoadedAt, setLastLoadedAt] = useState(null);
  const [online, setOnline] = useState(true);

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
    setLoadError('');
    if (loadedOnceRef.current) setRefreshing(true);
    else setLoading(true);
    try {
      const result = await invokeDashboardFunction(client, 'wallet-summary', {});
      if (!mountedRef.current || seq !== requestSeqRef.current) return null;
      if (result && result.ok && result.data && result.data.ok === true) {
        setSummary(result.data);
        setLastLoadedAt(new Date().toISOString());
        loadedOnceRef.current = true;
        return result.data;
      }
      setLoadError(LOAD_ERROR_COPY);
      return null;
    } catch {
      if (!mountedRef.current || seq !== requestSeqRef.current) return null;
      setLoadError(LOAD_ERROR_COPY);
      return null;
    } finally {
      if (mountedRef.current && seq === requestSeqRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [client, status, mode]);

  useEffect(() => {
    if (status === 'active' && client && mode !== null) {
      load();
    }
  }, [status, client, mode, load]);

  useEffect(() => {
    if (mode === null) {
      requestSeqRef.current += 1;
      setSummary(null);
      setLoading(false);
      setLoadError('');
      setRefreshing(false);
    }
  }, [mode]);

  const view = useMemo(
    () =>
      buildCreditViewModel({
        summary: summary || {},
        entries: [],
        callsById: {},
        profilesById: {},
        settings: null,
        role: mode || '',
      }),
    [summary, mode],
  );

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

  const handleFieldChange = (field) => (event) => {
    const value = event.target.value;
    setForm((current) => ({ ...current, [field]: value }));
    setFieldErrors((current) => {
      if (!current[field]) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
  };

  const handleFormSubmit = (event) => {
    event.preventDefault();
    if (savingRef.current) return;
    const validated = validateTopupForm(form);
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
          typeof result.data.balance_after === 'number' && Number.isFinite(result.data.balance_after)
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
      <p>All times shown in IST.</p>
      <p>If it keeps happening, contact your administrator or support.</p>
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
            <h1 className="p8-page-title">Billing</h1>
            <p className="p8-subtitle">Track your prepaid balance, call charges and usage.</p>
          </header>
          <p className="p8-banner p8-banner-warning" role="alert">
            {NO_PERMISSION_COPY}
          </p>
          {footer}
        </main>
      </>
    );
  }

  const loadingView = (
    <>
      {skipLink}
      <main id="main-content" className="p8-page">
        <header className="p8-header">
          <h1 className="p8-page-title">Billing</h1>
          <p className="p8-subtitle">Track your prepaid balance, call charges and usage.</p>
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

  if (loading && !summary) {
    return loadingView;
  }

  if (loadError && !summary) {
    return (
      <>
        {skipLink}
        <main id="main-content" className="p8-page">
          <header className="p8-header">
            <h1 className="p8-page-title">Billing</h1>
            <p className="p8-subtitle">Track your prepaid balance, call charges and usage.</p>
          </header>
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
          {footer}
        </main>
      </>
    );
  }

  const summaryView = view.summary;
  const balanceValue = summaryView.balance !== null ? summaryView.balance : 0;
  const threshold = view.alert.threshold;
  const meterMax = threshold !== null && threshold > 0 ? threshold : Math.max(1, Math.abs(balanceValue));
  const meterNow = Math.max(0, Math.min(balanceValue, meterMax));
  const meterText =
    threshold !== null
      ? `Balance ${formatRupees(summaryView.balance)} against low-credit level ${formatRupees(threshold)}.`
      : `Balance ${formatRupees(summaryView.balance)}; no low-credit level set.`;
  const meterLabel =
    threshold !== null ? `Low-credit level ${formatRupees(threshold)}.` : 'No low-credit level set.';
  const alertCopy = view.alert.copy[mode] || view.alert.copy.viewer;
  const roleNote =
    mode === 'manager'
      ? 'Only admins can record a top-up.'
      : mode === 'viewer'
        ? 'Viewer accounts are read-only.'
        : mode === 'agent'
          ? 'Credit is topped up by an admin. Charges, top-ups and alert settings are available to the owner or manager.'
          : '';
  const consequence = validatedValue
    ? buildTopupConsequence(validatedValue, summaryView.balance)
    : null;
  const staleLabel =
    lastLoadedAt !== null ? `Updated ${formatRelativeTime(lastLoadedAt, Date.now())}` : '';

  return (
    <>
      {skipLink}
      <main id="main-content" className="p8-page">
        {canLedger ? <LedgerLiveRefresh client={client} onRefresh={load} /> : null}

        <header className="p8-header">
          <div className="p8-header-row">
            <div>
              <h1 className="p8-page-title">Billing</h1>
              <p className="p8-subtitle">Track your prepaid balance, call charges and usage.</p>
            </div>
            <div className="p8-header-meta">
              {lastLoadedAt !== null ? (
                <span className="p8-meta" title={formatDateTime(lastLoadedAt)}>
                  {staleLabel}
                </span>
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
            Connection lost. Showing the last loaded data. Changes are turned off.
          </p>
        ) : null}

        {loadError && summary ? (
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

        <section className="p8-card p8-hero" aria-labelledby="credit-balance-heading">
          <p className="p8-label" id="credit-balance-heading">
            Prepaid credit balance
          </p>
          <p className="p8-big-number numeric">{formatRupees(summaryView.balance)}</p>
          <p className="p8-muted">Sum of top-ups, per-call charges, adjustments and refunds.</p>
          <p className="p8-days">{formatDaysCredit(summaryView.days_of_credit_left, summaryView)}</p>
          {summaryView.average_daily_usage ? (
            <p className="p8-muted">
              Estimated from the last {summaryView.average_daily_usage.window_days} days of charges.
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
              data-state={balanceValue < 0 ? 'negative' : 'normal'}
              aria-hidden="true"
            />
          </div>
          <p className="p8-meter-text">
            {meterLabel}
            {balanceValue < 0 ? ' Balance is below zero.' : ''}
          </p>

          {summaryView.rate_in_force ? (
            <p className="p8-rate">
              Client rate: {formatRupees(summaryView.rate_in_force.client_rate_per_min)} per minute
              (increment {summaryView.rate_in_force.increment_sec} s, effective from{' '}
              {summaryView.rate_in_force.effective_from}).
            </p>
          ) : (
            <p className="p8-rate">
              No client rate is set, so call charges cannot be calculated yet.
            </p>
          )}
          <p className="p8-muted">Past calls keep their stored charge; a rate change applies from its effective date.</p>
          <p className="p8-note">Only the client rate is stored. Provider cost and margin are not stored in the database and are never shown here.</p>
        </section>

        {view.alert.tone === 'warning' ? (
          <p className="p8-banner p8-banner-warning" role="status">
            {alertCopy}
          </p>
        ) : (
          <div className="p8-note">
            <p>{alertCopy}</p>
            {view.alert.level === 'unset' && (mode === 'admin' || mode === 'manager') ? (
              <p>
                <Link href="/settings#settings-notifications">
                  Set a low-credit level in Settings
                </Link>
              </p>
            ) : null}
          </div>
        )}

        <section className="p8-note" aria-labelledby="credit-honesty-heading">
          <h2 className="p8-section-title" id="credit-honesty-heading">
            How credit alerts work
          </h2>
          <p>Calls are never stopped automatically when credit runs out. Alerts repeat below the low-credit level, at about one day of credit left, at zero and within the negative grace limit. Only an admin can pause the phone line.</p>
          {mode === 'admin' || mode === 'manager' ? (
            <p>
              <Link href="/agent">Phone line controls</Link>
            </p>
          ) : null}
        </section>

        {mode === 'admin' ? (
          <section className="p8-card" aria-labelledby="credit-topup-heading">
            <h2 className="p8-section-title" id="credit-topup-heading">
              Record a top-up
            </h2>
            <p className="p8-muted">Adds a top-up entry to the credit ledger. Entries cannot be edited or deleted.</p>
            <button
              type="button"
              ref={openerRef}
              className="p8-btn p8-btn-primary"
              onClick={openDialog}
              disabled={saving || !online}
            >
              Record a top-up
            </button>
            {!online ? (
              <p className="p8-muted">Changes are turned off while offline.</p>
            ) : null}
          </section>
        ) : roleNote ? (
          <p className="p8-note">{roleNote}</p>
        ) : null}

        {toast ? (
          <div className="p8-toast" role="status" aria-live="polite">
            {toast}
          </div>
        ) : null}

        {mode === 'admin' ? (
          <dialog
            ref={dialogRef}
            className="p8-dialog"
            aria-labelledby="credit-topup-title"
            onCancel={handleDialogCancel}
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
                      Credit added to the balance. Up to 2 decimal places, maximum 9,999,999.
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
                      required
                      value={form.gst_amount}
                      disabled={saving}
                      aria-invalid={fieldErrors.gst_amount ? 'true' : 'false'}
                      aria-describedby={`credit-topup-gst-hint${
                        fieldErrors.gst_amount ? ' credit-topup-gst-error' : ''
                      }`}
                      onChange={handleFieldChange('gst_amount')}
                    />
                    <p className="p8-field-hint" id="credit-topup-gst-hint">GST is recorded on the top-up entry and invoiced outside the dashboard; it is not added to the credit balance. Must not exceed the amount.</p>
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
                      required
                      value={form.reference}
                      disabled={saving}
                      aria-invalid={fieldErrors.reference ? 'true' : 'false'}
                      aria-describedby={`credit-topup-reference-hint${
                        fieldErrors.reference ? ' credit-topup-reference-error' : ''
                      }`}
                      onChange={handleFieldChange('reference')}
                    />
                    <p className="p8-field-hint" id="credit-topup-reference-hint">
                      Receipt number, UTR or invoice reference. Do not enter caller personal data.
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

                  {!online ? (
                    <p className="p8-muted">Changes are turned off while offline.</p>
                  ) : null}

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

                  <p className="p8-field-hint" id="credit-topup-hold-help">Hold the button for 1.5 seconds, or press Enter or Space on Record top-up and then Confirm and record.</p>

                  {!online ? (
                    <p className="p8-muted">Changes are turned off while offline.</p>
                  ) : null}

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
