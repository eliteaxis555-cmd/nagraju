'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useDashboardSession } from '../../lib/session-context.jsx';
import { canManage } from '../../lib/admin-capabilities.mjs';
import { invokeDashboardFunction } from '../../lib/edge-client.mjs';
import { formatIst } from '../../lib/ist.mjs';
import {
  outOfDateState,
  formatIncludedEntry,
  formatExcludedReason,
  summarisePublishResult,
  buildPublishBody,
  buildRecordAppliedBody,
  buildStagingTestedBody,
  isStagingTested,
  stagingReady,
  applyMethodLabel,
} from '../../lib/knowledge.mjs';

const STALE_CATALOG_MESSAGE =
  'The catalog changed after this preview was loaded. Load the preview again before publishing.';

const PREVIEW_ERRORS = Object.freeze({
  forbidden: 'You do not have permission to load the knowledge preview.',
  unauthorized: 'Your session has expired. Sign in again.',
  invalid_request: 'Could not load the preview. Try again.',
  stale_catalog_version: STALE_CATALOG_MESSAGE,
});

const PUBLISH_ERRORS = Object.freeze({
  forbidden: 'You do not have permission to publish knowledge.',
  unauthorized: 'Your session has expired. Sign in again.',
  invalid_request: 'Could not publish knowledge. Load the preview again and try.',
  stale_catalog_version: STALE_CATALOG_MESSAGE,
});

const RECORD_ERRORS = Object.freeze({
  forbidden: 'You do not have permission to record an applied version.',
  unauthorized: 'Your session has expired. Sign in again.',
  publication_not_found: 'That publication no longer exists. Reload the publication history.',
  invalid_request: 'Check the app ID, apply method, agent version and note, then try again.',
  app_id_required: 'Enter the Sarvam app ID before recording the applied version.',
});

const STAGING_ERRORS = Object.freeze({
  forbidden: 'You do not have permission to mark staging tested.',
  unauthorized: 'Your session has expired. Sign in again.',
  publication_not_found: 'That publication no longer exists. Reload the publication history.',
  invalid_request: 'Record the applied agent version before marking staging tested.',
});

function hasAppliedRecord(publication) {
  if (!publication || typeof publication !== 'object') return false;
  const appId =
    typeof publication.applied_app_id === 'string' ? publication.applied_app_id.trim() : '';
  const version = publication.applied_agent_version;
  return appId !== '' || (version !== null && version !== undefined && version !== '');
}

function mappedErrorMessage(code, messages, fallback) {
  if (typeof code === 'string' && Object.prototype.hasOwnProperty.call(messages, code)) {
    return messages[code];
  }
  return fallback;
}

function excludedEntryLabel(entry) {
  if (!entry || typeof entry !== 'object') return 'Unnamed';
  const label = typeof entry.label === 'string' ? entry.label.trim() : '';
  if (label !== '') return label;
  const ref = typeof entry.ref === 'string' ? entry.ref.trim() : '';
  if (ref !== '') return ref;
  return 'Unnamed';
}

function excludedEntryDetail(entry) {
  if (!entry || typeof entry !== 'object') return '';
  return typeof entry.detail === 'string' ? entry.detail.trim() : '';
}

export default function PublishPage() {
  const { client, profile, status } = useDashboardSession();
  const canView = canManage(profile?.role, 'publishKnowledge');

  const [settings, setSettings] = useState(null);
  const [latestAgent, setLatestAgent] = useState(null);
  const [publications, setPublications] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [previewResult, setPreviewResult] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const [previewNotice, setPreviewNotice] = useState('');

  const [confirmChecked, setConfirmChecked] = useState(false);
  const [publishNote, setPublishNote] = useState('');
  const [publishSaving, setPublishSaving] = useState(false);
  const [publishError, setPublishError] = useState('');
  const [publishNotice, setPublishNotice] = useState('');
  const [lastPublish, setLastPublish] = useState(null);
  const [publicationId, setPublicationId] = useState(null);

  const [appId, setAppId] = useState('');
  const [applyMethod, setApplyMethod] = useState('paste');
  const [agentVersion, setAgentVersion] = useState('');
  const [applyNote, setApplyNote] = useState('');
  const [recordSaving, setRecordSaving] = useState(false);
  const [recordError, setRecordError] = useState('');
  const [recordNotice, setRecordNotice] = useState('');

  const [stagingNote, setStagingNote] = useState('');
  const [stagingSaving, setStagingSaving] = useState(false);
  const [stagingError, setStagingError] = useState('');
  const [stagingNotice, setStagingNotice] = useState('');

  const [copyNotice, setCopyNotice] = useState('');
  const [copyError, setCopyError] = useState('');

  const requestSeqRef = useRef(0);
  const loadedRef = useRef(false);

  const load = useCallback(async () => {
    if (!client || status !== 'active' || !canManage(profile?.role, 'publishKnowledge')) return;
    const seq = requestSeqRef.current + 1;
    requestSeqRef.current = seq;
    const initial = !loadedRef.current;
    if (initial) {
      setLoading(true);
    }
    setLoadError('');
    try {
      const [settingsRes, agentsRes, publicationsRes] = await Promise.all([
        client
          .from('settings')
          .select('catalog_version, published_catalog_version')
          .eq('id', 1)
          .maybeSingle(),
        client
          .from('agents')
          .select('sarvam_app_id, app_version')
          .order('app_version', { ascending: false, nullsFirst: false })
          .limit(1),
        client
          .from('knowledge_publications')
          .select(
            'id, catalog_version, created_at, apply_method, applied_app_id, applied_agent_version, applied_at, staging_tested_at, staging_tested_note, note',
          )
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .limit(20),
      ]);
      if (seq !== requestSeqRef.current) return;
      if (settingsRes?.error || agentsRes?.error || publicationsRes?.error) {
        throw new Error('load_failed');
      }
      const agentRows = Array.isArray(agentsRes?.data) ? agentsRes.data : [];
      const publicationRows = Array.isArray(publicationsRes?.data) ? publicationsRes.data : [];
      setSettings(settingsRes?.data ?? null);
      setLatestAgent(agentRows.length > 0 ? agentRows[0] : null);
      setPublications(publicationRows);
      setPublicationId((current) => {
        if (
          current !== null &&
          publicationRows.some((row) => row && String(row.id) === String(current))
        ) {
          return current;
        }
        return publicationRows.length > 0 ? publicationRows[0].id : current;
      });
      loadedRef.current = true;
      setLoading(false);
    } catch {
      if (seq !== requestSeqRef.current) return;
      if (!loadedRef.current) {
        setSettings(null);
        setLatestAgent(null);
        setPublications([]);
        setLoading(false);
        setLoadError('Could not load publish data. Try again.');
      }
    }
  }, [client, profile?.role, status]);

  useEffect(() => {
    if (status === 'active' && client && canManage(profile?.role, 'publishKnowledge')) {
      load();
    }
  }, [status, client, profile?.role, load]);

  useEffect(() => {
    return () => {
      requestSeqRef.current += 1;
    };
  }, []);

  const latestAppId =
    latestAgent && typeof latestAgent.sarvam_app_id === 'string'
      ? latestAgent.sarvam_app_id.trim()
      : '';

  useEffect(() => {
    if (latestAppId) {
      setAppId((current) => (current === '' ? latestAppId : current));
    }
  }, [latestAppId]);

  const selectedPublication = useMemo(() => {
    if (publicationId !== null && publicationId !== undefined) {
      const match = publications.find((row) => row && String(row.id) === String(publicationId));
      if (match) return match;
      if (lastPublish && String(lastPublish.id) === String(publicationId)) return lastPublish;
    }
    if (publications.length > 0) return publications[0];
    return lastPublish || null;
  }, [publications, publicationId, lastPublish]);

  const handleLoadPreview = async () => {
    if (!client || previewLoading) return;
    setPreviewLoading(true);
    setPreviewError('');
    setPreviewNotice('');
    try {
      // knowledge-publish preview action: the server builds the confirmed-only block.
      const result = await invokeDashboardFunction(client, 'knowledge-publish', {
        action: 'preview',
      });
      if (result && result.ok && result.data && result.data.ok === true) {
        const data = result.data;
        setPreviewResult(data);
        setConfirmChecked(false);
        setPublishError('');
        setPublishNotice('');
        setPreviewNotice('Preview loaded from confirmed-only server output.');
      } else {
        const code =
          result && result.data && typeof result.data.error === 'string'
            ? result.data.error
            : '';
        setPreviewResult(null);
        setPreviewError(
          mappedErrorMessage(
            code,
            PREVIEW_ERRORS,
            'Could not load the knowledge preview. Try again.',
          ),
        );
      }
    } catch {
      setPreviewResult(null);
      setPreviewError('Could not load the knowledge preview. Try again.');
    } finally {
      setPreviewLoading(false);
    }
  };

  const handlePublish = async (event) => {
    event.preventDefault();
    if (publishSaving || !previewResult || !confirmChecked) return;
    setPublishError('');
    setPublishNotice('');
    const body = buildPublishBody(previewResult.catalog_version, publishNote);
    setPublishSaving(true);
    try {
      // knowledge-publish publish action: body.action is 'publish' from buildPublishBody.
      const response = await invokeDashboardFunction(client, 'knowledge-publish', body);
      if (response && response.ok) {
        const data = response.data || {};
        const savedPublication =
          data.publication && typeof data.publication === 'object' ? data.publication : null;
        if (savedPublication) {
          setLastPublish(savedPublication);
          if (savedPublication.id !== undefined && savedPublication.id !== null) {
            setPublicationId(savedPublication.id);
          }
        }
        setPreviewResult((current) => {
          const base = current && typeof current === 'object' ? current : {};
          const nextCatalogVersion =
            savedPublication && savedPublication.catalog_version !== undefined
              ? savedPublication.catalog_version
              : base.catalog_version;
          return {
            ...base,
            catalog_version: nextCatalogVersion,
            published_catalog_version: nextCatalogVersion,
            out_of_date: false,
            confirmed_only: true,
            knowledge_text:
              typeof data.knowledge_text === 'string' ? data.knowledge_text : base.knowledge_text,
            preview: typeof data.preview === 'string' ? data.preview : base.preview,
            included: Array.isArray(data.included) ? data.included : base.included || [],
            excluded: Array.isArray(data.excluded) ? data.excluded : base.excluded || [],
            warnings: Array.isArray(data.warnings) ? data.warnings : base.warnings || [],
          };
        });
        setConfirmChecked(false);
        setPublishNote('');
        setPublishNotice(
          data.changed === true
            ? 'Knowledge published and recorded.'
            : 'Latest publication already matches this catalog version; no new record was created.',
        );
        await load();
      } else {
        const code =
          response && response.data && typeof response.data.error === 'string'
            ? response.data.error
            : '';
        setPublishError(
          mappedErrorMessage(code, PUBLISH_ERRORS, 'Could not publish knowledge. Try again.'),
        );
      }
    } catch {
      setPublishError('Could not publish knowledge. Try again.');
    } finally {
      setPublishSaving(false);
    }
  };

  const handleCopyBlock = async () => {
    setCopyNotice('');
    setCopyError('');
    const text =
      previewResult && typeof previewResult.knowledge_text === 'string'
        ? previewResult.knowledge_text
        : '';
    if (!text) {
      setCopyError('Load the preview first so there is a knowledge block to copy.');
      return;
    }
    try {
      if (
        typeof navigator === 'undefined' ||
        !navigator.clipboard ||
        typeof navigator.clipboard.writeText !== 'function'
      ) {
        throw new Error('clipboard_unavailable');
      }
      await navigator.clipboard.writeText(text);
      setCopyNotice('Knowledge block copied. Paste it into the Sarvam agent or MCP session.');
    } catch {
      setCopyError('Could not copy automatically. Select the knowledge text and copy it manually.');
    }
  };

  const handleRecordApplied = async (event) => {
    event.preventDefault();
    if (recordSaving) return;
    setRecordError('');
    setRecordNotice('');
    if (
      !selectedPublication ||
      selectedPublication.id === null ||
      selectedPublication.id === undefined
    ) {
      setRecordError('Publish a version first so there is a saved publication to record.');
      return;
    }
    const body = buildRecordAppliedBody({
      publicationId: selectedPublication.id,
      appId,
      applyMethod,
      agentVersion,
      note: applyNote,
    });
    if (
      typeof body.publication_id !== 'number' ||
      !Number.isInteger(body.publication_id) ||
      body.publication_id <= 0
    ) {
      setRecordError('Publish a version first so there is a saved publication to record.');
      return;
    }
    if (typeof body.app_id !== 'string' || body.app_id.trim() === '') {
      setRecordError('Enter the Sarvam app ID for the agent version.');
      return;
    }
    if (
      typeof body.agent_version !== 'number' ||
      !Number.isInteger(body.agent_version) ||
      body.agent_version <= 0
    ) {
      setRecordError('Enter the agent version as a positive whole number.');
      return;
    }
    if (body.apply_method !== 'paste' && body.apply_method !== 'mcp') {
      setRecordError('Choose paste or MCP as the apply method.');
      return;
    }
    setRecordSaving(true);
    try {
      // knowledge-publish record_applied action: developer-reported manual paste or MCP apply only.
      const result = await invokeDashboardFunction(client, 'knowledge-publish', body);
      if (result && result.ok) {
        const changed = !(result.data && result.data.changed === false);
        setRecordNotice(
          changed
            ? `Applied version ${body.agent_version} recorded for publication #${body.publication_id}.`
            : `Applied version ${body.agent_version} was already recorded for publication #${body.publication_id}.`,
        );
        setAgentVersion('');
        setApplyNote('');
        await load();
      } else {
        const code =
          result && result.data && typeof result.data.error === 'string'
            ? result.data.error
            : '';
        setRecordError(
          mappedErrorMessage(
            code,
            RECORD_ERRORS,
            'Could not record the applied version. Try again.',
          ),
        );
      }
    } catch {
      setRecordError('Could not record the applied version. Try again.');
    } finally {
      setRecordSaving(false);
    }
  };

  const handleMarkStaging = async (event) => {
    event.preventDefault();
    if (stagingSaving) return;
    setStagingError('');
    setStagingNotice('');
    if (
      !selectedPublication ||
      selectedPublication.id === null ||
      selectedPublication.id === undefined
    ) {
      setStagingError('Publish a version first so there is a saved publication to mark staging tested.');
      return;
    }
    if (!stagingReady(selectedPublication)) {
      setStagingError('Record the applied agent version before marking staging tested.');
      return;
    }
    const body = buildStagingTestedBody({
      publicationId: selectedPublication.id,
      note: stagingNote,
    });
    if (
      typeof body.publication_id !== 'number' ||
      !Number.isInteger(body.publication_id) ||
      body.publication_id <= 0
    ) {
      setStagingError('Publish a version first so there is a saved publication to mark staging tested.');
      return;
    }
    setStagingSaving(true);
    try {
      // knowledge-publish mark_staging_tested action: records staging verification only.
      const result = await invokeDashboardFunction(client, 'knowledge-publish', body);
      if (result && result.ok) {
        const testedAt =
          result.data && result.data.staging_tested_at ? result.data.staging_tested_at : null;
        const alreadyRecorded = result.data && result.data.changed === false;
        if (testedAt) {
          setStagingNotice(
            alreadyRecorded
              ? `Staging test was already recorded at ${formatIst(testedAt)}.`
              : `Staging test recorded at ${formatIst(testedAt)}.`,
          );
        } else {
          setStagingNotice(
            alreadyRecorded ? 'Staging test was already recorded.' : 'Staging test recorded.',
          );
        }
        setStagingNote('');
        await load();
      } else {
        const code =
          result && result.data && typeof result.data.error === 'string'
            ? result.data.error
            : '';
        setStagingError(
          mappedErrorMessage(
            code,
            STAGING_ERRORS,
            'Could not mark staging tested. Try again.',
          ),
        );
      }
    } catch {
      setStagingError('Could not mark staging tested. Try again.');
    } finally {
      setStagingSaving(false);
    }
  };

  if (status !== 'active') {
    return (
      <main className="page">
        <p role="status" aria-live="polite">
          Checking session…
        </p>
      </main>
    );
  }

  if (!canView) {
    return (
      <main className="page">
        <header className="page-head">
          <h1>Publish to agent</h1>
        </header>
        <p className="notice notice-error" role="alert">
          Not authorised: only administrators and managers can view the Publish to agent screen.
        </p>
      </main>
    );
  }

  const outOfDate = outOfDateState(settings?.catalog_version, settings?.published_catalog_version);
  const previewSummary = summarisePublishResult(previewResult);
  const includedEntries =
    previewResult && Array.isArray(previewResult.included)
      ? previewResult.included.filter((entry) => entry && typeof entry === 'object')
      : [];
  const excludedEntries =
    previewResult && Array.isArray(previewResult.excluded)
      ? previewResult.excluded.filter((entry) => entry && typeof entry === 'object')
      : [];
  const knowledgeText =
    previewResult && typeof previewResult.knowledge_text === 'string'
      ? previewResult.knowledge_text
      : '';
  const previewSummaryText =
    previewResult && typeof previewResult.preview === 'string' ? previewResult.preview : '';
  const canMarkStaging = stagingReady(selectedPublication);
  const stepPreviewDone = Boolean(previewResult);
  const stepTestDone = Boolean(selectedPublication && isStagingTested(selectedPublication));
  const stepReleaseDone = Boolean(lastPublish) && !outOfDate.outOfDate;
  const activeStep = !stepPreviewDone ? 2 : !selectedPublication || !stepTestDone ? 3 : 4;

  return (
    <main className="page">
      <header className="page-head">
        <div className="page-head-row">
          <div>
            <p className="eyebrow">Publish to agent</p>
            <h1>Publish changes to AI agent</h1>
            <p className="page-subtitle">
              Review confirmed-only knowledge, test the agent version, then release it without
              confusing a saved draft with a live version.
            </p>
          </div>
          <div className="row">
            <span className="role-badge">{profile?.role || 'Staff'}</span>
            <span className="pill pill-cold">{publications.length} publications</span>
          </div>
        </div>
        <p className="muted small">Times shown in IST.</p>
      </header>

      <div className="stepper" role="list" aria-label="Publishing steps">
        {[
          { n: 1, label: 'Review changes', href: '#catalog-versions-heading', done: true },
          { n: 2, label: 'Preview agent knowledge', href: '#preview-heading', done: stepPreviewDone },
          { n: 3, label: 'Test version', href: '#staging-tested-heading', done: stepTestDone },
          { n: 4, label: 'Release', href: '#publish-heading', done: stepReleaseDone },
        ].map((step) => (
          <a
            key={step.n}
            className={
              step.n === activeStep
                ? 'step is-active'
                : step.done
                  ? 'step is-done'
                  : 'step'
            }
            href={step.href}
            role="listitem"
          >
            <span className="step__num">{step.done ? '✓' : step.n}</span>
            {step.n}. {step.label}
          </a>
        ))}
      </div>

      <div className="row publish-status-legend" aria-label="Publishing states">
        <span className="badge badge--amber">Needs confirmation</span>
        <span className="badge badge--green">Confirmed</span>
        <span className="badge badge--neutral">Draft changes</span>
        <span className="badge badge--blue">Ready for testing</span>
        <span className="badge badge--green">Tested</span>
        <span className="badge badge--blue">Live</span>
        <span className="badge badge--red">Release failed</span>
      </div>

      {loading ? (
        <p role="status" aria-live="polite">
          Loading publish data…
        </p>
      ) : loadError ? (
        <div className="notice notice-error" role="alert">
          <p>{loadError}</p>
          <button type="button" className="btn" onClick={() => load()}>
            Retry
          </button>
        </div>
      ) : (
        <div className="stack">
          <section className="card stack" aria-labelledby="catalog-versions-heading">
            <div className="card-head">
              <p className="eyebrow">Step 1 · Review changes</p>
              <h2 id="catalog-versions-heading" className="section-title">
                Catalog versions
              </h2>
              <div className="row">
                <span className="pill pill-cold">
                  Catalog version: {outOfDate.catalogVersion ?? '—'}
                </span>
                <span className="pill pill-cold">
                  Published version:{' '}
                  {outOfDate.publishedCatalogVersion ?? 'Not published'}
                </span>
              </div>
            </div>
            {outOfDate.outOfDate ? (
              <p className="notice notice-warn" role="status">
                <span>
                  <strong className="notice-title">{outOfDate.message}</strong>
                  Catalog version {outOfDate.catalogVersion ?? '—'} is ahead of published version{' '}
                  {outOfDate.publishedCatalogVersion ?? 'none'}. Load the preview and publish to
                  update agent knowledge.
                </span>
              </p>
            ) : (
              <p className="muted">
                Agent knowledge matches catalog version {outOfDate.catalogVersion ?? '—'}.
              </p>
            )}
            {latestAgent && latestAgent.sarvam_app_id ? (
              <p className="muted small">
                Latest recorded agent app:{' '}
                <span className="mono">{latestAgent.sarvam_app_id}</span>
                {latestAgent.app_version !== null && latestAgent.app_version !== undefined
                  ? ` · version ${latestAgent.app_version}`
                  : ''}
              </p>
            ) : null}
          </section>

          <section className="card stack" aria-labelledby="preview-heading">
            <div className="card-head">
              <div>
                <p className="eyebrow">Step 2 · Preview agent knowledge</p>
                <h2 id="preview-heading" className="section-title">
                  Confirmed-only preview
                </h2>
                <p className="muted small">
                  The server generates the knowledge block from confirmed rows only. It is never
                  built in the browser.
                </p>
              </div>
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleLoadPreview}
                disabled={previewLoading}
              >
                {previewLoading ? 'Loading preview…' : 'Load preview'}
              </button>
            </div>

            {previewLoading ? (
              <p role="status" aria-live="polite">
                Loading preview…
              </p>
            ) : null}

            {previewError ? (
              <div className="notice notice-error" role="alert">
                <p>{previewError}</p>
                <button
                  type="button"
                  className="btn"
                  onClick={handleLoadPreview}
                  disabled={previewLoading}
                >
                  Retry
                </button>
              </div>
            ) : null}

            {previewNotice ? (
              <p className="notice notice-ok" role="status">
                {previewNotice}
              </p>
            ) : null}

            {!previewResult ? (
              <div className="empty-state">
                <strong className="empty-state-title">No preview loaded yet.</strong>
                <span>Load the preview to review what the agent will be told before publishing.</span>
              </div>
            ) : (
              <div className="stack">
                {previewResult.confirmed_only === true ? (
                  <div className="row">
                    <span className="pill pill-cold">Confirmed-only generator</span>
                  </div>
                ) : null}

                <div className="kpi-grid" aria-label="Preview summary counts">
                  <article className="stat-card">
                    <span className="stat-card-label">Included rows</span>
                    <strong className="stat-card-value numeric">
                      {previewSummary.includedTotal}
                    </strong>
                    <span className="stat-card-meta">
                      Branches {previewSummary.includedBranches} · Catalog{' '}
                      {previewSummary.includedCatalog}
                    </span>
                  </article>
                  <article className="stat-card">
                    <span className="stat-card-label">Excluded rows</span>
                    <strong className="stat-card-value numeric">
                      {previewSummary.excludedCount}
                    </strong>
                    <span className="stat-card-meta">
                      Unconfirmed, inactive or unpriced rows
                    </span>
                  </article>
                  <article className="stat-card">
                    <span className="stat-card-label">Warnings</span>
                    <strong className="stat-card-value numeric">
                      {previewSummary.warnings.length}
                    </strong>
                    <span className="stat-card-meta">Review before publishing</span>
                  </article>
                </div>

                <div className="grid-2">
                  <div className="stack">
                    <h3>Included entries</h3>
                    {includedEntries.length === 0 ? (
                      <p className="muted">No confirmed entries included.</p>
                    ) : (
                      <ul className="stack">
                        {includedEntries.map((entry, index) => (
                          <li
                            key={`included-${entry.type || 'entry'}-${entry.ref || index}-${index}`}
                          >
                            {formatIncludedEntry(entry)}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <div className="stack">
                    <h3>Excluded entries</h3>
                    {excludedEntries.length === 0 ? (
                      <p className="muted">No rows excluded.</p>
                    ) : (
                      <ul className="stack">
                        {excludedEntries.map((entry, index) => {
                          const detail = excludedEntryDetail(entry);
                          return (
                            <li
                              key={`excluded-${entry.type || 'entry'}-${entry.ref || index}-${index}`}
                            >
                              <span>{excludedEntryLabel(entry)}</span>{' '}
                              <span className="pill pill-warm">
                                {formatExcludedReason(entry.reason)}
                              </span>
                              {detail ? <span className="muted"> — {detail}</span> : null}
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                </div>

                <div className="stack">
                  <h3>Warnings</h3>
                  {previewSummary.warnings.length === 0 ? (
                    <p className="muted">No warnings.</p>
                  ) : (
                    <ul className="stack">
                      {previewSummary.warnings.map((warning, index) => (
                        <li key={`warning-${index}`}>{warning}</li>
                      ))}
                    </ul>
                  )}
                </div>

                {previewSummaryText ? (
                  <div className="stack">
                    <h3>Preview summary</h3>
                    <div
                      className="transcript-scroll"
                      tabIndex={0}
                      aria-label="Server-generated preview summary"
                    >
                      <pre className="mono">{previewSummaryText}</pre>
                    </div>
                  </div>
                ) : null}

                <div className="stack">
                  <h3>Generated agent knowledge text</h3>
                  <div
                    className="transcript-scroll"
                    tabIndex={0}
                    aria-label="Generated agent knowledge text"
                  >
                    <pre className="mono">{knowledgeText}</pre>
                  </div>
                </div>
              </div>
            )}
          </section>

          <section className="card stack" aria-labelledby="publish-heading">
            <div className="card-head">
              <div>
                <p className="eyebrow">Step 4 · Release confirmation</p>
                <h2 id="publish-heading" className="section-title">
                  Publish knowledge record
                </h2>
                <p className="muted small">
                  Publishing records the server-generated block and sets the published catalog
                  version. Rows marked unconfirmed or missing a price unit stay excluded.
                </p>
              </div>
            </div>
            <form className="stack" onSubmit={handlePublish}>
              <p className="note-box">
                Active calls: <strong>Unknown</strong>. The dashboard cannot read a live call count
                here. Calls already in progress finish normally; new incoming calls may not be
                answered during a short deployment pause.
              </p>
              <label className="checkbox-row" htmlFor="publish-confirm">
                <input
                  id="publish-confirm"
                  type="checkbox"
                  checked={confirmChecked}
                  disabled={!previewResult || publishSaving}
                  onChange={(event) => setConfirmChecked(event.target.checked)}
                />
                <span>
                  I have reviewed the preview and understand unconfirmed and unit-less rows are
                  excluded
                </span>
              </label>
              <div className="field">
                <label className="label" htmlFor="publish-note">
                  Publication note (optional)
                </label>
                <textarea
                  id="publish-note"
                  className="textarea"
                  maxLength={500}
                  value={publishNote}
                  disabled={publishSaving}
                  onChange={(event) => setPublishNote(event.target.value)}
                />
              </div>
              {!previewResult ? (
                <p className="field-hint">
                  Load the preview first. Publishing uses the previewed catalog version.
                </p>
              ) : null}
              {publishError ? (
                <div className="notice notice-error" role="alert">
                  <p>{publishError}</p>
                </div>
              ) : null}
              {publishNotice ? (
                <div className="notice notice-ok stack" role="status">
                  <p>{publishNotice}</p>
                  {lastPublish ? (
                    <p className="mono">
                      Publication #{lastPublish.id} · Catalog version{' '}
                      {lastPublish.catalog_version ?? '—'} · Created{' '}
                      {formatIst(lastPublish.created_at)}
                    </p>
                  ) : null}
                </div>
              ) : null}
              <div className="form-actions">
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={!previewResult || !confirmChecked || publishSaving}
                >
                  {publishSaving ? 'Publishing…' : 'Publish'}
                </button>
              </div>
            </form>
          </section>

          <section className="card stack" aria-labelledby="manual-apply-heading">
            <div className="card-head">
              <div>
                <h2 id="manual-apply-heading" className="section-title">
                  Manual-assisted apply
                </h2>
                <p className="muted small">
                  Developer-reported apply steps; the dashboard never calls Sarvam on its own.
                </p>
              </div>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={handleCopyBlock}
                disabled={!knowledgeText}
              >
                Copy block
              </button>
            </div>
            <p>
              No unattended Sarvam authoring API is called. A developer copies the generated
              knowledge block, applies it with a manual paste or a Sarvam MCP session, commits a
              new agent version, and tests it on staging.
            </p>
            <ol className="stack">
              <li>Load the preview and review included, excluded and warning rows.</li>
              <li>Publish the versioned knowledge record.</li>
              <li>
                Copy the block and apply it via paste or a Sarvam MCP session, then commit a new
                agent version.
              </li>
              <li>
                Test the committed version on staging, then record the applied version and mark
                staging tested below.
              </li>
            </ol>
            {copyNotice ? (
              <p className="notice notice-ok" role="status">
                {copyNotice}
              </p>
            ) : null}
            {copyError ? (
              <p className="notice notice-error" role="alert">
                {copyError}
              </p>
            ) : null}
          </section>

          <form
            className="form-section stack"
            onSubmit={handleRecordApplied}
            aria-labelledby="record-applied-heading"
          >
            <div className="card-head">
              <div>
                <h2 id="record-applied-heading" className="section-title">
                  Record applied version
                </h2>
                <p className="muted small">
                  Record the version the developer committed after applying the block. No Sarvam
                  call is made and nothing is fabricated.
                </p>
              </div>
            </div>
            {selectedPublication ? (
              <p className="muted small">
                Working publication:{' '}
                <span className="mono">#{selectedPublication.id}</span> · Catalog version{' '}
                {selectedPublication.catalog_version ?? '—'}
              </p>
            ) : (
              <p className="field-hint">
                Publish a version first; recording an applied version needs a saved publication.
              </p>
            )}
            <div className="form-grid">
              <div className="field">
                <label className="label" htmlFor="record-app-id">
                  Sarvam app ID
                </label>
                <input
                  id="record-app-id"
                  className="input"
                  type="text"
                  maxLength={200}
                  autoComplete="off"
                  value={appId}
                  disabled={recordSaving}
                  onChange={(event) => setAppId(event.target.value)}
                />
                <p className="field-hint">
                  Prefilled from the latest recorded agent when available; edit if the agent
                  changed.
                </p>
              </div>
              <div className="field">
                <label className="label" htmlFor="record-apply-method">
                  Apply method
                </label>
                <select
                  id="record-apply-method"
                  className="select"
                  value={applyMethod}
                  disabled={recordSaving}
                  onChange={(event) => setApplyMethod(event.target.value)}
                >
                  <option value="paste">Paste (manual)</option>
                  <option value="mcp">MCP session</option>
                </select>
              </div>
              <div className="field">
                <label className="label" htmlFor="record-agent-version">
                  Agent version
                </label>
                <input
                  id="record-agent-version"
                  className="input"
                  type="number"
                  min="1"
                  step="1"
                  inputMode="numeric"
                  value={agentVersion}
                  disabled={recordSaving}
                  onChange={(event) => setAgentVersion(event.target.value)}
                />
                <p className="field-hint">
                  Positive whole number from the committed Sarvam agent version.
                </p>
              </div>
              <div className="field">
                <label className="label" htmlFor="record-note">
                  Note (optional)
                </label>
                <textarea
                  id="record-note"
                  className="textarea"
                  maxLength={500}
                  value={applyNote}
                  disabled={recordSaving}
                  onChange={(event) => setApplyNote(event.target.value)}
                />
              </div>
            </div>
            {recordError ? (
              <p className="notice notice-error" role="alert">
                {recordError}
              </p>
            ) : null}
            {recordNotice ? (
              <p className="notice notice-ok" role="status">
                {recordNotice}
              </p>
            ) : null}
            <div className="form-actions">
              <button
                type="submit"
                className="btn btn-primary"
                disabled={recordSaving || !selectedPublication}
              >
                {recordSaving ? 'Recording…' : 'Record applied version'}
              </button>
            </div>
          </form>

          <form
            className="form-section stack"
            onSubmit={handleMarkStaging}
            aria-labelledby="staging-tested-heading"
          >
            <div className="card-head">
              <div>
                <p className="eyebrow">Step 3 · Test version</p>
                <h2 id="staging-tested-heading" className="section-title">
                  Mark staging tested
                </h2>
                <p className="muted small">
                  Record that the applied agent version was tested on staging before any guarded
                  release.
                </p>
              </div>
            </div>
            {selectedPublication ? (
              <p className="muted small">
                Working publication:{' '}
                <span className="mono">#{selectedPublication.id}</span> · Applied agent version{' '}
                {selectedPublication.applied_agent_version ?? 'not recorded'}
              </p>
            ) : null}
            <div className="field">
              <label className="label" htmlFor="staging-note">
                Staging test note (optional)
              </label>
              <textarea
                id="staging-note"
                className="textarea"
                maxLength={500}
                value={stagingNote}
                disabled={stagingSaving}
                onChange={(event) => setStagingNote(event.target.value)}
              />
            </div>
            {!canMarkStaging ? (
              <p className="field-hint">
                Record the applied agent version before marking staging tested.
              </p>
            ) : null}
            {stagingError ? (
              <p className="notice notice-error" role="alert">
                {stagingError}
              </p>
            ) : null}
            {stagingNotice ? (
              <p className="notice notice-ok" role="status">
                {stagingNotice}
              </p>
            ) : null}
            <div className="form-actions">
              <button
                type="submit"
                className="btn btn-primary"
                disabled={!canMarkStaging || stagingSaving}
              >
                {stagingSaving ? 'Saving…' : 'Mark staging tested'}
              </button>
            </div>
          </form>

          <section className="card stack" aria-labelledby="publish-history-heading">
            <div className="card-head">
              <div>
                <h2 id="publish-history-heading" className="section-title">
                  Publication history
                </h2>
                <p className="muted small">
                  Latest 20 recorded versions under row-level security. Times shown in IST.
                </p>
              </div>
              <span className="pill pill-cold">{publications.length} shown</span>
            </div>
            {publications.length === 0 ? (
              <div className="empty-state">
                <strong className="empty-state-title">No publications yet.</strong>
                <span>Load the preview and publish to record the first version.</span>
              </div>
            ) : (
              <div
                className="table-wrap"
                tabIndex={0}
                aria-label="Scrollable publication history table"
              >
                <table className="table">
                  <thead>
                    <tr>
                      <th scope="col">ID</th>
                      <th scope="col">Catalog version</th>
                      <th scope="col">Created (IST)</th>
                      <th scope="col">Apply method</th>
                      <th scope="col">Applied app / version</th>
                      <th scope="col">Staging tested</th>
                      <th scope="col">Note</th>
                    </tr>
                  </thead>
                  <tbody>
                    {publications.map((publication) => {
                      const tested = isStagingTested(publication);
                      const ready = stagingReady(publication);
                      const applied = hasAppliedRecord(publication);
                      return (
                        <tr key={publication.id}>
                          <td className="mono">#{publication.id}</td>
                          <td className="numeric">{publication.catalog_version ?? '—'}</td>
                          <td className="mono">{formatIst(publication.created_at)}</td>
                          <td>{applyMethodLabel(publication.apply_method)}</td>
                          <td>
                            {applied ? (
                              <div className="stack">
                                <span className="mono">{publication.applied_app_id || '—'}</span>
                                <span className="muted">
                                  Version {publication.applied_agent_version ?? '—'}
                                </span>
                              </div>
                            ) : (
                              <span className="muted">Not recorded</span>
                            )}
                          </td>
                          <td>
                            {tested ? (
                              <div className="stack">
                                <span className="mono">
                                  {formatIst(publication.staging_tested_at)}
                                </span>
                                {publication.staging_tested_note ? (
                                  <span className="muted">{publication.staging_tested_note}</span>
                                ) : null}
                              </div>
                            ) : ready ? (
                              <span className="pill pill-warm">Not staging tested</span>
                            ) : (
                              <span className="pill">Not applied</span>
                            )}
                          </td>
                          <td>
                            {publication.note ? (
                              publication.note
                            ) : (
                              <span className="muted">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}
    </main>
  );
}
