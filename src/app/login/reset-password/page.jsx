import Link from 'next/link';
import Icon from '../../../components/Icon.jsx';

export default function ResetPasswordPage() {
  return (
    <main className="login-wrap">
      <section className="login-card" aria-labelledby="reset-password-title">
        <div className="login-brand">
          <span className="brand-mark" aria-hidden="true">
            <Icon name="lock" size={20} />
          </span>
          <h1 className="login-title" id="reset-password-title">
            Reset password
          </h1>
        </div>
        <p className="muted">
          This dashboard does not process password reset links directly. Your administrator resets
          staff access from the secured admin tools and shares a new password out of band.
        </p>
        <div className="note-box mt-4">
          <strong>Security note</strong>
          <p className="mt-1">
            Passwords are never shown again, stored in the dashboard or written to logs. Do not
            share your password by message or email.
          </p>
        </div>
        <div className="form-actions" style={{ justifyContent: 'stretch' }}>
          <Link className="btn btn-primary btn--block" href="/login">
            Back to sign in
          </Link>
        </div>
        <p className="login-footnote">
          <Link href="/login/forgot-password">Forgot password?</Link>
        </p>
      </section>
    </main>
  );
}
