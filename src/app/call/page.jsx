'use client';

import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useDashboardSession } from '../../lib/session-context.jsx';
import { can } from '../../lib/session.mjs';
import { getBrowserConfig } from '../../lib/browser-config.mjs';
import { invokeDashboardFunction } from '../../lib/edge-client.mjs';
import { formatIst } from '../../lib/ist.mjs';
import {
  CALL_OUTCOMES,
  formatExtractedAnswers,
  formatTranscriptTurns,
  formatCurrencyINR,
  buildRecordingRequest,
} from '../../lib/calls.mjs';
import { comparisonSummary } from '../../lib/quoted-compare.mjs';
import { fetchAllRows } from '../../lib/paging.mjs';
import { useLiveRefresh } from '../../lib/use-live-refresh.mjs';
import Icon from '../../components/Icon.jsx';

// Call page: on-demand audio streams through the recording-stream Edge
// Function on GET with Bearer + publishable apikey headers. Nothing is stored
// in the browser; the returned WAV lives only as a transient object URL that
// is revoked on Stop or unmount.

const AUDIO_ERROR_GENERIC = 'Could not load the recording. Try again.';

function overrideTransferLabel(value) {
  if (value === true) return 'Yes';
  if (value === false) return 'No';
  return '—';
}

function CallView() {
  const searchParams = useSearchParams();
  const id = searchParams.get('id') || '';
  const { client, profile } = useDashboardSession();

  const [call, setCall] = useState(null);
  const [ticket, setTicket] = useState(null);
  const [catalogRows, setCatalogRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notFound, setNotFound] = useState(false);
  const [audioUrl, setAudioUrl] = useState('');
  const [audioStatus, setAudioStatus] = useState('idle');
  const [audioError, setAudioError] = useState('');
  const [notice, setNotice] = useState('');
  const [actionError, setActionError] = useState('');
  const [savingAction, setSavingAction] = useState(null);
  const [outcomeValue, setOutcomeValue] = useState('');
  const [outcomeReason, setOutcomeReason] = useState('');
  const [transcriptQuery, setTranscriptQuery] = useState('');
  const [transcriptNotice, setTranscriptNotice] = useState('');
  const requestSeqRef = useRef(0);
  const audioUrlRef = useRef('');
  const audioAbortRef = useRef(null);
  const audioRequestSeqRef = useRef(0);
  const activeCallIdRef = useRef(id);
  activeCallIdRef.current = id;
  const loadedRef = useRef(false);

  const load = useCallback(async () => {
    const seq = requestSeqRef.current + 1;
    requestSeqRef.current = seq;
    if (!id) {
      setCall(null);
      setTicket(null);
      setCatalogRows([]);
      setError('');
      setNotFound(false);
      setLoading(false);
      return;
    }
    if (!client) return;
    const initial = !loadedRef.current;
    if (initial) {
      setLoading(true);
      setError('');
      setNotFound(false);
    }
    try {
      const callResult = await client
        .from('v_calls_masked')
        .select(
          'id, interaction_id, contact_id, direction, started_at, ended_at, duration_sec, billed_minutes, charge, transcript, intent, outcome, sentiment, urgency, language, product_category, brand, series, quantity_text, site_in_vizag, estimate_required, quoted_items, visit_branch, visit_time_text, unanswered_question, summary, transferred, end_reason, ticket_id, review_state, review_flags, human_override, audio_state, starred_for_archive, transfer_answered, visit_planned, catalog_version, created_at',
        )
        .eq('id', id)
        .maybeSingle();
      if (seq !== requestSeqRef.current) return;
      if (callResult?.error) throw new Error('load_failed');
      const callData = callResult?.data ?? null;
      if (!callData) {
        setCall(null);
        setTicket(null);
        setCatalogRows([]);
        loadedRef.current = true;
        setNotFound(true);
        setLoading(false);
        return;
      }

      const [ticketResult, catalogResult] = await Promise.all([
        callData.ticket_id
          ? client
              .from('tickets')
              .select(
                'id, number, type, priority, status, summary, outcome, resolution_note, assigned_to, due_at',
              )
              .eq('id', callData.ticket_id)
              .maybeSingle()
          : Promise.resolve({ data: null, error: null }),
        fetchAllRows(() =>
          client
            .from('catalog_items')
            .select(
              'id, category, brand, series, price, price_unit, price_approx, recommended, on_request, notes, needs_confirmation, active',
            )
            .order('category', { ascending: true })
            .order('id', { ascending: true }),
        ),
      ]);
      if (seq !== requestSeqRef.current) return;

      const ticketData = ticketResult && !ticketResult.error ? ticketResult.data ?? null : null;
      const catalogData =
        catalogResult && !catalogResult.error && Array.isArray(catalogResult.data)
          ? catalogResult.data
          : [];

      setCall(callData);
      setTicket(ticketData);
      setCatalogRows(catalogData);
      loadedRef.current = true;
      setNotFound(false);
      setLoading(false);
    } catch {
      if (seq !== requestSeqRef.current) return;
      if (!loadedRef.current) {
        setCall(null);
        setTicket(null);
        setCatalogRows([]);
        setLoading(false);
        setError('Could not load this call. Try again.');
      }
    }
  }, [id, client]);

  useEffect(() => {
    loadedRef.current = false;
    setCall(null);
    setTicket(null);
    setCatalogRows([]);
    setError('');
    setNotFound(false);
    setLoading(Boolean(id));
  }, [id]);

  useEffect(() => {
    load();
  }, [id, client, profile?.id, load]);

  useEffect(() => {
    return () => {
      requestSeqRef.current += 1;
    };
  }, []);

  useEffect(() => {
    return () => {
      audioRequestSeqRef.current += 1;
      if (audioAbortRef.current) {
        audioAbortRef.current.abort();
        audioAbortRef.current = null;
      }
      if (audioUrlRef.current) {
        URL.revokeObjectURL(audioUrlRef.current);
        audioUrlRef.current = '';
      }
    };
  }, []);

  useEffect(() => {
    audioRequestSeqRef.current += 1;
    if (audioAbortRef.current) {
      audioAbortRef.current.abort();
      audioAbortRef.current = null;
    }
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = '';
    }
    setAudioUrl('');
    setAudioStatus('idle');
    setAudioError('');
  }, [id]);

  useLiveRefresh(client, ['calls', 'tickets'], () => load());

  function stopAudio() {
    audioRequestSeqRef.current += 1;
    if (audioAbortRef.current) {
      audioAbortRef.current.abort();
      audioAbortRef.current = null;
    }
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = '';
    }
    setAudioUrl('');
    setAudioStatus('idle');
    setAudioError('');
  }

  const playAudio = async () => {
    if (!call || !client) return;
    if (!can(profile?.role, 'streamAudio')) return;
    const requestCallId = call.id;
    const requestSeq = audioRequestSeqRef.current + 1;
    audioRequestSeqRef.current = requestSeq;
    if (audioAbortRef.current) {
      audioAbortRef.current.abort();
    }
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    audioAbortRef.current = controller;
    const isStale = () =>
      requestSeq !== audioRequestSeqRef.current || activeCallIdRef.current !== requestCallId;
    setAudioStatus('loading');
    setAudioError('');
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = '';
    }
    setAudioUrl('');
    try {
      const configResult = getBrowserConfig();
      if (!configResult || !configResult.ok) throw new Error('missing_config');
      const { data } = await client.auth.getSession();
      const accessToken = data?.session?.access_token;
      if (typeof accessToken !== 'string' || accessToken.trim() === '') {
        throw new Error('unauthorized');
      }
      const request = buildRecordingRequest({
        supabaseUrl: configResult.config.url,
        publishableKey: configResult.config.publishableKey,
        accessToken,
        callId: requestCallId,
      });
      const response = await fetch(request.url, {
        method: 'GET',
        headers: request.headers,
        signal: controller ? controller.signal : undefined,
      });
      if (isStale()) return;
      if (response.status === 404) {
        setAudioStatus('error');
        setAudioError('No recording is available for this call.');
        return;
      }
      if (response.status === 403) {
        setAudioStatus('error');
        setAudioError('You do not have access to call audio.');
        return;
      }
      if (!response.ok) {
        setAudioStatus('error');
        setAudioError(AUDIO_ERROR_GENERIC);
        return;
      }
      const blob = await response.blob();
      if (isStale()) return;
      const objectUrl = URL.createObjectURL(blob);
      if (isStale()) {
        URL.revokeObjectURL(objectUrl);
        return;
      }
      audioUrlRef.current = objectUrl;
      setAudioUrl(objectUrl);
      setAudioStatus('playing');
    } catch {
      if (isStale()) return;
      audioUrlRef.current = '';
      setAudioUrl('');
      setAudioStatus('error');
      setAudioError(AUDIO_ERROR_GENERIC);
    } finally {
      if (audioAbortRef.current === controller) {
        audioAbortRef.current = null;
      }
    }
  };

  const runAction = async (actionBody, label) => {
    if (savingAction) return;
    setSavingAction(label);
    setActionError('');
    setNotice('');
    try {
      const result = await invokeDashboardFunction(client, 'call-review', actionBody);
      if (result && result.ok === true) {
        setNotice('Saved.');
        await load();
      } else {
        const code = result?.data?.error;
        let message = 'Could not save the change. Try again.';
        if (code === 'forbidden' || code === 'forbidden_actor') {
          message = 'You do not have permission to change this call.';
        } else if (code === 'call_not_found') {
          message = 'This call no longer exists.';
        } else if (code === 'call_not_transferred') {
          message = 'Only a transferred call can be marked answered.';
        }
        setActionError(message);
      }
    } catch {
      setActionError('Could not save the change. Try again.');
    } finally {
      setSavingAction(null);
    }
  };

  const handleOutcomeSubmit = (event) => {
    event.preventDefault();
    if (!call) return;
    if (!outcomeValue) {
      setNotice('');
      setActionError('Choose an outcome.');
      return;
    }
    const trimmedReason = outcomeReason.trim();
    runAction(
      {
        call_id: call.id,
        action: 'correct_outcome',
        outcome: outcomeValue,
        reason: trimmedReason ? trimmedReason : null,
      },
      'outcome',
    );
  };

  if (loading) {
    return (
      <main className="page">
        <p role="status" aria-live="polite">
          Loading call…
        </p>
      </main>
    );
  }

  if (!id) {
    return (
      <main className="page">
        <div className="page-head">
          <p>No call selected.</p>
          <p>
            <Link href="/calls">Back to calls</Link>
          </p>
        </div>
      </main>
    );
  }

  if (error) {
    return (
      <main className="page">
        <div className="notice notice-error" role="alert">
          <p>{error}</p>
          <button type="button" className="btn" onClick={() => load()}>
            Retry
          </button>
        </div>
        <p>
          <Link href="/calls">Back to calls</Link>
        </p>
      </main>
    );
  }

  if (notFound) {
    return (
      <main className="page">
        <div className="page-head">
          <p>Call not found.</p>
          <p>
            <Link href="/calls">Back to calls</Link>
          </p>
        </div>
      </main>
    );
  }

  if (!call) return null;

  const turns = formatTranscriptTurns(call.transcript);
  const answers = formatExtractedAnswers(call);
  const summary = comparisonSummary(call, catalogRows);
  const canStreamAudio = can(profile?.role, 'streamAudio');
  const canReview = can(profile?.role, 'reviewCalls');
  const hasOverride =
    call.human_override !== null &&
    typeof call.human_override === 'object' &&
    !Array.isArray(call.human_override) &&
    Boolean(call.human_override.outcome || call.human_override.transfer_answered);
  const transcriptTerm = transcriptQuery.trim().toLowerCase();
  const visibleTurns = transcriptTerm
    ? turns.filter((turn) =>
        `${turn.displayText} ${turn.secondaryText}`.toLowerCase().includes(transcriptTerm),
      )
    : turns;
  const handleCopyTranscript = async () => {
    try {
      await navigator.clipboard.writeText(
        turns
          .map(
            (turn) =>
              `${turn.role}: ${turn.displayText}${turn.secondaryText ? ` (${turn.secondaryText})` : ''}`,
          )
          .join('\n'),
      );
      setTranscriptNotice('Transcript copied.');
    } catch {
      setTranscriptNotice('Could not copy the transcript.');
    }
  };

  return (
    <main className="page call-page">
      <div className="call-nav">
        <Link className="btn btn--ghost btn--sm" href="/calls">
          <Icon name="arrow-left" size={14} /> Back to calls
        </Link>
        <span className="call-nav__crumb">Call details</span>
      </div>

      <header className="call-hero card card--pad">
        <div className="call-hero__copy">
          <div className="call-hero__top">
            <h1 className="call-title">Call — {formatIst(call.started_at)}</h1>
            <div className="row wrap">
              {call.intent ? <span className="pill pill-open">{call.intent}</span> : null}
              {call.outcome ? <span className="pill">{call.outcome}</span> : null}
              {call.sentiment ? <span className="pill pill-cold">{call.sentiment}</span> : null}
            </div>
          </div>
          <div className="call-meta">
            <span className="mono">{call.phone_e164 || '—'}</span>
            <span>·</span>
            <span>{call.direction || 'Inbound'} call</span>
            <span>·</span>
            <span>{formatIst(call.started_at)}</span>
            {call.transferred ? (
              <>
                <span>·</span>
                <span className="pill pill-warm">
                  Transferred ·{' '}
                  {call.transfer_answered === true
                    ? 'Answered'
                    : call.transfer_answered === false
                      ? 'Not answered'
                      : 'Unknown'}
                </span>
              </>
            ) : null}
          </div>
          <p className="call-hero__summary">
            {call.summary || 'No summary recorded for this call.'}
          </p>
          <div className="row wrap call-hero__chips">
            {[call.product_category, call.brand, call.series, call.quantity_text].filter(Boolean)
              .length > 0 ? (
              <span className="call-chip">
                <b>Requirements</b>{' '}
                {[call.product_category, call.brand, call.series, call.quantity_text]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            ) : null}
            {call.unanswered_question ? (
              <span className="call-chip call-chip--warn">
                <b>Unanswered</b> {call.unanswered_question}
              </span>
            ) : null}
            {call.review_state === 'flagged' ? (
              <span className="call-chip call-chip--warn">
                <Icon name="alert-triangle" size={12} /> Flagged for review
              </span>
            ) : null}
            {call.starred_for_archive ? (
              <span className="call-chip">
                <Icon name="star" size={12} /> Starred for archive
              </span>
            ) : null}
          </div>
          <p className="muted small mt-1">Times shown in IST.</p>
        </div>
        <div className="call-hero__stats">
          <div className="call-stat">
            <span>Duration</span>
            <strong className="numeric">
              {call.duration_sec !== null && call.duration_sec !== undefined
                ? `${call.duration_sec} s`
                : '—'}
            </strong>
          </div>
          <div className="call-stat">
            <span>Cost</span>
            <strong className="numeric">{formatCurrencyINR(call.charge)}</strong>
            {call.billed_minutes !== null && call.billed_minutes !== undefined ? (
              <small>{call.billed_minutes} billed min</small>
            ) : null}
          </div>
          <div className="call-stat">
            <span>Ticket</span>
            {ticket ? (
              <strong>T-{String(ticket.number).padStart(4, '0')}</strong>
            ) : (
              <strong className="muted">—</strong>
            )}
          </div>
        </div>
      </header>

      <div className="call-workspace">
        <div className="call-primary stack-gap">
          <section
            className="card audio-card"
            id="call-recording"
            aria-labelledby="call-recording-title"
          >
            <div className="audio-card__head">
              <div>
                <h2 className="card__title" id="call-recording-title">
                  Recording
                </h2>
                <p className="card__sub">
                  Plays only when you press play. Nothing is stored in the browser.
                </p>
              </div>
              {call.starred_for_archive ? (
                <span className="badge badge--blue">
                  <Icon name="star" size={12} /> Archived
                </span>
              ) : null}
            </div>
            {canStreamAudio ? (
              <div className="stack">
                <div className="audio-player">
                  {audioUrl ? (
                    <button type="button" className="btn" onClick={stopAudio}>
                      Stop
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={playAudio}
                      disabled={audioStatus === 'loading'}
                    >
                      <Icon name="play" size={14} /> Play recording
                    </button>
                  )}
                  {audioStatus === 'loading' ? (
                    <>
                      <span className="muted" role="status" aria-live="polite">
                        Loading recording…
                      </span>
                      <button type="button" className="btn" onClick={stopAudio}>
                        Cancel
                      </button>
                    </>
                  ) : null}
                </div>
                {audioUrl ? (
                  <div className="audio-element">
                    <audio controls autoPlay src={audioUrl} />
                  </div>
                ) : null}
                {audioError ? (
                  <div className="notice notice-error audio-error" role="alert">
                    <span>{audioError}</span>
                    {audioError !== 'No recording is available for this call.' &&
                    audioError !== 'You do not have access to call audio.' ? (
                      <button type="button" className="btn btn--sm" onClick={playAudio}>
                        Try again
                      </button>
                    ) : null}
                  </div>
                ) : null}
                <p className="audio-note">
                  Recordings load on demand from the recording store. Transcript is saved
                  separately.
                </p>
              </div>
            ) : (
              <div className="stack">
                <button type="button" className="btn" disabled>
                  Play recording
                </button>
                <p className="muted">
                  Audio is available to staff roles. Viewer accounts see masked phone numbers.
                </p>
              </div>
            )}
          </section>

          <section
            className="card card--flush transcript-card"
            aria-labelledby="call-transcript-title"
          >
            <div className="card__head card__head--border">
              <div>
                <h2 className="card__title" id="call-transcript-title">
                  Transcript
                </h2>
                <p className="card__sub">
                  {turns.length > 0
                    ? `${turns.length} turns · customer and AI receptionist`
                    : 'Conversation turns · sensitive data masked'}
                </p>
              </div>
              <span className="pill pill-cold">Call record</span>
            </div>
            <div className="transcript-tools">
              <div className="search-input">
                <Icon name="search" size={15} />
                <input
                  className="input input--sm"
                  type="text"
                  placeholder="Search transcript..."
                  aria-label="Search transcript"
                  value={transcriptQuery}
                  onChange={(event) => setTranscriptQuery(event.target.value)}
                />
              </div>
              <button
                type="button"
                className="btn btn--sm"
                onClick={handleCopyTranscript}
                disabled={turns.length === 0}
              >
                <Icon name="copy" size={14} /> Copy
              </button>
              {transcriptNotice ? (
                <span className="muted small" role="status" aria-live="polite">
                  {transcriptNotice}
                </span>
              ) : null}
            </div>
            {turns.length === 0 ? (
              <div className="card__body">
                <p className="muted">No transcript available.</p>
              </div>
            ) : visibleTurns.length === 0 ? (
              <div className="card__body">
                <p className="muted">No transcript turns match this search.</p>
              </div>
            ) : (
              <div
                className="transcript transcript--chat"
                tabIndex={0}
                aria-label="Call transcript"
              >
                {visibleTurns.map((turn, index) => {
                  const speakerClass =
                    turn.role === 'agent'
                      ? 'agent'
                      : turn.role === 'caller'
                        ? 'caller'
                        : 'other';
                  return (
                    <div
                      className={`tr-turn tr-turn--${speakerClass}`}
                      key={`${turn.role}-${index}`}
                    >
                      <div className="tr-speaker">
                        {turn.role === 'agent'
                          ? 'AI receptionist'
                          : turn.role === 'caller'
                            ? 'Customer'
                            : turn.role}
                      </div>
                      <div className="tr-bubble">
                        <p className="tr-text">{turn.displayText}</p>
                        {turn.secondaryText ? (
                          <p className="tr-text tr-text--en">{turn.secondaryText}</p>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        <aside className="call-rail stack-gap">
          <details className="card side-card call-disclosure">
            <summary className="call-disclosure__summary">
              <span className="side-card__title">Extracted answers</span>
              <span className="pill pill-cold">Recorded</span>
            </summary>
            <dl className="call-disclosure__body call-answer-grid">
              {answers.map((answer) => (
                <div key={answer.key} className="field">
                  <dt className="label">{answer.label}</dt>
                  <dd>{answer.value}</dd>
                </div>
              ))}
            </dl>
          </details>

          <section className="card side-card" aria-labelledby="call-ticket-title">
            <div className="side-card__head">
              <h2 className="side-card__title" id="call-ticket-title">
                Linked ticket
              </h2>
              {ticket && ticket.status ? (
                <span className={`pill pill-${ticket.status}`}>{ticket.status}</span>
              ) : null}
            </div>
            {ticket ? (
              <div className="stack">
                <div className="row row--between">
                  <strong>T-{String(ticket.number).padStart(4, '0')}</strong>
                  <div className="row">
                    {ticket.type ? <span className="pill">{ticket.type}</span> : null}
                    {ticket.priority ? (
                      <span className={`pill pill-${ticket.priority}`}>{ticket.priority}</span>
                    ) : null}
                  </div>
                </div>
                <p className="small">{ticket.summary || '—'}</p>
                {ticket.outcome ? (
                  <p className="muted small">Outcome: {ticket.outcome}</p>
                ) : null}
                {ticket.resolution_note ? (
                  <p className="muted small">Resolution note: {ticket.resolution_note}</p>
                ) : null}
                <p>
                  <Link className="card__link" href="/tickets">
                    View tickets <Icon name="arrow-right" size={13} />
                  </Link>
                </p>
              </div>
            ) : (
              <p className="muted small">No linked ticket.</p>
            )}
          </section>

          <section className="card side-card" aria-labelledby="call-info-title">
            <div className="side-card__head">
              <h2 className="side-card__title" id="call-info-title">
                Call information
              </h2>
            </div>
            <div className="kv">
              <div className="kv__row">
                <span className="kv__key">Caller</span>
                <span className="kv__val">
                  <span className="mono">{call.phone_e164 || '—'}</span>
                  {call.contact_id ? (
                    <>
                      {' '}
                      <Link href={`/contacts?id=${call.contact_id}`}>Contact</Link>
                    </>
                  ) : null}
                </span>
              </div>
              <div className="kv__row">
                <span className="kv__key">Started</span>
                <span className="kv__val">{formatIst(call.started_at)}</span>
              </div>
              <div className="kv__row">
                <span className="kv__key">Ended</span>
                <span className="kv__val">{formatIst(call.ended_at)}</span>
              </div>
              <div className="kv__row">
                <span className="kv__key">Duration</span>
                <span className="kv__val numeric">
                  {call.duration_sec !== null && call.duration_sec !== undefined
                    ? `${call.duration_sec} s`
                    : '—'}
                </span>
              </div>
              <div className="kv__row">
                <span className="kv__key">Direction</span>
                <span className="kv__val">{call.direction || '—'}</span>
              </div>
              <div className="kv__row">
                <span className="kv__key">Cost</span>
                <span className="kv__val numeric">
                  {formatCurrencyINR(call.charge)}
                  {call.billed_minutes !== null && call.billed_minutes !== undefined
                    ? ` · ${call.billed_minutes} billed min`
                    : ''}
                </span>
              </div>
              <div className="kv__row">
                <span className="kv__key">Catalog version</span>
                <span className="kv__val">{call.catalog_version ?? '—'}</span>
              </div>
              <div className="kv__row">
                <span className="kv__key">Review flags</span>
                <span className="kv__val row">
                  {call.review_state === 'flagged' ? (
                    <span className="pill pill-warm">Flagged</span>
                  ) : (
                    <span>{call.review_state || '—'}</span>
                  )}
                  {Array.isArray(call.review_flags) && call.review_flags.length > 0
                    ? call.review_flags.map((flag) => (
                        <span key={flag} className="pill pill-cold">
                          {flag}
                        </span>
                      ))
                    : null}
                </span>
              </div>
              <div className="kv__row">
                <span className="kv__key">Archive</span>
                <span className="kv__val">
                  {call.starred_for_archive ? '★ Starred for archive' : 'Not starred'}
                </span>
              </div>
            </div>
          </section>

          <details className="card side-card call-disclosure">
            <summary className="call-disclosure__summary">
              <span className="side-card__title" id="call-price-title">
                Quoted vs published list
              </span>
              <span
                className={`pill ${
                  summary.status === 'match'
                    ? 'pill-resolved'
                    : summary.status === 'mismatch'
                      ? 'pill-urgent'
                      : 'pill-cold'
                }`}
              >
                {summary.status === 'match'
                  ? 'Match'
                  : summary.status === 'mismatch'
                    ? 'Mismatch'
                    : 'No quote'}
              </span>
            </summary>
            <div className="call-disclosure__body stack">
              <p className="card__sub">Price check for this call</p>
              <div>
                <h3 className="side-card__title">Quoted by agent</h3>
                <p className="mt-1">
                  {call.quoted_items && String(call.quoted_items).trim()
                    ? call.quoted_items
                    : 'No quoted items recorded.'}
                </p>
                <p className="muted small mt-1">
                  Catalog version in force: {call.catalog_version ?? '—'}
                </p>
              </div>
              <hr className="divider" />
              <div>
                <h3 className="side-card__title">Published list (current confirmed catalog)</h3>
                <div className="row mt-2">
                  <span
                    className={`pill ${
                      summary.status === 'match'
                        ? 'pill-resolved'
                        : summary.status === 'mismatch'
                          ? 'pill-urgent'
                          : 'pill-cold'
                    }`}
                  >
                    {summary.status === 'match'
                      ? 'Match'
                      : summary.status === 'mismatch'
                        ? 'Mismatch'
                        : 'No quote'}
                  </span>
                  {summary.reviewFlagged ? (
                    <span className="pill pill-warm">quoted_mismatch flagged</span>
                  ) : null}
                </div>
                {summary.reason ? (
                  <p className="muted small mt-2">
                    {summary.reason === 'quoted_amount_not_published'
                      ? 'Quoted amount is not on the published list.'
                      : summary.reason === 'quoted_item_unconfirmed_or_unitless'
                        ? 'Quoted item is unconfirmed or has no unit.'
                        : summary.reason}
                  </p>
                ) : null}
                {summary.rows.length === 0 ? (
                  <p className="muted small mt-2">No matching published catalog rows.</p>
                ) : (
                  <ul className="stack mt-2">
                    {summary.rows.map((row) => (
                      <li key={row.id || `${row.brand}-${row.series}`}>
                        <div className="small">
                          {row.brand} {row.series || ''} —{' '}
                          {row.price !== null && row.price !== undefined
                            ? `₹${row.price}`
                            : '—'}{' '}
                          {row.price_unit || '(no unit)'}{' '}
                          {row.price_approx ? '(approx)' : ''}
                        </div>
                        <div className="row mt-1">
                          <span className="pill">
                            {row.needs_confirmation !== false ? 'Unconfirmed' : 'Confirmed'}
                          </span>
                          {!row.price_unit ? (
                            <span className="pill pill-warm">Unit missing</span>
                          ) : null}
                          {row.active === false ? (
                            <span className="pill pill-cold">Inactive</span>
                          ) : null}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="muted small mt-2">
                  Compared with the current confirmed catalog rows. This call recorded
                  catalog_version{' '}
                  {summary.callCatalogVersion !== null ? summary.callCatalogVersion : '—'} (call
                  catalog_version {call.catalog_version ?? '—'}). No auto-correction is applied.
                </p>
              </div>
            </div>
          </details>

          <details className="card side-card call-disclosure">
            <summary className="call-disclosure__summary">
              <span className="side-card__title" id="call-actions-title">
                Staff actions
              </span>
              <span className="role-badge">{profile?.role || 'Staff'}</span>
            </summary>
            <div className="call-disclosure__body">
            {!canReview ? (
              <p className="muted small">Viewer accounts are read-only.</p>
            ) : (
              <div className="stack">
                {hasOverride ? (
                  <div className="stack">
                    <h3 className="side-card__title">Recorded overrides</h3>
                    <ul className="stack small">
                      {call.human_override.outcome ? (
                        <li>
                          Outcome corrected:{' '}
                          {String(call.human_override.outcome.value ?? '—')} (was{' '}
                          {String(call.human_override.outcome.previous ?? '—')}) — reason:{' '}
                          {call.human_override.outcome.reason || '—'} — by:{' '}
                          {call.human_override.outcome.by || '—'} —{' '}
                          {formatIst(call.human_override.outcome.at)}
                        </li>
                      ) : null}
                      {call.human_override.transfer_answered ? (
                        <li>
                          Transfer answered:{' '}
                          {overrideTransferLabel(call.human_override.transfer_answered.value)} (was{' '}
                          {overrideTransferLabel(call.human_override.transfer_answered.previous)}) —
                          reason: {call.human_override.transfer_answered.reason || '—'} — by:{' '}
                          {call.human_override.transfer_answered.by || '—'} —{' '}
                          {formatIst(call.human_override.transfer_answered.at)}
                        </li>
                      ) : null}
                    </ul>
                  </div>
                ) : null}

                <form className="stack" onSubmit={handleOutcomeSubmit}>
                  <div className="field">
                    <label className="label" htmlFor="call-outcome-select">
                      Correct outcome
                    </label>
                    <select
                      id="call-outcome-select"
                      className="select"
                      value={outcomeValue}
                      onChange={(event) => setOutcomeValue(event.target.value)}
                    >
                      <option value="">Choose outcome</option>
                      {CALL_OUTCOMES.map((value) => (
                        <option key={value} value={value}>
                          {value}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label className="label" htmlFor="call-outcome-reason">
                      Reason (optional)
                    </label>
                    <input
                      id="call-outcome-reason"
                      type="text"
                      className="input"
                      maxLength={500}
                      value={outcomeReason}
                      onChange={(event) => setOutcomeReason(event.target.value)}
                    />
                  </div>
                  <div className="row">
                    <button
                      type="submit"
                      className="btn btn-primary"
                      disabled={savingAction !== null}
                    >
                      Save outcome
                    </button>
                  </div>
                </form>

                <div className="stack">
                  <p className="label">Transfer answered?</p>
                  {call.transferred ? (
                    <div className="row">
                      <button
                        type="button"
                        className={
                          call.transfer_answered === true ? 'btn btn-primary btn--sm' : 'btn btn--sm'
                        }
                        aria-pressed={call.transfer_answered === true}
                        disabled={savingAction !== null}
                        onClick={() =>
                          runAction(
                            {
                              call_id: call.id,
                              action: 'transfer_answered',
                              transfer_answered: true,
                            },
                            'transfer',
                          )
                        }
                      >
                        Yes
                      </button>
                      <button
                        type="button"
                        className={
                          call.transfer_answered === false ? 'btn btn-primary btn--sm' : 'btn btn--sm'
                        }
                        aria-pressed={call.transfer_answered === false}
                        disabled={savingAction !== null}
                        onClick={() =>
                          runAction(
                            {
                              call_id: call.id,
                              action: 'transfer_answered',
                              transfer_answered: false,
                            },
                            'transfer',
                          )
                        }
                      >
                        No
                      </button>
                      <span className="muted small">
                        Current:{' '}
                        {call.transfer_answered === true
                          ? 'Yes'
                          : call.transfer_answered === false
                            ? 'No'
                            : 'Unknown'}
                      </span>
                    </div>
                  ) : (
                    <p className="muted small">Not a transferred call.</p>
                  )}
                </div>

                <div className="row">
                  <button
                    type="button"
                    className="btn btn--sm"
                    aria-pressed={Boolean(call.starred_for_archive)}
                    disabled={savingAction !== null}
                    onClick={() =>
                      runAction(
                        {
                          call_id: call.id,
                          action: call.starred_for_archive ? 'unstar' : 'star',
                        },
                        'star',
                      )
                    }
                  >
                    <Icon name="star" size={14} />{' '}
                    {call.starred_for_archive ? 'Remove star' : 'Star for archive'}
                  </button>
                </div>

                {notice ? (
                  <p className="notice notice-ok" role="status">
                    {notice}
                  </p>
                ) : null}
                {actionError ? (
                  <p className="notice notice-error" role="alert">
                    {actionError}
                  </p>
                ) : null}
              </div>
            )}
            </div>
          </details>
        </aside>
      </div>
    </main>
  );
}

export default function CallPage() {
  return (
    <Suspense fallback={<p role="status" aria-live="polite">Loading call…</p>}>
      <CallView />
    </Suspense>
  );
}
