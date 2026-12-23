'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useDashboardSession } from '../../lib/session-context.jsx';
import { getBrowserConfig } from '../../lib/browser-config.mjs';
import Icon from '../../components/Icon.jsx';

const AUTH_OTP_FUNCTION = 'auth-otp';

const ERROR_MESSAGES = {
  inactive: 'This account is not active. Contact an administrator.',
  invalid: 'Sign-in failed. Check your email and password.',
  email_exists: 'An account with this email already exists. Please sign in instead.',
  rate_limited: 'A verification code was sent recently. Please wait a minute and try again.',
  email_not_configured: 'Email sending is not configured yet. Contact an administrator.',
  email_failed: 'Could not send the verification email. Please try again.',
  invalid_request: 'Enter a valid email address and a password of at least 8 characters.',
  network_error: 'Could not reach the server. Check your connection and try again.',
  invalid_otp: 'Incorrect code. Check the email and try again.',
  otp_expired: 'This code has expired. Go back and sign up again.',
  too_many_attempts: 'Too many incorrect attempts. Go back and request a new code.',
  signup_failed: 'Could not create your account. Please try again.',
  config: 'Dashboard configuration is unavailable. Contact an administrator.',
};

async function callAuthOtp(payload) {
  let configResult;
  try {
    configResult = getBrowserConfig();
  } catch {
    configResult = { ok: false };
  }
  if (!configResult || !configResult.ok) {
    return { ok: false, error: 'config' };
  }
  try {
    const response = await fetch(
      configResult.config.url + '/functions/v1/' + AUTH_OTP_FUNCTION,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          apikey: configResult.config.publishableKey,
          authorization: 'Bearer ' + configResult.config.publishableKey,
        },
        body: JSON.stringify(payload),
      },
    );
    let data = {};
    try {
      data = await response.json();
    } catch {
      data = {};
    }
    if (response.ok && data && data.ok === true) {
      return data;
    }
    return {
      ok: false,
      error: data && typeof data.error === 'string' ? data.error : 'request_failed',
    };
  } catch {
    return { ok: false, error: 'network_error' };
  }
}

export default function LoginPage() {
  const router = useRouter();
  const { status, signIn, configError } = useDashboardSession();
  const [mode, setMode] = useState('login');
  const [step, setStep] = useState('credentials');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [otp, setOtp] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorCode, setErrorCode] = useState(null);
  const [infoMessage, setInfoMessage] = useState(null);

  useEffect(() => {
    if (status === 'active') {
      router.replace('/');
    }
  }, [status, router]);

  const switchMode = (nextMode) => {
    if (submitting || nextMode === mode) return;
    setMode(nextMode);
    setStep('credentials');
    setOtp('');
    setErrorCode(null);
    setInfoMessage(null);
  };

  const handleLogin = async () => {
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

  const handleSignupRequest = async () => {
    const trimmedEmail = email.trim();
    if (password.length < 8) {
      setErrorCode('invalid_request');
      return;
    }
    setSubmitting(true);
    setErrorCode(null);
    try {
      const result = await callAuthOtp({
        action: 'request',
        email: trimmedEmail,
        password,
      });
      if (result.ok) {
        setStep('otp');
        setOtp('');
        setInfoMessage(
          'We sent a 6-digit verification code to ' + trimmedEmail + '. Enter it below to finish signing up.',
        );
      } else {
        setErrorCode(result.error || 'signup_failed');
      }
    } catch {
      setErrorCode('network_error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSignupVerify = async () => {
    const code = otp.trim();
    if (!/^\d{6}$/.test(code)) {
      setErrorCode('invalid_otp');
      return;
    }
    setSubmitting(true);
    setErrorCode(null);
    try {
      const result = await callAuthOtp({
        action: 'verify',
        email: email.trim(),
        password,
        code,
      });
      if (!result.ok) {
        setErrorCode(result.error || 'signup_failed');
        return;
      }
      const signedIn = await signIn(email, password);
      if (signedIn && signedIn.ok) {
        router.replace('/');
        return;
      }
      setMode('login');
      setStep('credentials');
      setOtp('');
      setInfoMessage('Your account was created. Please sign in with your email and password.');
    } catch {
      setErrorCode('network_error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (submitting) return;
    if (mode === 'login') {
      await handleLogin();
      return;
    }
    if (step === 'otp') {
      await handleSignupVerify();
      return;
    }
    await handleSignupRequest();
  };

  const handleBackToSignup = () => {
    if (submitting) return;
    setStep('credentials');
    setOtp('');
    setErrorCode(null);
    setInfoMessage(null);
  };

  const errorMessage = errorCode
    ? ERROR_MESSAGES[errorCode] || ERROR_MESSAGES.invalid
    : null;
  const heading =
    mode === 'login' ? 'Welcome back' : step === 'otp' ? 'Verify your email' : 'Create account';
  const subheading =
    mode === 'login'
      ? 'Sign in to your business workspace.'
      : step === 'otp'
        ? 'Enter the 6-digit code we emailed you.'
        : 'Sign up with your email. We will send a verification code.';

  return (
    <main className="login-layout">
      <section className="login-visual" aria-hidden="true">
        <div className="login-visual__brand">
          <span className="brand-mark brand-mark--light">
            <img src="/nataraj-logo.png" alt="" />
          </span>
          <span className="wordmark">Nataraj Electricals</span>
        </div>
        <div className="login-visual__body">
          <img className="login-visual__logo" src="/nataraj-logo.png" alt="" />
          <h1>
            Every call answered.
            <br />
            Every enquiry captured.
          </h1>
          <p>
            Your AI receptionist answers the business line, shares branch and product details,
            and hands your team every follow-up.
          </p>
        </div>
        <div className="login-visual__foot">All Electrical Goods Under One Roof</div>
      </section>

      <section className="login-form" aria-labelledby="login-title">
        <div className="login-inner">
          <div className="login-brand">
            <span className="brand-mark" aria-hidden="true">
              <img src="/nataraj-logo.png" alt="" />
            </span>
            <span>
              <span className="brand-name">Nataraj</span>
              <span className="brand-caption">Electricals</span>
            </span>
          </div>
          <div className="login-spacer" />
          <h1 className="login-title" id="login-title">
            {heading}
          </h1>
          <p className="login-sub">{subheading}</p>

          <div className="auth-tabs" role="tablist" aria-label="Sign in or sign up">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'login'}
              className={mode === 'login' ? 'auth-tab is-active' : 'auth-tab'}
              onClick={() => switchMode('login')}
              disabled={submitting}
            >
              Sign in
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'signup'}
              className={mode === 'signup' ? 'auth-tab is-active' : 'auth-tab'}
              onClick={() => switchMode('signup')}
              disabled={submitting}
            >
              Sign up
            </button>
          </div>

          {configError ? (
            <p className="notice notice-error" role="alert">
              {configError}
            </p>
          ) : null}
          {infoMessage ? (
            <p className="notice notice-info" role="status">
              {infoMessage}
            </p>
          ) : null}
          {errorMessage ? (
            <p className="notice notice-error" role="alert">
              {errorMessage}
            </p>
          ) : null}

          <form onSubmit={handleSubmit} className="stack login-form-fields">
            {mode === 'signup' && step === 'otp' ? (
              <div className="field">
                <label className="label" htmlFor="signup-otp">
                  Verification code
                </label>
                <input
                  id="signup-otp"
                  className="input auth-otp-input"
                  type="text"
                  name="otp"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="\d{6}"
                  maxLength={6}
                  placeholder="6-digit code"
                  value={otp}
                  onChange={(event) => setOtp(event.target.value.replace(/\D/g, '').slice(0, 6))}
                  required
                  disabled={submitting}
                  autoFocus
                />
              </div>
            ) : (
              <>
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
                    {mode === 'login' ? (
                      <Link className="login-forgot" href="/login/forgot-password">
                        Forgot password?
                      </Link>
                    ) : null}
                  </div>
                  <input
                    id="login-password"
                    className="input"
                    type="password"
                    name="password"
                    autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                    placeholder={mode === 'login' ? 'Enter your password' : 'At least 8 characters'}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    minLength={mode === 'signup' ? 8 : undefined}
                    maxLength={72}
                    required
                    disabled={submitting}
                  />
                </div>
              </>
            )}

            <button
              type="submit"
              className="btn btn-primary btn--block login-submit"
              disabled={submitting}
            >
              {submitting
                ? mode === 'login'
                  ? 'Signing in…'
                  : step === 'otp'
                    ? 'Verifying…'
                    : 'Sending code…'
                : mode === 'login'
                  ? 'Sign in'
                  : step === 'otp'
                    ? 'Verify & create account'
                    : 'Send verification code'}
              <Icon name="arrow-right" size={15} />
            </button>

            {mode === 'signup' && step === 'otp' ? (
              <button
                type="button"
                className="auth-back"
                onClick={handleBackToSignup}
                disabled={submitting}
              >
                Back to sign up
              </button>
            ) : null}
          </form>

          <p className="login-footnote">Times shown in IST · Staff access only</p>
        </div>
      </section>
    </main>
  );
}
