import Link from 'next/link';
import Icon from '../../../components/Icon.jsx';

export default function ForgotPasswordPage() {
  return (
    <main className="login-wrap">
      <section className="login-card" aria-labelledby="forgot-password-title">
        <div className="login-brand">
          <span className="brand-mark" aria-hidden="true">
            <Icon name="lock" size={20} />
          </span>
          <h1 className="login-title" id="forgot-password-title">
            Forgot password?
          </h1>
        </div>
        <p className="muted">
          Password resets are handled by your workspace administrator. Automated reset emails are
          not enabled on this dashboard, so no reset request has been sent.
        </p>
        <div className="note-box mt-4">
          <strong>What to do next</strong>
          <p className="mt-1">
            Contact your administrator or support with your staff email address. They will reset
            your access securely and share the new credentials out of band.
          </p>
        </div>
        <div className="form-actions" style={{ justifyContent: 'stretch' }}>
          <Link className="btn btn-primary btn--block" href="/login">
            Back to sign in
          </Link>
        </div>
        <p className="login-footnote">
          <Link href="/login/access-denied">Need help with access?</Link>
        </p>
      </section>
    </main>
  );
}
