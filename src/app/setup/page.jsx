'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useDashboardSession } from '../../lib/session-context.jsx';
import { formatIst } from '../../lib/ist.mjs';
import Icon from '../../components/Icon.jsx';

export default function SetupPage() {
  const { client, status } = useDashboardSession();
  const [state, setState] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const requestSeqRef = useRef(0);

  const load = useCallback(async () => {
    if (!client || status !== 'active') return;
    const seq = requestSeqRef.current + 1;
    requestSeqRef.current = seq;
    setLoading(true);
    setError('');
    try {
      const [settingsRes, branchesRes, catalogRes] = await Promise.all([
        client
          .from('settings')
          .select(
            'deployment_id, deployment_status, deployment_app_version, languages, catalog_version, published_catalog_version',
          )
          .eq('id', 1)
          .maybeSingle(),
        client
          .from('branches')
          .select('id, name, sells, phone_e164, address, landmark, needs_confirmation, active')
          .order('sort', { ascending: true }),
        client
          .from('catalog_items')
          .select('id, brand, series, price, price_unit, needs_confirmation, active')
          .order('id', { ascending: true })
          .limit(1000),
      ]);
      if (seq !== requestSeqRef.current) return;
      if (settingsRes?.error || branchesRes?.error || catalogRes?.error) {
        throw new Error('load_failed');
      }
      setState({
        settings: settingsRes?.data && typeof settingsRes.data === 'object' ? settingsRes.data : {},
        branches: Array.isArray(branchesRes?.data) ? branchesRes.data : [],
        catalog: Array.isArray(catalogRes?.data) ? catalogRes.data : [],
      });
      setLoading(false);
    } catch {
      if (seq !== requestSeqRef.current) return;
      setLoading(false);
      setError('Could not load setup status. Try again.');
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

  const settings = state?.settings || {};
  const branches = state?.branches || [];
  const catalog = state?.catalog || [];
  const branchesConfirmed =
    branches.length > 0 &&
    branches.every(
      (branch) =>
        branch.needs_confirmation === false &&
        Boolean(branch.phone_e164) &&
        Boolean(branch.address || branch.landmark),
    );
  const pricesConfirmed =
    catalog.length > 0 &&
    catalog.every(
      (row) =>
        row.needs_confirmation === false || (!row.active && row.needs_confirmation === undefined),
    );
  const languagesConfigured =
    typeof settings.languages === 'string' && settings.languages.trim() !== '';
  const agentReleased =
    settings.deployment_status === 'active' &&
    settings.deployment_app_version !== null &&
    settings.deployment_app_version !== undefined;
  const pendingChanges =
    Number.isInteger(settings.catalog_version) &&
    Number.isInteger(settings.published_catalog_version) &&
    settings.catalog_version !== settings.published_catalog_version;

  const items = [
    {
      title: 'Business phone connected',
      text: agentReleased
        ? `Deployment is active on agent version ${settings.deployment_app_version}.`
        : 'Inbound number and deployment are not active yet.',
      done: agentReleased,
      href: '/agent',
      action: 'Review',
    },
    {
      title: 'Branch information imported',
      text:
        branches.length > 0
          ? `${branches.length} branch${branches.length === 1 ? '' : 'es'} loaded from the database.`
          : 'No branch information has been added yet.',
      done: branches.length > 0,
      href: '/branches',
      action: 'Review',
    },
    {
      title: 'Product catalog imported',
      text:
        catalog.length > 0
          ? `${catalog.length} catalog item${catalog.length === 1 ? '' : 's'} loaded.`
          : 'No product catalog items have been added yet.',
      done: catalog.length > 0,
      href: '/catalog',
      action: 'Review',
    },
    {
      title: 'Confirm branch details',
      text: branchesConfirmed
        ? 'Every branch has confirmed contact details and landmarks.'
        : 'Confirm phone, address and landmark so the agent shares only checked information.',
      done: branchesConfirmed,
      href: '/branches',
      action: 'Review',
    },
    {
      title: 'Confirm product prices and units',
      text: pricesConfirmed
        ? 'Every catalog row has confirmed details and a price unit.'
        : 'Unconfirmed prices are excluded from quotes until the unit is confirmed.',
      done: pricesConfirmed,
      href: '/catalog',
      action: 'Review',
    },
    {
      title: 'Configure and test languages',
      text: languagesConfigured
        ? 'Languages are named. Confirm a successful test call in each language before go-live.'
        : 'No calling languages are named yet.',
      done: languagesConfigured,
      href: '/settings',
      action: 'Set up',
    },
    {
      title: 'Test and release your AI agent',
      text:
        agentReleased && !pendingChanges
          ? 'The AI agent is live on the expected version.'
          : pendingChanges
            ? 'Catalog changes are waiting to be published to the agent.'
            : 'Prepare staging knowledge and release when the checklist passes.',
      done: agentReleased && !pendingChanges,
      href: '/publish',
      action: 'Set up',
    },
  ];
  const doneCount = items.filter((item) => item.done).length;
  const percent = Math.round((doneCount / items.length) * 100);

  return (
    <main className="page">
      <header className="page-head">
        <div>
          <h1 className="page-title">Complete your setup</h1>
          <p className="page-sub">
            Required items before go-live. Optional features stay off until configured.
          </p>
        </div>
        <div className="page-actions">
          <Link className="btn" href="/">
            Back to Today
          </Link>
        </div>
      </header>

      {loading ? (
        <div className="card card--pad stack" role="status" aria-live="polite">
          <span className="skeleton" style={{ width: '40%', height: 18 }} />
          <span className="skeleton" style={{ width: '100%', height: 80 }} />
          <span className="sr-only">Loading setup checklist…</span>
        </div>
      ) : error ? (
        <div className="notice notice-error" role="alert">
          <p>{error}</p>
          <button type="button" className="btn btn--sm" onClick={() => load()}>
            Retry
          </button>
        </div>
      ) : (
        <>
          <section className="card setup-progress" aria-label="Setup progress">
            <div className="row row--between">
              <div>
                <h2 className="card__title">
                  {doneCount} of {items.length} sections completed
                </h2>
                <p className="card__sub">
                  Optional features are never forced before using the core application.
                </p>
              </div>
              <span className="numeric" style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                {percent}%
              </span>
            </div>
            <div className="setup-progress__bar">
              <span style={{ width: `${percent}%` }} />
            </div>
            <p className="muted small">
              Status checked {formatIst(new Date().toISOString())}. Automatic callbacks and
              transfers stay off until the client configures them.
            </p>
          </section>

          <div className="card setup-list">
            {items.map((item) => (
              <div
                className={item.done ? 'setup-row is-done' : 'setup-row'}
                key={item.title}
              >
                <span className="setup-row__icon" aria-hidden="true">
                  {item.done ? <Icon name="check" size={13} /> : null}
                </span>
                <div className="setup-row__body">
                  <div className="setup-row__title">{item.title}</div>
                  <div className="setup-row__text">{item.text}</div>
                </div>
                <div className="setup-row__side">
                  {item.done ? (
                    <span className="badge badge--green">
                      <Icon name="check" size={12} /> Done
                    </span>
                  ) : (
                    <Link className="btn btn--sm" href={item.href}>
                      {item.action}
                    </Link>
                  )}
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </main>
  );
}
