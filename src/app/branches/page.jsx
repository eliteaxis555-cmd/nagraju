'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useDashboardSession } from '../../lib/session-context.jsx';
import { canManage } from '../../lib/admin-capabilities.mjs';
import { invokeDashboardFunction } from '../../lib/edge-client.mjs';
import { formatIst } from '../../lib/ist.mjs';
import {
  branchHoursText,
  outOfDateBanner,
  validateBranchForm,
} from '../../lib/editors.mjs';

function BranchGlyph({ branch }) {
  const name = String(branch.name || '').toLowerCase();
  if (branch.is_head_office === true) {
    return (
      <svg className="icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M6 22V4l6-2 6 2v18M4 22h16M10 8h.01M14 8h.01M10 12h.01M14 12h.01M10 16h.01M14 16h.01" />
      </svg>
    );
  }
  if (name.includes('light')) {
    return (
      <svg className="icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.7c.6.5 1 1.2 1 2V17h6v-.3c0-.8.4-1.5 1-2A7 7 0 0 0 12 2z" />
      </svg>
    );
  }
  if (name.includes('sanitary')) {
    return (
      <svg className="icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 2.5S5 9.5 5 14a7 7 0 0 0 14 0c0-4.5-7-11.5-7-11.5z" />
        <path d="M8.5 14a3.5 3.5 0 0 0 3.5 3.5" />
      </svg>
    );
  }
  return (
    <svg className="icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 9l1.5-5h15L21 9M4 9v11h16V9M9 20v-6h6v6M3 9h18" />
    </svg>
  );
}

const BRANCH_UPDATE_ERRORS = Object.freeze({
  forbidden: 'You do not have permission to update branches.',
  branch_not_found: 'This branch no longer exists. Reload the page.',
  invalid_payload: 'Check the form and try again.',
});

function branchUpdateErrorMessage(code) {
  if (
    typeof code === 'string' &&
    Object.prototype.hasOwnProperty.call(BRANCH_UPDATE_ERRORS, code)
  ) {
    return BRANCH_UPDATE_ERRORS[code];
  }
  return 'Could not save the branch. Try again.';
}

function editFormFromBranch(branch) {
  const source = branch && typeof branch === 'object' ? branch : {};
  return {
    name: typeof source.name === 'string' ? source.name : '',
    sells: Array.isArray(source.sells) ? source.sells.join(', ') : '',
    phone_e164: typeof source.phone_e164 === 'string' ? source.phone_e164 : '',
    address: typeof source.address === 'string' ? source.address : '',
    landmark: typeof source.landmark === 'string' ? source.landmark : '',
    hours: branchHoursText(source.hours),
    active: source.active !== false,
    needs_confirmation: source.needs_confirmation !== false,
    sort:
      source.sort === null || source.sort === undefined ? '' : String(source.sort),
  };
}

function BranchEditForm({ client, branch, onDone, onCancel, onNotice }) {
  const [form, setForm] = useState(() => editFormFromBranch(branch));
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const updateField = (key, value) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (saving) return;
    setFormError('');
    if (typeof onNotice === 'function') onNotice('');

    const candidate = {
      name: form.name,
      sells: form.sells,
      phone_e164: form.phone_e164,
      address: form.address,
      landmark: form.landmark,
      hours: form.hours,
      active: form.active,
      needs_confirmation: form.needs_confirmation,
      sort: form.sort,
    };
    const check = validateBranchForm(candidate, { isCreate: false });
    if (!check.ok) {
      setFormError(check.error);
      return;
    }

    setSaving(true);
    try {
      const result = await invokeDashboardFunction(client, 'branches-update', {
        branch_id: branch.id,
        branch: check.value,
      });
      if (result && result.ok) {
        setFormError('');
        if (typeof onNotice === 'function') onNotice('Branch saved.');
        if (typeof onDone === 'function') await onDone();
      } else {
        const code =
          result && result.data && typeof result.data.error === 'string'
            ? result.data.error
            : '';
        setFormError(branchUpdateErrorMessage(code));
      }
    } catch {
      setFormError('Could not save the branch. Try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className="stack" onSubmit={handleSubmit}>
      <div className="form-grid">
        <div className="field">
          <span className="label">Branch code (cannot be changed)</span>
          <span className="mono">{branch.code}</span>
        </div>
        <div className="field">
          <label className="label" htmlFor={`branch-name-${branch.id}`}>
            Branch name
          </label>
          <input
            id={`branch-name-${branch.id}`}
            className="input"
            type="text"
            maxLength={120}
            value={form.name}
            onChange={(event) => updateField('name', event.target.value)}
            disabled={saving}
          />
        </div>
        <div className="field">
          <label className="label" htmlFor={`branch-sells-${branch.id}`}>
            Sells (comma-separated)
          </label>
          <input
            id={`branch-sells-${branch.id}`}
            className="input"
            type="text"
            value={form.sells}
            onChange={(event) => updateField('sells', event.target.value)}
            disabled={saving}
          />
          <span className="field-hint">
            Separate items with commas. Up to 20 entries, 80 characters each.
          </span>
        </div>
        <div className="field">
          <label className="label" htmlFor={`branch-phone-${branch.id}`}>
            Phone (E.164)
          </label>
          <input
            id={`branch-phone-${branch.id}`}
            className="input"
            type="text"
            value={form.phone_e164}
            onChange={(event) => updateField('phone_e164', event.target.value)}
            disabled={saving}
          />
          <span className="field-hint">
            Include the country code, for example +919876543210.
          </span>
        </div>
        <div className="field">
          <label className="label" htmlFor={`branch-address-${branch.id}`}>
            Address
          </label>
          <input
            id={`branch-address-${branch.id}`}
            className="input"
            type="text"
            maxLength={300}
            value={form.address}
            onChange={(event) => updateField('address', event.target.value)}
            disabled={saving}
          />
        </div>
        <div className="field">
          <label className="label" htmlFor={`branch-landmark-${branch.id}`}>
            Landmark
          </label>
          <input
            id={`branch-landmark-${branch.id}`}
            className="input"
            type="text"
            maxLength={300}
            value={form.landmark}
            onChange={(event) => updateField('landmark', event.target.value)}
            disabled={saving}
          />
        </div>
      </div>
      <div className="field">
        <label className="label" htmlFor={`branch-hours-${branch.id}`}>
          Hours
        </label>
        <textarea
          id={`branch-hours-${branch.id}`}
          className="textarea"
          maxLength={500}
          value={form.hours}
          onChange={(event) => updateField('hours', event.target.value)}
          disabled={saving}
        />
        <span className="field-hint">
          Stored as text and enters the agent knowledge at publish. For structured
          weekly hours, use the Staff &amp; hours page.
        </span>
      </div>
      <div className="grid-2">
        <div className="field">
          <label className="label" htmlFor={`branch-sort-${branch.id}`}>
            Sort order
          </label>
          <input
            id={`branch-sort-${branch.id}`}
            className="input"
            type="number"
            min={-1000}
            max={1000}
            step={1}
            value={form.sort}
            onChange={(event) => updateField('sort', event.target.value)}
            disabled={saving}
          />
          <span className="field-hint">
            Whole number from -1000 to 1000; lower numbers appear first.
          </span>
        </div>
        <div className="field">
          <span className="label">Flags</span>
          <label className="checkbox-row" htmlFor={`branch-active-${branch.id}`}>
            <input
              id={`branch-active-${branch.id}`}
              type="checkbox"
              checked={form.active}
              onChange={(event) => updateField('active', event.target.checked)}
              disabled={saving}
            />
            Active
          </label>
          <label className="checkbox-row" htmlFor={`branch-confirm-${branch.id}`}>
            <input
              id={`branch-confirm-${branch.id}`}
              type="checkbox"
              checked={form.needs_confirmation}
              onChange={(event) =>
                updateField('needs_confirmation', event.target.checked)
              }
              disabled={saving}
            />
            Needs confirmation
          </label>
        </div>
      </div>
      {formError ? (
        <p className="notice notice-error" role="alert">
          {formError}
        </p>
      ) : null}
      <div className="row form-actions">
        <button type="submit" className="btn btn-primary" disabled={saving}>
          {saving ? 'Saving…' : 'Save branch'}
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => {
            if (typeof onCancel === 'function') onCancel();
          }}
          disabled={saving}
        >
          Cancel
        </button>
      </div>
    </form>
  );
}

function BranchCard({ client, branch, canEdit, onChanged, onNotice }) {
  const [editing, setEditing] = useState(false);
  const editButtonRef = useRef(null);
  const editDrawerRef = useRef(null);
  const sells = Array.isArray(branch.sells)
    ? branch.sells.filter(
        (item) => typeof item === 'string' && item.trim() !== '',
      )
    : [];
  const hoursText = branchHoursText(branch.hours);

  useEffect(() => {
    if (!editing) return undefined;
    const timer = setTimeout(() => {
      const first = editDrawerRef.current?.querySelector(
        'input, select, textarea, button:not([disabled])',
      );
      if (first && typeof first.focus === 'function') first.focus();
    }, 20);
    return () => clearTimeout(timer);
  }, [editing]);

  const closeEditor = () => {
    setEditing(false);
    const opener = editButtonRef.current;
    if (opener && typeof opener.focus === 'function') opener.focus();
  };

  const trapEditorFocus = (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      closeEditor();
      return;
    }
    if (event.key !== 'Tab') return;
    const root = event.currentTarget;
    const nodes = Array.from(
      root.querySelectorAll(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ),
    );
    if (nodes.length === 0) return;
    const first = nodes[0];
    const last = nodes[nodes.length - 1];
    if (event.shiftKey && event.target === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && event.target === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const handleSaved = async () => {
    if (typeof onChanged === 'function') await onChanged();
    closeEditor();
  };

  return (
    <article className="card branch-card">
      <div className="branch-card__head">
        <div className="branch-card__title-wrap">
          <span className="icon-box indigo" aria-hidden="true">
            <BranchGlyph branch={branch} />
          </span>
          <div>
            <h2 className="branch-card__name">{branch.name || 'Unnamed branch'}</h2>
            <div className="row wrap mt-1">
              {branch.is_head_office === true ? (
                <span className="pill pill-open">Head office</span>
              ) : null}
              {branch.active === false ? (
                <span className="pill pill-closed">Inactive</span>
              ) : (
                <span className="pill pill-resolved">Active</span>
              )}
              {branch.needs_confirmation === false ? (
                <span className="pill pill-resolved">Confirmed</span>
              ) : (
                <span className="pill pill-warm">Needs confirmation</span>
              )}
            </div>
          </div>
        </div>
        {canEdit && !editing ? (
          <button
            ref={editButtonRef}
            type="button"
            className="btn btn-secondary btn-sm"
            aria-expanded={editing}
            onClick={() => setEditing(true)}
          >
            Edit branch
          </button>
        ) : null}
      </div>
      <dl className="branch-card__dl">
        <dt>Sells</dt>
        <dd>{sells.length > 0 ? sells.join(', ') : '—'}</dd>
        <dt>Phone</dt>
        <dd className="mono">{branch.phone_e164 || '—'}</dd>
        <dt>Address</dt>
        <dd>{branch.address || '—'}</dd>
        <dt>Landmark</dt>
        <dd>{branch.landmark || '—'}</dd>
        <dt>Hours</dt>
        <dd>{hoursText || 'Opening hours not configured'}</dd>
        <dt>Head office</dt>
        <dd>{branch.is_head_office === true ? 'Yes' : 'No'}</dd>
        <dt>Sort</dt>
        <dd className="numeric">{branch.sort ?? '—'}</dd>
      </dl>
      <div className="branch-card__foot">
        <span className="muted small">
          Branch code <span className="mono">{branch.code}</span>
        </span>
        <span className="muted small">
          Sort {branch.sort ?? '—'} · Updated {formatIst(branch.updated_at)}
        </span>
      </div>
      {canEdit && editing ? (
        <div
          className="drawer-backdrop"
          role="presentation"
          onClick={closeEditor}
        >
          <aside
            ref={editDrawerRef}
            className="drawer drawer--wide"
            role="dialog"
            aria-modal="true"
            aria-label={`Edit ${branch.name || branch.code}`}
            onClick={(event) => event.stopPropagation()}
            onKeyDown={trapEditorFocus}
          >
            <div className="drawer__head">
              <div>
                <h3 className="drawer__title">
                  Edit {branch.name || branch.code}
                </h3>
                <div className="drawer__sub">
                  Branch details stay unconfirmed until reviewed and saved.
                </div>
              </div>
              <button
                type="button"
                className="icon-btn"
                aria-label="Close branch editor"
                onClick={closeEditor}
              >
                ×
              </button>
            </div>
            <div className="drawer__body">
              <BranchEditForm
                client={client}
                branch={branch}
                onDone={handleSaved}
                onCancel={closeEditor}
                onNotice={onNotice}
              />
            </div>
          </aside>
        </div>
      ) : null}
    </article>
  );
}

export default function BranchesPage() {
  const { client, profile, status } = useDashboardSession();
  const [branches, setBranches] = useState([]);
  const [settings, setSettings] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const requestSeqRef = useRef(0);
  const loadedRef = useRef(false);
  const canEdit = canManage(profile?.role, 'manageBranches');
  const canPublish = canManage(profile?.role, 'publishKnowledge');

  const load = useCallback(async () => {
    if (!client || status !== 'active') return;
    const seq = requestSeqRef.current + 1;
    requestSeqRef.current = seq;
    if (!loadedRef.current) {
      setLoading(true);
    }
    setError('');
    try {
      const [branchesRes, settingsRes] = await Promise.all([
        client
          .from('branches')
          .select(
            'id, code, name, sells, phone_e164, address, landmark, hours, is_head_office, needs_confirmation, active, sort, updated_at',
          )
          .order('sort', { ascending: true })
          .order('id', { ascending: true }),
        client
          .from('settings')
          .select('catalog_version, published_catalog_version')
          .eq('id', 1)
          .maybeSingle(),
      ]);
      if (seq !== requestSeqRef.current) return;
      if (branchesRes?.error || settingsRes?.error) {
        throw new Error('load_failed');
      }
      setBranches(Array.isArray(branchesRes?.data) ? branchesRes.data : []);
      setSettings(settingsRes?.data ?? null);
      loadedRef.current = true;
      setLoading(false);
    } catch {
      if (seq !== requestSeqRef.current) return;
      if (!loadedRef.current) {
        setBranches([]);
        setSettings(null);
        setLoading(false);
        setError('Could not load branches. Try again.');
      }
    }
  }, [client, status]);

  useEffect(() => {
    if (status === 'active' && client) {
      load();
    }
  }, [status, client, load]);

  useEffect(() => {
    return () => {
      requestSeqRef.current += 1;
    };
  }, []);

  if (status !== 'active') {
    return (
      <main className="page">
        <p role="status" aria-live="polite">
          Checking session…
        </p>
      </main>
    );
  }

  const banner = outOfDateBanner(
    settings?.catalog_version,
    settings?.published_catalog_version,
  );

  return (
    <main className="page">
      <header className="page-head">
        <div className="page-head-row">
          <div>
            <p className="eyebrow">Organisation</p>
            <h1>Branches</h1>
          </div>
          <div className="row">
            {profile ? (
              <span className="role-badge">
                {profile.role === 'viewer' ? 'Viewer · read-only' : profile.role}
              </span>
            ) : null}
            <span className="pill pill-cold">{branches.length} branches</span>
          </div>
        </div>
        <p className="page-subtitle">
          Manage business locations, contact information and opening hours.
        </p>
        <p className="muted small">Times shown in IST.</p>
      </header>

      {!canEdit ? (
        <p className="notice notice-info">
          Read-only access — branches can be edited by admin or manager accounts.
        </p>
      ) : null}

      {!loading && !error && banner.outOfDate ? (
        <section
          className="notice notice-warn stack"
          aria-label="Agent knowledge out of date"
        >
          <div>
            <span className="notice-title">{banner.message}</span>
            <span className="notice-copy">
              Catalog version {settings?.catalog_version ?? '—'} · Published
              version {settings?.published_catalog_version ?? 'not published'}.
            </span>
          </div>
          {canPublish ? (
            <div>
              <span className="muted small">
                Ask your service provider to update the AI receptionist.
              </span>
            </div>
          ) : null}
        </section>
      ) : null}

      {notice ? (
        <p className="notice notice-ok" role="status" aria-live="polite">
          {notice}
        </p>
      ) : null}

      {loading ? (
        <p role="status" aria-live="polite">
          Loading branches…
        </p>
      ) : error ? (
        <div className="notice notice-error" role="alert">
          <p>{error}</p>
          <button type="button" className="btn" onClick={() => load()}>
            Retry
          </button>
        </div>
      ) : branches.length === 0 ? (
        <div className="empty-state">
          <span className="empty-state-title">No branches yet</span>
          <span>
            Branches shown by your account’s RLS access will appear here.
          </span>
        </div>
      ) : (
        <div className="branch-grid grid-2">
          {branches.map((branch) => (
            <BranchCard
              key={branch.id}
              client={client}
              branch={branch}
              canEdit={canEdit}
              onChanged={load}
              onNotice={setNotice}
            />
          ))}
        </div>
      )}
    </main>
  );
}
