'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { DashboardSessionProvider, useDashboardSession } from '../lib/session-context.jsx';
import './globals.css';

const NAV_ITEMS = [
  { href: '/', label: 'Today' },
  { href: '/calls', label: 'Calls' },
  { href: '/contacts', label: 'Contacts' },
  { href: '/tickets', label: 'Tickets' },
];

function normalisePath(pathname) {
  if (typeof pathname !== 'string' || pathname.length === 0) return '/';
  const trimmed = pathname.replace(/\/+$/, '');
  return trimmed.length === 0 ? '/' : trimmed;
}

function isActivePath(currentPath, href) {
  if (href === '/') return currentPath === '/';
  return currentPath === href || currentPath.startsWith(`${href}/`);
}

function Shell({ children }) {
  const pathname = usePathname();
  const router = useRouter();
  const { profile, status, signOut, configError } = useDashboardSession();
  const currentPath = normalisePath(pathname);
  const onLoginRoute = currentPath === '/login' || currentPath.startsWith('/login/');

  if (onLoginRoute) {
    return children;
  }

  if (status !== 'active') {
    return (
      <div className="app-shell">
        <main className="page">
          {configError ? (
            <p className="notice notice-error" role="alert">
              {configError}
            </p>
          ) : (
            <p role="status" aria-live="polite">
              Checking session…
            </p>
          )}
        </main>
      </div>
    );
  }

  const displayName = (profile && profile.full_name) || 'Staff';
  const role = (profile && profile.role) || 'viewer';

  const handleSignOut = async () => {
    await signOut();
    router.replace('/login');
  };

  return (
    <div className="app-shell">
      <header className="app-nav">
        <span className="brand">AI Inbound Call Dashboard</span>
        <nav aria-label="Primary" className="nav-links">
          {NAV_ITEMS.map((item) => {
            const active = isActivePath(currentPath, item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={active ? 'nav-link nav-link-active' : 'nav-link'}
                aria-current={active ? 'page' : undefined}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
        <span className="pill pill-cold">
          Signed in as {displayName} ({role})
        </span>
        <span className="muted">Times shown in IST</span>
        <button type="button" className="btn btn-ghost" onClick={handleSignOut}>
          Sign out
        </button>
      </header>
      {children}
    </div>
  );
}

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>
        <DashboardSessionProvider>
          <Shell>{children}</Shell>
        </DashboardSessionProvider>
      </body>
    </html>
  );
}
