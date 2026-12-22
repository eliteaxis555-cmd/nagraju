'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useDashboardSession } from '../../lib/session-context.jsx';
import Icon from '../../components/Icon.jsx';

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

  const waveHeights = [
    6, 10, 7, 14, 18, 10, 9, 17, 27, 32, 20, 14, 20, 36, 47,
    29, 18, 34, 45, 22, 12, 19, 33, 25, 12, 19, 30, 44, 52,
    35, 22, 14, 25, 37, 26, 15, 23, 14, 10, 18, 11, 7, 10, 5,
  ];

  return (
    <main className="login-layout">
      <section className="login-visual" aria-hidden="true">
        <div className="login-visual__brand">
          <span className="brand-mark brand-mark--light">
            <Icon name="audio-lines" size={21} />
          </span>
          <span className="wordmark">CallDesk</span>
        </div>
        <div className="login-visual__body">
          <h1>
            Every conversation.
            <br />
            In one place.
          </h1>
          <p>
            Manage customer enquiries, AI conversations, estimates and business knowledge from one
            calm workspace.
          </p>
          <div className="login-wave">
            {waveHeights.map((height, index) => (
              <span
                key={`login-wave-${index}`}
                style={{
                  height: `${height}px`,
                  opacity: 0.35 + 0.55 * Math.sin((Math.PI * index) / waveHeights.length),
                }}
              />
            ))}
          </div>
        </div>
        <div className="login-visual__foot">AI-powered business workspace</div>
      </section>

      <section className="login-form" aria-labelledby="login-title">
        <div className="login-inner">
          <div className="login-brand">
            <span className="brand-mark" aria-hidden="true">
              <Icon name="audio-lines" size={20} />
            </span>
            <span className="wordmark">CallDesk</span>
          </div>
          <div className="login-spacer" />
          <h1 className="login-title" id="login-title">
            Welcome back
          </h1>
          <p className="login-sub">Sign in to your business workspace.</p>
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
          <form onSubmit={handleSubmit} className="stack login-form-fields">
            <div className="field">
              <label className="label" htmlFor="login-email">
                Email address
              </label>
              <input
                id="login-email"
                className="input"
                type="email"
                name="email"
                autoComplete="username"
                placeholder="name@company.com"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                required
                disabled={submitting}
              />
            </div>
            <div className="field">
              <div className="login-label-row">
                <label className="label" htmlFor="login-password">
                  Password
                </label>
                <Link className="login-forgot" href="/login/forgot-password">
                  Forgot password?
                </Link>
              </div>
              <input
                id="login-password"
                className="input"
                type="password"
                name="password"
                autoComplete="current-password"
                placeholder="Enter your password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
                disabled={submitting}
              />
            </div>
            <button
              type="submit"
              className="btn btn-primary btn--block login-submit"
              disabled={submitting}
            >
              {submitting ? 'Signing in…' : 'Sign in'}
              <Icon name="arrow-right" size={15} />
            </button>
          </form>
          <p className="login-footnote">Times shown in IST · Staff access only</p>
        </div>
      </section>
    </main>
  );
}
