'use client';

import { useEffect, useState } from 'react';
import { useDashboardSession } from '../lib/session-context.jsx';

export default function TodayPage() {
  const { client, profile, status } = useDashboardSession();
  const [state, setState] = useState({ loading: true, count: null, error: null });

  useEffect(() => {
    if (status !== 'active' || !client) return undefined;
    let cancelled = false;
    setState({ loading: true, count: null, error: null });
    (async () => {
      try {
        const { count, error } = await client.from('tickets').select('id', { count: 'exact', head: true });
        if (cancelled) return;
        if (error) {
          setState({ loading: false, count: null, error: 'Could not load Today. Please try again.' });
          return;
        }
        setState({ loading: false, count: typeof count === 'number' ? count : 0, error: null });
      } catch {
        if (!cancelled) {
          setState({ loading: false, count: null, error: 'Could not load Today. Please try again.' });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [client, status]);

  if (status !== 'active') {
    return (
      <main className="page">
        <p role="status" aria-live="polite">
          Checking session…
        </p>
      </main>
    );
  }

  return (
    <main className="page">
      <div className="page-head">
        <h1>Today</h1>
      </div>
      <div className="card">
        {state.loading ? (
          <p role="status" aria-live="polite">
            Loading…
          </p>
        ) : state.error ? (
          <p className="notice notice-error" role="alert">
            {state.error}
          </p>
        ) : (
          <p>
            Signed in as {profile?.full_name || 'Staff'} ({profile?.role}). Dashboard connected;{' '}
            {state.count ?? 0} readable ticket row(s).
          </p>
        )}
      </div>
    </main>
  );
}
