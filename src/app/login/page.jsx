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
    <main className="login-page">
      <section className="login-card" aria-labelledby="login-title">
        <div className="login-brand">
          <span className="brand-mark" aria-hidden="true">N</span>
          <div>
            <strong>Inbound operations</strong>
            <p className="muted small">AI Inbound Call Dashboard</p>
          </div>
        </div>
        <div className="page-head">
          <p className="eyebrow">Staff access only</p>
          <h1 id="login-title">Sign in</h1>
          <p className="page-subtitle">Use your staff account to review calls, contacts, and store follow-ups.</p>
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
        <form onSubmit={handleSubmit} className="stack login-form">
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
        <p className="login-footnote">Staff access only · Times shown in IST</p>
      </section>
    </main>
  );
}
