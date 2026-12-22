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
      title: 'Business number connected',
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
  const readyForLaunch = doneCount === items.length;
      const setupLink = items.find((item) => !item.done)?.href || '/';
      const requirements = [
        { label: 'Business information', done: agentReleased },
        { label: 'Language testing', done: languagesConfigured },
        { label: 'Knowledge verification', done: branchesConfirmed && pricesConfirmed },
        { label: 'Provider checks', done: agentReleased && !pendingChanges },
      ];
  const waveBars = [
    6, 10, 7, 14, 18, 10, 9, 17, 27, 32, 20, 14, 20, 36, 47, 29, 18, 34, 45, 22, 12, 19, 33,
    25, 12, 19, 30, 44, 52, 35, 22, 14, 25, 37, 26, 15, 23, 14, 10, 18, 11, 7, 10, 5,
  ];

  return (
    <main className="page">
      <header className="page-head">
        <div>
          <h1 className="page-title">Let&apos;s get your AI receptionist ready</h1>
          <p className="page-sub">Complete the required steps before production launch.</p>
        </div>
        <div className="page-actions">
          <Link className="btn" href="/">
            <Icon name="arrow-right" size={15} className="flip-x" /> Back to overview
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
        <div className="grid-main setup-page-grid">
          <section className="card panel setup-progress" aria-label="Setup progress">
            <div className="panel-head">
              <h2 className="panel-title">Setup checklist</h2>
              <span className="badge badge--indigo">
                {doneCount} of {items.length} completed
              </span>
            </div>
            <div className="setup-progress__bar" style={{ height: 8, marginTop: 18 }}>
              <span style={{ width: `${percent}%` }} />
            </div>
            <div className="setup-list">
              {items.map((item) => (
                <Link
                  className={item.done ? 'setup-row is-done' : 'setup-row'}
                  key={item.title}
                  href={item.href}
                >
                  <span className="icon-box" aria-hidden="true">
                    {item.done ? <Icon name="check" size={17} /> : <span className="setup-circle" />}
                  </span>
                  <span className="setup-row__body">
                    <span className="setup-row__title">{item.title}</span>
                    <span className="setup-row__text">{item.text}</span>
                  </span>
                  <Icon name="chevron-right" size={16} className="chevron" />
                </Link>
              ))}
            </div>
            <p className="muted small setup-progress__note">
              Status checked {formatIst(new Date().toISOString())}. Optional features stay off
              until configured.
            </p>
          </section>

          <div className="stack setup-side">
            <section className="agent-card setup-agent-card" aria-label="AI receptionist setup">
              <div>
                <div className="panel-head">
                  <div className="panel-title agent-card__title">
                    <Icon name="audio-lines" size={17} /> AI receptionist
                  </div>
                  <Link className="agent-card__open" href="/agent" aria-label="Open AI agent">
                    <Icon name="arrow-right" size={15} />
                  </Link>
                </div>
                <div className="agent-status">
                  <span
                    className={readyForLaunch ? 'dot' : 'dot dot--muted'}
                    aria-hidden="true"
                  />
                  {readyForLaunch ? 'Ready for launch' : 'Setup in progress'}
                </div>
              </div>
              <div className="wave" aria-hidden="true">
                {waveBars.map((height, index) => (
                  <span
                    key={`setup-wave-${index}`}
                    style={{
                      height: `${height}px`,
                      opacity: 0.35 + 0.55 * Math.sin((Math.PI * index) / waveBars.length),
                    }}
                  />
                ))}
              </div>
              <div>
                <h2>{readyForLaunch ? 'Ready for launch' : 'Not ready for launch'}</h2>
                <p className="muted mt-2">
                  {readyForLaunch
                    ? 'Every required verification step is complete.'
                    : 'Complete the remaining verification steps before enabling production.'}
                </p>
              </div>
            </section>

            <section className="card panel launch-req" aria-labelledby="launch-req-title">
              <h2 id="launch-req-title" className="panel-title">
                Launch requirements
              </h2>
              <div className="mt-2">
                {requirements.map((item) => (
                  <div className="info-row" key={item.label}>
                    <span>{item.label}</span>
                    <span className={item.done ? 'badge badge--green' : 'badge badge--amber'}>
                      {item.done ? 'Done' : 'Pending'}
                    </span>
                  </div>
                ))}
              </div>
              <div className="mt-3">
                <Link className="btn btn--primary btn--sm" href={setupLink}>
                  Continue setup <Icon name="arrow-right" size={14} />
                </Link>
              </div>
            </section>
          </div>
        </div>
      )}
    </main>
  );
}
