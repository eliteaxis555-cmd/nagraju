'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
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

  return (
    <main className="page">
      <header className="page-head">
        <div className="page-head-row">
          <div>
            <p className="eyebrow">Knowledge</p>
            <h1>Publish to agent</h1>
            <p className="page-subtitle">
              Preview confirmed-only agent knowledge, publish a versioned record, then record the
              manual paste or MCP apply.
            </p>
          </div>
          <div className="row">
            <span className="role-badge">{profile?.role || 'Staff'}</span>
            <span className="pill pill-cold">{publications.length} publications</span>
          </div>
        </div>
        <p className="muted small">Times shown in IST.</p>
      </header>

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
        </div>
      )}
    </main>
  );
}
