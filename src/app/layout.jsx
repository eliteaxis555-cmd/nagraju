'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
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
  if (href === '/calls' && currentPath === '/call') return true;
  return currentPath === href || currentPath.startsWith(`${href}/`);
}

function Shell({ children }) {
  const pathname = usePathname();
  const router = useRouter();
  const { profile, status, signOut, configError } = useDashboardSession();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButtonRef = useRef(null);
  const sidebarRef = useRef(null);
  const currentPath = normalisePath(pathname);
  const onLoginRoute = currentPath === '/login' || currentPath.startsWith('/login/');

  useEffect(() => {
    setMenuOpen(false);
  }, [currentPath]);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const firstLink = sidebarRef.current?.querySelector('a');
    firstLink?.focus();
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') {
        setMenuOpen(false);
        menuButtonRef.current?.focus();
      }
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [menuOpen]);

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
  const pageTitle = NAV_ITEMS.find((item) => isActivePath(currentPath, item.href))?.label || 'Operations';

  const closeMenu = () => {
    setMenuOpen(false);
    menuButtonRef.current?.focus();
  };

  const handleSignOut = async () => {
    await signOut();
    router.replace('/login');
  };

  return (
    <div className="app-shell">
      <div className="app-frame">
        <button
          type="button"
          className="drawer-scrim"
          data-open={menuOpen}
          aria-label="Close navigation"
          tabIndex={menuOpen ? 0 : -1}
          onClick={closeMenu}
        />
        <aside
          ref={sidebarRef}
          className="app-sidebar"
          data-open={menuOpen}
          aria-label="Dashboard navigation"
        >
          <Link className="brand-lockup" href="/" onClick={() => setMenuOpen(false)}>
            <span className="brand-mark" aria-hidden="true">N</span>
            <span>Inbound operations<span className="brand-caption">AI Inbound Call Dashboard</span></span>
          </Link>
          <button type="button" className="btn btn-ghost drawer-close-button" onClick={closeMenu}>
            Close navigation
          </button>
          <nav id="primary-navigation" aria-label="Primary" className="nav-links">
            {NAV_ITEMS.map((item) => {
              const active = isActivePath(currentPath, item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={active ? 'nav-link nav-link-active' : 'nav-link'}
                  aria-current={active ? 'page' : undefined}
                  onClick={() => setMenuOpen(false)}
                >
                  <span className="nav-icon" aria-hidden="true">
                    {item.label === 'Today' ? '⌂' : item.label === 'Calls' ? '◖' : item.label === 'Contacts' ? '◎' : '▤'}
                  </span>
                  {item.label}
                </Link>
              );
            })}
          </nav>
          <div className="sidebar-footer">
            <div className="profile-chip">
              <span className="avatar" aria-hidden="true">{displayName.slice(0, 1).toUpperCase()}</span>
              <span className="profile-chip-copy">
                <span className="profile-chip-name">Signed in as {displayName}</span>
                <span className="profile-chip-meta">{role}</span>
              </span>
            </div>
            <span className="topbar-meta">Times shown in IST</span>
            <button type="button" className="btn btn-ghost sign-out-button" onClick={handleSignOut}>
              Sign out
            </button>
          </div>
        </aside>
        <div className="app-main">
          <header className="app-topbar">
            <div className="topbar-context">
              <button
                ref={menuButtonRef}
                type="button"
                className="btn btn-ghost btn-icon mobile-menu-button"
                aria-label="Open navigation menu"
                aria-expanded={menuOpen}
                aria-controls="primary-navigation"
                onClick={() => setMenuOpen(true)}
              >
                <span aria-hidden="true">☰</span>
              </button>
              <span className="topbar-title">{pageTitle}</span>
              <span className="topbar-divider" aria-hidden="true" />
              <span className="topbar-meta">Times shown in IST</span>
            </div>
            <div className="topbar-actions">
              <span className="role-badge">{role === 'viewer' ? 'Viewer · read-only' : role}</span>
              <button type="button" className="btn btn-ghost btn-sm topbar-sign-out" onClick={handleSignOut}>
                Sign out
              </button>
            </div>
          </header>
          {children}
        </div>
      </div>
      <nav className="mobile-bottom-nav" aria-label="Primary mobile navigation">
        {NAV_ITEMS.map((item) => {
          const active = isActivePath(currentPath, item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={active ? 'nav-link nav-link-active' : 'nav-link'}
              aria-current={active ? 'page' : undefined}
              onClick={() => setMenuOpen(false)}
            >
              <span className="nav-icon" aria-hidden="true">
                {item.label === 'Today' ? '⌂' : item.label === 'Calls' ? '◖' : item.label === 'Contacts' ? '◎' : '▤'}
              </span>
              {item.label}
            </Link>
          );
        })}
      </nav>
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
