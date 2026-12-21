import Link from 'next/link';
import Icon from '../../../components/Icon.jsx';

export default function SessionExpiredPage() {
  return (
    <main className="login-wrap">
      <section className="login-card" aria-labelledby="session-expired-title">
        <div className="login-brand">
          <span className="brand-mark" aria-hidden="true">
            <Icon name="clock" size={20} />
          </span>
          <h1 className="login-title" id="session-expired-title">
            Session expired
          </h1>
        </div>
        <p className="muted">
          Your sign-in session has ended or the account is no longer active. Sign in again to
          continue, or contact an administrator if your account was deactivated.
        </p>
        <div className="note-box mt-4">
          <strong>Security</strong>
          <p className="mt-1">
            Deactivated accounts lose dashboard access immediately through the session guard and
            row-level security.
          </p>
        </div>
        <div className="form-actions" style={{ justifyContent: 'stretch' }}>
          <Link className="btn btn-primary btn--block" href="/login">
            Sign in again
          </Link>
        </div>
        <p className="login-footnote">
          <Link href="/login/forgot-password">Forgot password?</Link>
        </p>
      </section>
    </main>
  );
}
