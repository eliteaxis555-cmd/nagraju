import Link from 'next/link';
import Icon from '../../../components/Icon.jsx';

export default function AcceptInvitationPage() {
  return (
    <main className="login-wrap">
      <section className="login-card" aria-labelledby="accept-invitation-title">
        <div className="login-brand">
          <span className="brand-mark" aria-hidden="true">
            <Icon name="users" size={20} />
          </span>
          <h1 className="login-title" id="accept-invitation-title">
            Accept staff invitation
          </h1>
        </div>
        <p className="muted">
          Staff accounts are created by an administrator in Settings. Invitation links are not
          issued automatically by this dashboard.
        </p>
        <div className="note-box mt-4">
          <strong>Already invited?</strong>
          <p className="mt-1">
            Sign in with the email address and temporary password shared with you out of band.
            You can change your access details with your administrator.
          </p>
        </div>
        <div className="form-actions" style={{ justifyContent: 'stretch' }}>
          <Link className="btn btn-primary btn--block" href="/login">
            Go to sign in
          </Link>
        </div>
        <p className="login-footnote">
          <Link href="/login/access-denied">Access denied?</Link>
        </p>
      </section>
    </main>
  );
}
