'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useDashboardSession } from '../../lib/session-context.jsx';

export default function LoginPage() {
  const router = useRouter();
  const { status, signIn, configError } = useDashboardSession();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorCode, setErrorCode] = useState(null);

  useEffect(() => {
    if (status === 'active') {
      router.replace('/');
    }
  }, [status, router]);

  // Delegates to session signInWithPassword via context; no direct auth call here.
  const handleSubmit = async (event) => {
    event.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setErrorCode(null);
    try {
      const result = await signIn(email, password);
      if (result && result.ok) {
        router.replace('/');
      } else {
        setErrorCode(result && result.error === 'inactive' ? 'inactive' : 'invalid');
      }
    } catch {
      setErrorCode('invalid');
    } finally {
      setSubmitting(false);
    }
  };

  const errorMessage =
    errorCode === 'inactive'
      ? 'This account is not active. Contact an administrator.'
      : errorCode === 'invalid'
        ? 'Sign-in failed. Check your email and password.'
        : null;

  return (
    <main className="page">
      <div className="card" style={{ maxWidth: 420, width: '100%', margin: '48px auto' }}>
        <div className="page-head">
          <h1>Sign in</h1>
          <p className="muted">Staff access only. Times shown in IST.</p>
        </div>
        {configError ? (
          <p className="notice notice-error" role="alert">
            {configError}
          </p>
        ) : null}
        {errorMessage ? (
          <p className="notice notice-error" role="alert">
            {errorMessage}
          </p>
        ) : null}
        <form onSubmit={handleSubmit} className="stack">
          <div className="field">
            <label className="label" htmlFor="login-email">
              Email
            </label>
            <input
              id="login-email"
              className="input"
              type="email"
              name="email"
              autoComplete="username"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
              disabled={submitting}
            />
          </div>
          <div className="field">
            <label className="label" htmlFor="login-password">
              Password
            </label>
            <input
              id="login-password"
              className="input"
              type="password"
              name="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
              disabled={submitting}
            />
          </div>
          <button type="submit" className="btn btn-primary" disabled={submitting}>
            {submitting ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
      </div>
    </main>
  );
}
