'use client';

import { useState } from 'react';
import Link from 'next/link';
import Icon from '../../../components/Icon.jsx';
import { getBrowserConfig } from '../../../lib/browser-config.mjs';

const ERROR_MESSAGES = {
  invalid_request: 'Enter a valid email address and a new password of at least 8 characters.',
  password_mismatch: 'The new password and confirmation password do not match.',
  invalid_email: 'Enter a valid email address.',
  rate_limited: 'A code was sent recently. Please wait a minute and try again.',
  email_not_configured: 'Email sending is not configured yet. Contact an administrator.',
  email_failed: 'Could not send the reset email. Please try again.',
  invalid_otp: 'Incorrect code. Check the email and try again.',
  otp_expired: 'This code is invalid or has expired. Request a new code.',
  too_many_attempts: 'Too many incorrect attempts. Request a new code.',
  reset_failed: 'Could not reset your password. Please try again.',
  network_error: 'Could not reach the server. Check your connection and try again.',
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
      configResult.config.url + '/functions/v1/auth-otp',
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
    if (response.ok && data && data.ok === true) return data;
    return {
      ok: false,
      error: data && typeof data.error === 'string' ? data.error : 'request_failed',
    };
  } catch {
    return { ok: false, error: 'network_error' };
  }
}

export default function ForgotPasswordPage() {
  const [step, setStep] = useState('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorCode, setErrorCode] = useState(null);
  const [infoMessage, setInfoMessage] = useState(null);

  const errorMessage = errorCode
    ? ERROR_MESSAGES[errorCode] || ERROR_MESSAGES.reset_failed
    : null;

  const handleSendCode = async () => {
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setErrorCode('invalid_email');
      return;
    }
    setSubmitting(true);
    setErrorCode(null);
    setInfoMessage(null);
    try {
      const result = await callAuthOtp({ action: 'request_reset', email: trimmedEmail });
      if (result.ok) {
        setStep('reset');
        setCode('');
        setPassword('');
        setConfirmPassword('');
        setInfoMessage(
          'If an account exists for ' + trimmedEmail + ', we sent a 6-digit reset code to it.',
        );
      } else {
        setErrorCode(result.error || 'email_failed');
      }
    } catch {
      setErrorCode('network_error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetPassword = async () => {
    const trimmedCode = code.trim();
    if (!/^\d{6}$/.test(trimmedCode)) {
      setErrorCode('invalid_otp');
      return;
    }
    if (password.length < 8) {
      setErrorCode('invalid_request');
      return;
    }
    if (password !== confirmPassword) {
      setErrorCode('password_mismatch');
      return;
    }
    setSubmitting(true);
    setErrorCode(null);
    try {
      const result = await callAuthOtp({
        action: 'verify_reset',
        email: email.trim(),
        code: trimmedCode,
        password,
      });
      if (result.ok) {
        setStep('done');
        setInfoMessage(null);
        setErrorCode(null);
        setCode('');
        setPassword('');
        setConfirmPassword('');
      } else {
        setErrorCode(result.error || 'reset_failed');
      }
    } catch {
      setErrorCode('network_error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (submitting) return;
    if (step === 'email') {
      await handleSendCode();
    } else if (step === 'reset') {
      await handleResetPassword();
    }
  };

  const handleBackToEmail = () => {
    if (submitting) return;
    setStep('email');
    setCode('');
    setPassword('');
    setConfirmPassword('');
    setErrorCode(null);
    setInfoMessage(null);
  };

  return (
    <main className="login-wrap">
      <section className="login-card" aria-labelledby="forgot-password-title">
        <div className="login-brand">
          <span className="brand-mark" aria-hidden="true">
            <Icon name="lock" size={20} />
          </span>
          <h1 className="login-title" id="forgot-password-title">
            {step === 'done' ? 'Password updated' : 'Forgot password?'}
          </h1>
        </div>

        {step === 'done' ? (
          <>
            <div className="note-box">
              <strong>Password reset complete</strong>
              <p className="mt-1">
                Your password has been updated. Sign in again with your email address and new
                password.
              </p>
            </div>
            <div className="form-actions" style={{ justifyContent: 'stretch', marginTop: 16 }}>
              <Link className="btn btn-primary btn--block" href="/login">
                Back to sign in
              </Link>
            </div>
          </>
        ) : (
          <>
            <p className="muted">
              {step === 'email'
                ? 'Enter your account email address and we will send a 6-digit reset code to it.'
                : 'Enter the 6-digit code sent to your email and choose a new password.'}
            </p>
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
            <form onSubmit={handleSubmit} className="stack" style={{ marginTop: 16 }}>
              {step === 'email' ? (
                <div className="field">
                  <label className="label" htmlFor="forgot-email">
                    Email address
                  </label>
                  <input
                    id="forgot-email"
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
              ) : (
                <>
                  <div className="field">
                    <label className="label" htmlFor="forgot-code">
                      Reset code
                    </label>
                    <input
                      id="forgot-code"
                      className="input"
                      type="text"
                      name="code"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      pattern="\d{6}"
                      maxLength={6}
                      placeholder="6-digit code"
                      value={code}
                      onChange={(event) =>
                        setCode(event.target.value.replace(/\D/g, '').slice(0, 6))
                      }
                      required
                      disabled={submitting}
                    />
                  </div>
                  <div className="field">
                    <label className="label" htmlFor="forgot-new-password">
                      New password
                    </label>
                    <input
                      id="forgot-new-password"
                      className="input"
                      type="password"
                      name="new-password"
                      autoComplete="new-password"
                      placeholder="At least 8 characters"
                      minLength={8}
                      maxLength={72}
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      required
                      disabled={submitting}
                    />
                  </div>
                  <div className="field">
                    <label className="label" htmlFor="forgot-confirm-password">
                      Confirm new password
                    </label>
                    <input
                      id="forgot-confirm-password"
                      className="input"
                      type="password"
                      name="confirm-password"
                      autoComplete="new-password"
                      placeholder="Re-enter new password"
                      minLength={8}
                      maxLength={72}
                      value={confirmPassword}
                      onChange={(event) => setConfirmPassword(event.target.value)}
                      required
                      disabled={submitting}
                    />
                  </div>
                </>
              )}
              <button
                type="submit"
                className="btn btn-primary btn--block"
                disabled={submitting}
              >
                {submitting
                  ? step === 'email'
                    ? 'Sending code…'
                    : 'Resetting password…'
                  : step === 'email'
                    ? 'Send reset code'
                    : 'Reset password'}
              </button>
              {step === 'reset' ? (
                <button
                  type="button"
                  className="auth-back"
                  onClick={handleBackToEmail}
                  disabled={submitting}
                >
                  Use a different email
                </button>
              ) : null}
            </form>
            <p className="login-footnote">
              <Link href="/login">Back to sign in</Link>
            </p>
          </>
        )}
      </section>
    </main>
  );
}
