import Link from 'next/link';
import Icon from '../../../components/Icon.jsx';

export default function AccessDeniedPage() {
  return (
    <main className="login-wrap">
      <section className="login-card" aria-labelledby="access-denied-title">
        <div className="login-brand">
          <span className="brand-mark" aria-hidden="true">
            <Icon name="shield" size={20} />
          </span>
          <h1 className="login-title" id="access-denied-title">
            Access denied
          </h1>
        </div>
        <p className="notice notice-error" role="alert">
          You do not have permission to open that section. Dashboard access is limited by your
          assigned role and enforced by row-level security.
        </p>
        <div className="note-box mt-4">
          <strong>Need access?</strong>
          <p className="mt-1">
            Contact your administrator if your role or account status should be reviewed.
          </p>
        </div>
        <div className="form-actions" style={{ justifyContent: 'stretch' }}>
          <Link className="btn btn-primary btn--block" href="/login">
            Back to sign in
          </Link>
        </div>
        <p className="login-footnote">
          <Link href="/login/session-expired">Session expired?</Link>
        </p>
      </section>
    </main>
  );
}
