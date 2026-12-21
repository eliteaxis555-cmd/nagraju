'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useDashboardSession } from '../../lib/session-context.jsx';
import { canManage } from '../../lib/admin-capabilities.mjs';
import {
  CATALOG_CATEGORIES,
  catalogChangeFields,
  outOfDateBanner,
  parseCatalogCsv,
  validateCatalogForm,
} from '../../lib/editors.mjs';
import { invokeDashboardFunction } from '../../lib/edge-client.mjs';
import { formatIst } from '../../lib/ist.mjs';
import { formatCurrencyINR } from '../../lib/calls.mjs';

const CATALOG_COLUMNS = 'id, category, brand, series, price, price_unit, price_approx, pack_sizes, recommended, on_request, notes, needs_confirmation, active, updated_at';

const CATALOG_CHANGE_COLUMNS = 'id, item_id, before, after, changed_by, created_at';

const CSV_HEADER = 'category,brand,series,price,price_unit,price_approx,pack_sizes,recommended,on_request,notes,needs_confirmation';

const CATEGORY_LABELS = Object.freeze({
  wires: 'Wires',
  switches: 'Switches',
  lighting: 'Lighting',
  sanitary_plumbing: 'Sanitary & plumbing',
  fans_appliances: 'Fans & appliances',
  jaguar: 'Jaguar',
  other: 'Other',
});

const CATALOG_SAVE_ERRORS = Object.freeze({
  forbidden: 'You do not have permission to edit the catalog.',
  unauthorized: 'Your session has expired. Sign in again.',
  item_not_found: 'This catalog item no longer exists. Reload and try again.',
  invalid_payload: 'Check the form and try again.',
  invalid_request: 'Check the form and try again.',
  missing_config: 'Dashboard configuration is unavailable. Contact an administrator.',
  network_error: 'Could not reach the server. Try again.',
});

const CATALOG_IMPORT_ERRORS = Object.freeze({
  forbidden: 'You do not have permission to import catalog rows.',
  unauthorized: 'Your session has expired. Sign in again.',
  invalid_import: 'Check the CSV and try again.',
  invalid_payload: 'Check the CSV and try again.',
  invalid_request: 'Check the CSV and try again.',
  payload_too_large: 'The CSV is too large to import. Split it into smaller batches (maximum 500 rows) and try again.',
  missing_config: 'Dashboard configuration is unavailable. Contact an administrator.',
  network_error: 'Could not reach the server. Try again.',
});

function resultErrorCode(result) {
  if (result && result.data && typeof result.data.error === 'string') {
    return result.data.error;
  }
  return '';
}

function catalogSaveErrorMessage(code) {
  if (typeof code === 'string' && Object.prototype.hasOwnProperty.call(CATALOG_SAVE_ERRORS, code)) {
    return CATALOG_SAVE_ERRORS[code];
  }
  return 'Could not save the catalog item. Try again.';
}

function catalogImportErrorMessage(code) {
  if (typeof code === 'string' && Object.prototype.hasOwnProperty.call(CATALOG_IMPORT_ERRORS, code)) {
    return CATALOG_IMPORT_ERRORS[code];
  }
  return 'Could not import catalog rows. Try again.';
}

function categoryLabel(value) {
  if (typeof value !== 'string' || value.trim() === '') return '—';
  if (Object.prototype.hasOwnProperty.call(CATEGORY_LABELS, value)) {
    return CATEGORY_LABELS[value];
  }
  return value;
}

function emptyCatalogForm() {
  return {
    category: '',
    brand: '',
    series: '',
    price: '',
    price_unit: '',
    price_approx: false,
    pack_sizes: '',
    recommended: false,
    on_request: false,
    notes: '',
    needs_confirmation: true,
    active: true,
  };
}

function formFromCatalogItem(item) {
  if (!item || typeof item !== 'object') return emptyCatalogForm();
  return {
    category: typeof item.category === 'string' ? item.category : '',
    brand: typeof item.brand === 'string' ? item.brand : '',
    series: typeof item.series === 'string' ? item.series : '',
    price: item.price === null || item.price === undefined ? '' : String(item.price),
    price_unit: typeof item.price_unit === 'string' ? item.price_unit : '',
    price_approx: Boolean(item.price_approx),
    pack_sizes: Array.isArray(item.pack_sizes) ? item.pack_sizes.join(', ') : '',
    recommended: Boolean(item.recommended),
    on_request: Boolean(item.on_request),
    notes: typeof item.notes === 'string' ? item.notes : '',
    needs_confirmation: item.needs_confirmation !== false,
    active: item.active !== false,
  };
}

function changeItemLabel(change) {
  const source = (change && (change.after || change.before)) || {};
  const parts = [];
  if (typeof source.brand === 'string' && source.brand.trim() !== '') parts.push(source.brand.trim());
  if (typeof source.series === 'string' && source.series.trim() !== '') parts.push(source.series.trim());
  return parts.length > 0 ? parts.join(' · ') : '—';
}

function versionLabel(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'string' && value.trim() !== '') return value.trim();
  return '—';
}

function importCount(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

export default function CatalogPage() {
  const { client, profile, status } = useDashboardSession();
  const [catalogItems, setCatalogItems] = useState([]);
  const [settings, setSettings] = useState(null);
  const [changes, setChanges] = useState([]);
  const [profiles, setProfiles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [actionError, setActionError] = useState('');
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(() => emptyCatalogForm());
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [csvText, setCsvText] = useState('');
  const [csvPreview, setCsvPreview] = useState(null);
  const [csvError, setCsvError] = useState('');
  const [importResult, setImportResult] = useState(null);
  const [importing, setImporting] = useState(false);
  const [catalogTab, setCatalogTab] = useState('all');
  const [catalogSearch, setCatalogSearch] = useState('');
  const [brandFilter, setBrandFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [editDrawerOpen, setEditDrawerOpen] = useState(false);
  const requestSeqRef = useRef(0);
  const loadedRef = useRef(false);
  const editOpenerRef = useRef(null);
  const editDrawerRef = useRef(null);

  const load = useCallback(async () => {
    if (!client || status !== 'active') return;
    const seq = requestSeqRef.current + 1;
    requestSeqRef.current = seq;
    const initial = !loadedRef.current;
    if (initial) {
      setLoading(true);
    }
    setError('');
    try {
      const itemsQuery = client
        .from('catalog_items')
        .select(CATALOG_COLUMNS)
        .order('category', { ascending: true })
        .order('brand', { ascending: true })
        .order('series', { ascending: true })
        .order('id', { ascending: true });
      const settingsQuery = client
        .from('settings')
        .select('catalog_version, published_catalog_version')
        .eq('id', 1)
        .maybeSingle();
      const changesQuery = canManage(profile?.role, 'manageCatalog')
        ? client
            .from('catalog_changes')
            .select(CATALOG_CHANGE_COLUMNS)
            .order('created_at', { ascending: false })
            .limit(50)
        : Promise.resolve({ data: [], error: null });
      const profilesQuery = canManage(profile?.role, 'manageCatalog')
        ? client
            .from('profiles')
            .select('id, full_name')
            .order('full_name', { ascending: true })
        : Promise.resolve({ data: [], error: null });

      const [itemsRes, settingsRes, changesRes, profilesRes] = await Promise.all([
        itemsQuery,
        settingsQuery,
        changesQuery,
        profilesQuery,
      ]);
      if (seq !== requestSeqRef.current) return;
      if (itemsRes?.error || settingsRes?.error || changesRes?.error || profilesRes?.error) {
        throw new Error('load_failed');
      }
      setCatalogItems(Array.isArray(itemsRes?.data) ? itemsRes.data : []);
      setSettings(settingsRes?.data && typeof settingsRes.data === 'object' ? settingsRes.data : null);
      setChanges(Array.isArray(changesRes?.data) ? changesRes.data : []);
      setProfiles(Array.isArray(profilesRes?.data) ? profilesRes.data : []);
      loadedRef.current = true;
      setLoading(false);
    } catch {
      if (seq !== requestSeqRef.current) return;
      if (!loadedRef.current) {
        setCatalogItems([]);
        setSettings(null);
        setChanges([]);
        setProfiles([]);
        setLoading(false);
        setError('Could not load catalog. Try again.');
      }
    }
  }, [client, profile?.id, profile?.role, status]);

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

  useEffect(() => {
    if (!editDrawerOpen) return undefined;
    const timer = setTimeout(() => {
      const first = editDrawerRef.current?.querySelector(
        'select, input, textarea, button:not([disabled])',
      );
      if (first && typeof first.focus === 'function') first.focus();
    }, 20);
    return () => clearTimeout(timer);
  }, [editDrawerOpen]);

  const closeEditDrawer = () => {
    setEditDrawerOpen(false);
    const opener = editOpenerRef.current;
    if (opener && typeof opener.focus === 'function') opener.focus();
  };

  const trapEditDrawerFocus = (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      handleCancelEdit();
      return;
    }
    if (event.key !== 'Tab') return;
    const root = event.currentTarget;
    const nodes = Array.from(
      root.querySelectorAll(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ),
    ).filter((node) => !node.hasAttribute('hidden'));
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

  if (status !== 'active') {
    return (
      <main className="page">
        <p role="status" aria-live="polite">
          Checking session…
        </p>
      </main>
    );
  }

  const canEditCatalog = canManage(profile?.role, 'manageCatalog');
  const banner = outOfDateBanner(
    settings ? settings.catalog_version : null,
    settings ? settings.published_catalog_version : null,
  );
  const confirmedCatalogCount = catalogItems.filter(
    (item) => item.needs_confirmation === false && item.active !== false,
  ).length;
  const unconfirmedCatalogCount = catalogItems.filter(
    (item) => item.needs_confirmation !== false,
  ).length;
  const draftCatalogChanges = banner.outOfDate
    ? Math.max(
        0,
        Number(settings?.catalog_version || 0) - Number(settings?.published_catalog_version || 0),
      )
    : 0;
  const profileNameMap = {};
  for (const profileRow of profiles) {
    if (profileRow && typeof profileRow.id === 'string') {
      profileNameMap[profileRow.id] =
        typeof profileRow.full_name === 'string' ? profileRow.full_name : '—';
    }
  }

  const brandOptions = Array.from(
    new Set(catalogItems.map((item) => (typeof item.brand === 'string' ? item.brand.trim() : '')).filter(Boolean)),
  ) .sort((a, b) => a.localeCompare(b));
  const visibleCatalogItems = catalogItems.filter((item) => {
    if (catalogTab === 'switches' && item.category !== 'switches') return false;
    if (catalogTab === 'wires' && item.category !== 'wires') return false;
    if (catalogTab === 'needs_confirmation' && item.needs_confirmation !== true) return false;
    if (brandFilter !== 'all' && item.brand !== brandFilter) return false;
    if (statusFilter === 'confirmed' && item.needs_confirmation !== false) return false;
    if (statusFilter === 'needs_confirmation' && item.needs_confirmation !== true) return false;
    if (statusFilter === 'active' && item.active === false) return false;
    if (statusFilter === 'inactive' && item.active !== false) return false;
    const term = catalogSearch.trim().toLowerCase();
    if (!term) return true;
    return [item.brand, item.series, item.category, item.notes, item.price_unit]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
      .includes(term);
  });
  const openAddItem = (event) => {
    if (event && typeof event.currentTarget === 'object') editOpenerRef.current = event.currentTarget;
    setEditingId(null);
    setForm(emptyCatalogForm());
    setFormError('');
    setNotice('');
    setActionError('');
    setEditDrawerOpen(true);
  };

  const handleFormFieldChange = (event) => {
    const { name, type, value, checked } = event.target;
    setForm((current) => ({ ...current, [name]: type === 'checkbox' ? checked : value }));
  };

  const resetForm = () => {
    setEditingId(null);
    setForm(emptyCatalogForm());
    setFormError('');
  };

  const handleStartEdit = (item, event) => {
    if (event && typeof event.currentTarget === 'object') editOpenerRef.current = event.currentTarget;
    setEditingId(item.id);
    setForm(formFromCatalogItem(item));
    setFormError('');
    setNotice('');
    setActionError('');
    setEditDrawerOpen(true);
  };

  const handleCancelEdit = () => {
    resetForm();
    setActionError('');
    setEditDrawerOpen(false);
    const opener = editOpenerRef.current;
    if (opener && typeof opener.focus === 'function') opener.focus();
  };

  const handleSaveItem = async (event) => {
    event.preventDefault();
    if (saving) return;
    setFormError('');
    setNotice('');
    setActionError('');
    const isCreate = editingId === null;
    const check = validateCatalogForm(form, { isCreate });
    if (!check.ok) {
      setFormError(check.error);
      return;
    }
    setSaving(true);
    try {
      const result = await invokeDashboardFunction(client, 'catalog-update', {
        item_id: editingId,
        item: check.value,
      });
      if (result && result.ok) {
        setEditingId(null);
        setForm(emptyCatalogForm());
        setFormError('');
        setEditDrawerOpen(false);
        setNotice('Catalog item saved.');
        await load();
      } else {
        setActionError(catalogSaveErrorMessage(resultErrorCode(result)));
      }
    } catch {
      setActionError('Could not save the catalog item. Try again.');
    } finally {
      setSaving(false);
    }
  };

  const handleValidateCsv = () => {
    setCsvError('');
    setImportResult(null);
    setCsvPreview(parseCatalogCsv(csvText));
  };

  const handleImportCsv = async () => {
    if (importing) return;
    setCsvError('');
    setImportResult(null);
    const parsed = parseCatalogCsv(csvText);
    setCsvPreview(parsed);
    if (!parsed.ok) return;
    setImporting(true);
    try {
      const result = await invokeDashboardFunction(client, 'catalog-import', { rows: parsed.rows });
      if (result && result.ok) {
        setImportResult({
          inserted: importCount(result.data && result.data.inserted),
          updated: importCount(result.data && result.data.updated),
          unchanged: importCount(result.data && result.data.unchanged),
        });
        setNotice('');
        await load();
      } else {
        setCsvError(catalogImportErrorMessage(resultErrorCode(result)));
      }
    } catch {
      setCsvError('Could not import catalog rows. Try again.');
    } finally {
      setImporting(false);
    }
  };

  return (
    <main className="page">
      <header className="page-head">
        <div className="page-head-row">
          <div>
            <h1>Catalog</h1>
            <p className="page-subtitle">
              Maintain brands, series, prices, units and confirmation flags that feed the agent knowledge block.
            </p>
          </div>
          <div className="page-actions">
            <span className="role-badge">
              {profile?.role === 'viewer' ? 'Viewer · read-only' : profile?.role || 'Staff'}
            </span>
            <span className="pill pill-cold">{catalogItems.length} items</span>
            {canEditCatalog ? (
              <button type="button" className="btn btn-primary" onClick={openAddItem}>
                + Add item
              </button>
            ) : null}
          </div>
        </div>
        <p className="muted small">
          Times shown in IST. Catalog version {versionLabel(settings ? settings.catalog_version : null)} ·
          Published catalog version {versionLabel(settings ? settings.published_catalog_version : null)}
        </p>
      </header>

      {!loading && !error && banner.outOfDate ? (
        <section className="notice notice-warn stack" aria-label="Agent knowledge status">
          <p className="notice-title">{banner.message || 'Agent knowledge is out of date'}</p>
          <p className="notice-copy">
            Current catalog version: {versionLabel(settings ? settings.catalog_version : null)} · Published catalog
            version: {versionLabel(settings ? settings.published_catalog_version : null)}
          </p>
          {canEditCatalog ? (
            <div className="row">
              <Link className="btn btn-primary btn-sm" href="/publish">
                Publish to agent
              </Link>
            </div>
          ) : null}
        </section>
      ) : null}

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

      {loading ? (
        <p role="status" aria-live="polite">
          Loading catalog…
        </p>
      ) : error ? (
        <div className="notice notice-error" role="alert">
          <p>{error}</p>
          <button type="button" className="btn" onClick={() => load()}>
            Retry
          </button>
        </div>
      ) : (
        <div className="stack">
          <div className="summary-strip catalog-summary-strip" aria-label="Catalog summary">
            <div className="summary-cell">
              <div className="summary-cell__label">Total items</div>
              <div className="summary-cell__value">{catalogItems.length}</div>
            </div>
            <div className="summary-cell">
              <div className="summary-cell__label">Confirmed</div>
              <div className="summary-cell__value">{confirmedCatalogCount}</div>
            </div>
            <div className="summary-cell">
              <div className="summary-cell__label">Need confirmation</div>
              <div className="summary-cell__value">{unconfirmedCatalogCount}</div>
            </div>
            <div className="summary-cell">
              <div className="summary-cell__label">Draft changes</div>
              <div className="summary-cell__value">{draftCatalogChanges}</div>
            </div>
          </div>

          <div className="tabs-row" role="tablist" aria-label="Catalog views">
            {[
              ['all', 'All products'],
              ['switches', 'Switches'],
              ['wires', 'Wires'],
              ['needs_confirmation', 'Needs confirmation'],
              ['history', 'History'],
            ].map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={catalogTab === key}
                className={catalogTab === key ? 'tab-btn is-active' : 'tab-btn'}
                onClick={() => setCatalogTab(key)}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="toolbar">
            <div className="search-input">
              <input
                className="input"
                type="text"
                placeholder="Search brand or series..."
                aria-label="Search brand or series"
                value={catalogSearch}
                onChange={(event) => setCatalogSearch(event.target.value)}
              />
            </div>
            <div className="field">
              <label className="label" htmlFor="catalog-filter-brand">
                Brand
              </label>
              <select
                id="catalog-filter-brand"
                className="select"
                value={brandFilter}
                onChange={(event) => setBrandFilter(event.target.value)}
              >
                <option value="all">All brands</option>
                {brandOptions.map((brand) => (
                  <option key={brand} value={brand}>
                    {brand}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label className="label" htmlFor="catalog-filter-status">
                Status
              </label>
              <select
                id="catalog-filter-status"
                className="select"
                value={statusFilter}
                onChange={(event) => setStatusFilter(event.target.value)}
              >
                <option value="all">All statuses</option>
                <option value="confirmed">Confirmed</option>
                <option value="needs_confirmation">Needs confirmation</option>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </div>
          </div>

          {!canEditCatalog ? (
            <p className="notice notice-info">
              Read-only access. Catalog editing, bulk import and change history are limited to admin and manager
              accounts.
            </p>
          ) : null}

          <section className="card stack" aria-labelledby="catalog-list-heading" hidden={catalogTab === 'history'}>
            <div className="card-head">
              <h2 id="catalog-list-heading" className="section-title">
                Catalog items <span className="count-badge">{catalogItems.length}</span>
              </h2>
              <p className="muted small">
                Only confirmed rows with a price and unit feed the agent knowledge block.
              </p>
            </div>
            {catalogItems.length === 0 ? (
              <div className="empty-state">
                <p className="empty-state-title">No catalog items yet.</p>
                <p className="muted">
                  {canEditCatalog
                    ? 'Add the first item or bulk import a CSV to build the agent product list.'
                    : 'Catalog items added by an admin or manager will appear here.'}
                </p>
              </div>
            ) : visibleCatalogItems.length === 0 ? (
              <div className="empty-state">
                <p className="empty-state-title">No catalog items match these filters.</p>
                <button
                  type="button"
                  className="btn btn-sm mt-2"
                  onClick={() => {
                    setCatalogSearch('');
                    setBrandFilter('all');
                    setStatusFilter('all');
                    setCatalogTab('all');
                  }}
                >
                  Clear filters
                </button>
              </div>
            ) : (
              <div className="table-wrap" tabIndex={0} aria-label="Scrollable catalog table">
                <table className="table">
                  <thead>
                    <tr>
                      <th scope="col">Category</th>
                      <th scope="col">Brand</th>
                      <th scope="col">Series</th>
                      <th scope="col">Price (INR)</th>
                      <th scope="col">Price unit</th>
                      <th scope="col">Approximate</th>
                      <th scope="col">Coil lengths</th>
                      <th scope="col">Flags</th>
                      <th scope="col">Notes</th>
                      <th scope="col">Confirmation</th>
                      <th scope="col">Status</th>
                      <th scope="col">Updated (IST)</th>
                      {canEditCatalog ? <th scope="col">Actions</th> : null}
                    </tr>
                  </thead>
                  <tbody>
                    {visibleCatalogItems.map((item) => (
                      <tr key={item.id}>
                        <td>{categoryLabel(item.category)}</td>
                        <td>{item.brand || '—'}</td>
                        <td>{item.series || '—'}</td>
                        <td className="numeric">{formatCurrencyINR(item.price)}</td>
                        <td>{item.price_unit || '—'}</td>
                        <td>
                          {item.price_approx ? (
                            <span className="pill pill-warm">Approximate</span>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td>
                          {Array.isArray(item.pack_sizes) && item.pack_sizes.length > 0
                            ? item.pack_sizes.join(', ')
                            : '—'}
                        </td>
                        <td>
                          <div className="row">
                            {item.recommended ? (
                              <span className="pill pill-resolved">Recommended</span>
                            ) : null}
                            {item.on_request ? (
                              <span className="pill pill-closed">On request</span>
                            ) : null}
                            {!item.recommended && !item.on_request ? '—' : null}
                          </div>
                        </td>
                        <td>{item.notes || '—'}</td>
                        <td>
                          {item.needs_confirmation ? (
                            <span className="pill pill-warm">Needs confirmation</span>
                          ) : (
                            <span className="pill pill-resolved">Confirmed</span>
                          )}
                        </td>
                        <td>
                          {item.active ? (
                            <span className="pill pill-open">Active</span>
                          ) : (
                            <span className="pill pill-closed">Inactive</span>
                          )}
                        </td>
                        <td className="numeric">{formatIst(item.updated_at)}</td>
                        {canEditCatalog ? (
                          <td>
                            <button
                              type="button"
                              className="btn btn-sm"
                              aria-label={`Edit ${item.brand || 'catalog item'}`}
                              onClick={(event) => handleStartEdit(item, event)}
                            >
                              Edit
                            </button>
                          </td>
                        ) : null}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {canEditCatalog && editDrawerOpen ? (
            <div
              className="drawer-backdrop"
              role="presentation"
              onClick={handleCancelEdit}
            />
          ) : null}

          {canEditCatalog ? (
            <section
              id="catalog-edit-form"
              hidden={!editDrawerOpen}
              ref={editDrawerRef}
              onKeyDown={trapEditDrawerFocus}
              className="card stack catalog-edit-drawer"
              aria-labelledby="catalog-form-heading"
            >
              <div className="card-head">
                <h2 id="catalog-form-heading" className="section-title">
                  {editingId ? 'Edit catalog item' : 'Add catalog item'}
                </h2>
                {editingId ? (
                  <button type="button" className="btn btn-ghost btn-sm" onClick={handleCancelEdit}>
                    Cancel edit
                  </button>
                ) : null}
              </div>
              <form className="stack" onSubmit={handleSaveItem}>
                <div className="form-grid">
                  <div className="field">
                    <label className="label" htmlFor="catalog-category">
                      Category
                    </label>
                    <select
                      id="catalog-category"
                      name="category"
                      className="select"
                      value={form.category}
                      onChange={handleFormFieldChange}
                      disabled={saving}
                    >
                      <option value="">Choose category</option>
                      {CATALOG_CATEGORIES.map((category) => (
                        <option key={category} value={category}>
                          {categoryLabel(category)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label className="label" htmlFor="catalog-brand">
                      Brand
                    </label>
                    <input
                      id="catalog-brand"
                      name="brand"
                      type="text"
                      className="input"
                      value={form.brand}
                      maxLength={200}
                      onChange={handleFormFieldChange}
                      disabled={saving}
                    />
                  </div>
                  <div className="field">
                    <label className="label" htmlFor="catalog-series">
                      Series
                    </label>
                    <input
                      id="catalog-series"
                      name="series"
                      type="text"
                      className="input"
                      value={form.series}
                      maxLength={200}
                      onChange={handleFormFieldChange}
                      disabled={saving}
                    />
                  </div>
                  <div className="field">
                    <label className="label" htmlFor="catalog-price">
                      Price (INR)
                    </label>
                    <input
                      id="catalog-price"
                      name="price"
                      type="number"
                      className="input"
                      min="0"
                      max="9999999"
                      step="0.01"
                      value={form.price}
                      onChange={handleFormFieldChange}
                      disabled={saving}
                    />
                  </div>
                  <div className="field">
                    <label className="label" htmlFor="catalog-price-unit">
                      Price unit
                    </label>
                    <input
                      id="catalog-price-unit"
                      name="price_unit"
                      type="text"
                      className="input"
                      value={form.price_unit}
                      maxLength={40}
                      aria-describedby="catalog-price-unit-hint"
                      onChange={handleFormFieldChange}
                      disabled={saving}
                    />
                    <p id="catalog-price-unit-hint" className="field-hint">
                      For example per metre, per piece or per coil. Leave blank when no unit is agreed.
                    </p>
                  </div>
                  <div className="field">
                    <label className="label" htmlFor="catalog-pack-sizes">
                      Pack sizes (coil lengths)
                    </label>
                    <input
                      id="catalog-pack-sizes"
                      name="pack_sizes"
                      type="text"
                      className="input"
                      value={form.pack_sizes}
                      aria-describedby="catalog-pack-sizes-hint"
                      onChange={handleFormFieldChange}
                      disabled={saving}
                    />
                    <p id="catalog-pack-sizes-hint" className="field-hint">
                      Comma-separated, for example 90 m, 180 m.
                    </p>
                  </div>
                </div>
                <div className="field">
                  <label className="label" htmlFor="catalog-notes">
                    Notes
                  </label>
                  <textarea
                    id="catalog-notes"
                    name="notes"
                    className="textarea"
                    value={form.notes}
                    maxLength={1000}
                    onChange={handleFormFieldChange}
                    disabled={saving}
                  />
                </div>
                <div className="row wrap">
                  <label className="checkbox-row" htmlFor="catalog-price-approx">
                    <input
                      id="catalog-price-approx"
                      name="price_approx"
                      type="checkbox"
                      checked={form.price_approx}
                      onChange={handleFormFieldChange}
                      disabled={saving}
                    />
                    <span>Price is approximate</span>
                  </label>
                  <label className="checkbox-row" htmlFor="catalog-recommended">
                    <input
                      id="catalog-recommended"
                      name="recommended"
                      type="checkbox"
                      checked={form.recommended}
                      onChange={handleFormFieldChange}
                      disabled={saving}
                    />
                    <span>Recommended</span>
                  </label>
                  <label className="checkbox-row" htmlFor="catalog-on-request">
                    <input
                      id="catalog-on-request"
                      name="on_request"
                      type="checkbox"
                      checked={form.on_request}
                      onChange={handleFormFieldChange}
                      disabled={saving}
                    />
                    <span>On request</span>
                  </label>
                  <label className="checkbox-row" htmlFor="catalog-needs-confirmation">
                    <input
                      id="catalog-needs-confirmation"
                      name="needs_confirmation"
                      type="checkbox"
                      checked={form.needs_confirmation}
                      onChange={handleFormFieldChange}
                      disabled={saving}
                    />
                    <span>Needs confirmation</span>
                  </label>
                  <label className="checkbox-row" htmlFor="catalog-active">
                    <input
                      id="catalog-active"
                      name="active"
                      type="checkbox"
                      checked={form.active}
                      onChange={handleFormFieldChange}
                      disabled={saving}
                    />
                    <span>Active</span>
                  </label>
                </div>
                {formError ? (
                  <p className="notice notice-error" role="alert">
                    {formError}
                  </p>
                ) : null}
                <div className="form-actions">
                  <button type="button" className="btn" onClick={handleCancelEdit} disabled={saving}>
                    Cancel
                  </button>
                  <button type="submit" className="btn btn-primary" disabled={saving}>
                    {saving ? 'Saving…' : editingId ? 'Save changes' : 'Add item'}
                  </button>
                </div>
              </form>
            </section>
          ) : null}

          {canEditCatalog ? (
            <section className="card stack" aria-labelledby="catalog-import-heading">
              <div className="card-head">
                <h2 id="catalog-import-heading" className="section-title">
                  Bulk import
                </h2>
              </div>
              <p className="field-hint">
                Paste CSV rows using this header: <code>{CSV_HEADER}</code>
              </p>
              <p className="field-hint">
                Quoted fields are supported. Imported rows default to needs_confirmation true unless the CSV
                explicitly sets needs_confirmation to false.
              </p>
              <p className="field-hint">
                pack_sizes is semicolon-separated in CSV (for example 90 m;180 m); the edit form uses commas.
              </p>
              <div className="field">
                <label className="label" htmlFor="catalog-csv">
                  Catalog CSV
                </label>
                <textarea
                  id="catalog-csv"
                  className="textarea"
                  value={csvText}
                  rows={8}
                  onChange={(event) => setCsvText(event.target.value)}
                  disabled={importing}
                />
              </div>
              <div className="form-actions">
                <button
                  type="button"
                  className="btn"
                  onClick={handleValidateCsv}
                  disabled={importing}
                >
                  Validate preview
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={handleImportCsv}
                  disabled={importing}
                >
                  {importing ? 'Importing…' : 'Import'}
                </button>
              </div>
              {importResult ? (
                <p className="notice notice-ok" role="status">
                  Import complete: {importResult.inserted} inserted, {importResult.updated} updated,{' '}
                  {importResult.unchanged} unchanged.
                </p>
              ) : null}
              {csvError ? (
                <p className="notice notice-error" role="alert">
                  {csvError}
                </p>
              ) : null}
              {csvPreview ? (
                csvPreview.ok ? (
                  <div className="stack">
                    <p className="muted small" role="status">
                      {csvPreview.rows.length} rows ready to import.
                    </p>
                    <div className="table-wrap" tabIndex={0} aria-label="CSV preview table">
                      <table className="table">
                        <thead>
                          <tr>
                            <th scope="col">Category</th>
                            <th scope="col">Brand</th>
                            <th scope="col">Series</th>
                            <th scope="col">Price (INR)</th>
                            <th scope="col">Price unit</th>
                            <th scope="col">Confirmation</th>
                          </tr>
                        </thead>
                        <tbody>
                          {csvPreview.rows.map((row, index) => (
                            <tr key={`csv-preview-${index}`}>
                              <td>{categoryLabel(row.category)}</td>
                              <td>{row.brand}</td>
                              <td>{row.series || '—'}</td>
                              <td className="numeric">{formatCurrencyINR(row.price)}</td>
                              <td>{row.price_unit || '—'}</td>
                              <td>{row.needs_confirmation ? 'Needs confirmation' : 'Confirmed'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ) : (
                  <div className="notice notice-error" role="alert">
                    <div className="stack">
                      <p>CSV has errors. Fix these rows and validate again.</p>
                      <ul className="stack">
                        {csvPreview.errors.map((entry, index) => (
                          <li key={`csv-error-${index}`}>
                            Row {entry.row}: {entry.error}
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                )
              ) : null}
            </section>
          ) : null}

          {canEditCatalog ? (
            <section className="card stack" aria-labelledby="catalog-history-heading">
              <div className="card-head">
                <h2 id="catalog-history-heading" className="section-title">
                  Change history
                </h2>
                <p className="muted small">Latest 50 catalog changes.</p>
              </div>
              {changes.length === 0 ? (
                <p className="muted">No catalog changes recorded yet.</p>
              ) : (
                <div className="table-wrap" tabIndex={0} aria-label="Scrollable catalog change history table">
                  <table className="table">
                    <thead>
                      <tr>
                        <th scope="col">Item</th>
                        <th scope="col">Changed fields</th>
                        <th scope="col">Changed by</th>
                        <th scope="col">Time (IST)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {changes.map((change) => {
                        const changedFields = catalogChangeFields(change.before, change.after);
                        return (
                          <tr key={change.id}>
                            <td>{changeItemLabel(change)}</td>
                            <td>{changedFields.length > 0 ? changedFields.join(', ') : '—'}</td>
                            <td>{profileNameMap[change.changed_by] || '—'}</td>
                            <td className="numeric">{formatIst(change.created_at)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          ) : null}
        </div>
      )}
    </main>
  );
}
