'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { DashboardSessionProvider, useDashboardSession } from '../lib/session-context.jsx';
import { isManagerOrAdmin } from '../lib/admin-capabilities.mjs';
import { can } from '../lib/session.mjs';
import { formatIst } from '../lib/ist.mjs';
import Icon from '../components/Icon.jsx';
import './globals.css';
import '../styles/phase8.css';

const NAV_ITEMS = [
  { href: '/', label: 'Today' },
  { href: '/calls', label: 'Calls' },
  { href: '/contacts', label: 'Contacts' },
  { href: '/tickets', label: 'Tickets' },
  { href: '/followups', label: 'Follow-ups' },
  { href: '/catalog', label: 'Catalog' },
  { href: '/branches', label: 'Branches' },
  { href: '/staff-hours', label: 'Staff & hours' },
  { href: '/agent', label: 'Agent' },
  { href: '/reports', label: 'Reports' },
  { href: '/credit', label: 'Credit' },
];

const MANAGER_NAV_ITEMS = [
  { href: '/publish', label: 'Publish' },
  { href: '/settings', label: 'Settings' },
];

const MOBILE_NAV_HREFS = ['/', '/calls', '/tickets', '/followups'];

const NAV_GROUPS = [
  { label: 'Workspace', hrefs: ['/', '/calls', '/tickets', '/followups', '/contacts'] },
  { label: 'Insights', hrefs: ['/review', '/reports'] },
  { label: 'Knowledge', hrefs: ['/catalog', '/branches', '/publish'] },
  { label: 'Management', hrefs: ['/agent', '/staff-hours', '/credit', '/settings'] },
];

const DISPLAY_LABELS = {
  '/': 'Overview',
  '/calls': 'Calls',
  '/tickets': 'Tickets',
  '/followups': 'Follow-ups',
  '/contacts': 'Contacts',
  '/review': 'Review queue',
  '/reports': 'Analytics',
  '/catalog': 'Product catalog',
  '/branches': 'Branches',
  '/publish': 'Publish',
  '/agent': 'AI agent',
  '/staff-hours': 'Staff & hours',
  '/credit': 'Billing',
  '/settings': 'Settings',
  '/setup': 'Setup checklist',
};

function notificationHref(kind) {
  const key = String(kind || '').toLowerCase();
  if (key.includes('wallet') || key.includes('balance') || key.includes('credit')) return '/credit';
  if (key.includes('catalog') || key.includes('knowledge') || key.includes('publish')) {
    return '/catalog';
  }
  if (key.includes('callback') || key.includes('followup') || key.includes('follow_up')) {
    return '/followups';
  }
  if (
    key.includes('review') ||
    key.includes('flag') ||
    key.includes('mismatch') ||
    key.includes('sentiment')
  ) {
    return '/review';
  }
  if (key.includes('ticket') || key.includes('complaint') || key.includes('urgent')) {
    return '/tickets';
  }
  if (key.includes('deploy') || key.includes('agent')) return '/agent';
  return '/';
}

function notificationIcon(kind) {
  const key = String(kind || '').toLowerCase();
  if (key.includes('wallet') || key.includes('balance') || key.includes('credit')) return 'wallet';
  if (key.includes('catalog') || key.includes('knowledge') || key.includes('publish')) {
    return 'package';
  }
  if (key.includes('callback') || key.includes('followup')) return 'calendar-clock';
  if (key.includes('review') || key.includes('flag') || key.includes('mismatch')) {
    return 'list-checks';
  }
  if (key.includes('ticket') || key.includes('complaint') || key.includes('urgent')) {
    return 'alert-triangle';
  }
  if (key.includes('deploy') || key.includes('agent')) return 'audio-lines';
  return 'bell';
}

const ROLE_LABELS = {
  admin: 'Administrator',
  manager: 'Manager',
  agent: 'Staff',
  viewer: 'Viewer',
};

const rupeeFormatter = new Intl.NumberFormat('en-IN', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

function formatMoney(value) {
  return `₹${rupeeFormatter.format(value)}`;
}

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

function initialsFor(name) {
  const parts = String(name || 'Staff').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'S';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function humaniseLabel(value) {
  return String(value || '').replace(/_/g, ' ');
}

const ICON_PATHS = {
  today: (
    <>
      <rect x="3" y="3" width="7" height="9" rx="1" />
      <rect x="14" y="3" width="7" height="5" rx="1" />
      <rect x="14" y="12" width="7" height="9" rx="1" />
      <rect x="3" y="16" width="7" height="5" rx="1" />
    </>
  ),
  calls: (
    <>
      <polyline points="16 2 16 8 22 8" />
      <line x1="23" y1="1" x2="16" y2="8" />
      <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.8 19.8 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.9.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z" />
    </>
  ),
  contacts: (
    <>
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
      <path d="M16 3.13a4 4 0 0 1 0 7.75" />
    </>
  ),
  tickets: (
    <>
      <path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2z" />
      <path d="M13 5v2M13 17v2M13 11v2" />
    </>
  ),
  'follow-ups': (
    <>
      <path d="M21 7.5V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h3.5" />
      <path d="M16 2v4M8 2v4M3 10h5" />
      <circle cx="16" cy="16" r="6" />
      <path d="M16 14v2l1 1" />
    </>
  ),
  'review queue': (
    <>
      <path d="M3 6h11M3 12h11M3 18h11" />
      <path d="M17 6l2 2 4-4" />
      <path d="M17 14l2 2 4-4" />
    </>
  ),
  reports: (
    <>
      <path d="M3 3v18h18" />
      <path d="M7 16l4-6 4 4 5-8" />
    </>
  ),
  catalog: (
    <>
      <path d="M21 8 12 3 3 8v8l9 5 9-5V8Z" />
      <path d="m3 8 9 5 9-5" />
      <path d="M12 13v8" />
    </>
  ),
  branches: (
    <>
      <path d="M3 9l1.5-5h15L21 9" />
      <path d="M4 9v11h16V9" />
      <path d="M9 20v-6h6v6" />
      <path d="M3 9h18" />
    </>
  ),
  'staff & hours': (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  agent: (
    <>
      <path d="M2 10v4M6 6v12M10 3v18M14 8v8M18 5v14M22 10v4" />
    </>
  ),
  reports: (
    <>
      <path d="M4 20V10" />
      <path d="M10 20V4" />
      <path d="M16 20v-8" />
      <path d="M22 20H2" />
    </>
  ),
  credit: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v10" />
      <path d="M15.5 9.5a3 3 0 0 0-3-1.5c-1.6 0-3 .9-3 2 0 2.8 6 1.2 6 4 0 1.1-1.4 2-3 2a3 3 0 0 1-3-1.5" />
    </>
  ),
  publish: (
    <>
      <path d="M12 16V4" />
      <path d="m7 9 5-5 5 5" />
      <path d="M4 20h16" />
    </>
  ),
  billing: (
    <>
      <path d="M20 12V8a2 2 0 0 0-2-2H5a2 2 0 0 0 0 4h15a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2" />
      <path d="M16 14h2" />
    </>
  ),
  settings: (
    <>
      <path d="M4 6h6" />
      <path d="M14 6h6" />
      <path d="M4 12h10" />
      <path d="M18 12h2" />
      <path d="M4 18h4" />
      <path d="M12 18h8" />
      <circle cx="12" cy="6" r="2" />
      <circle cx="16" cy="12" r="2" />
      <circle cx="10" cy="18" r="2" />
    </>
  ),
  menu: (
    <>
      <path d="M4 6h16" />
      <path d="M4 12h16" />
      <path d="M4 18h16" />
    </>
  ),
};

function NavIcon({ name }) {
  return (
    <span className="nav-icon" aria-hidden="true">
      <svg
        className="icon"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
        focusable="false"
      >
        {ICON_PATHS[name] || ICON_PATHS.today}
      </svg>
    </span>
  );
}

function Shell({ children }) {
  const pathname = usePathname();
  const router = useRouter();
  const { client, profile, status, signOut, configError } = useDashboardSession();
  const [collapsed, setCollapsed] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState({});
  const [menuOpen, setMenuOpen] = useState(false);
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifFilter, setNotifFilter] = useState('all');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchResults, setSearchResults] = useState({
    contacts: [],
    tickets: [],
    calls: [],
    products: [],
    branches: [],
  });
  const [wallet, setWallet] = useState(null);
  const [walletThreshold, setWalletThreshold] = useState(null);
  const [counts, setCounts] = useState({ tickets: null, followups: null, review: null });
  const [agentInfo, setAgentInfo] = useState({
    available: false,
    status: '',
    version: null,
  });
  const [notifications, setNotifications] = useState([]);
  const menuButtonRef = useRef(null);
  const sidebarRef = useRef(null);
  const searchSeqRef = useRef(0);
  const searchInputRef = useRef(null);
  const currentPath = normalisePath(pathname);
  const onLoginRoute = currentPath === '/login' || currentPath.startsWith('/login/');

  useEffect(() => {
    setMenuOpen(false);
    setMobileMoreOpen(false);
    setUserMenuOpen(false);
    setNotifOpen(false);
    setSearchOpen(false);
  }, [currentPath]);

  useEffect(() => {
    const closeOnEscape = (event) => {
      if ((event.ctrlKey || event.metaKey) && String(event.key).toLowerCase() === 'k') {
        event.preventDefault();
        setSearchOpen(true);
        return;
      }
      if (event.key === 'Escape') {
        setMenuOpen(false);
        setMobileMoreOpen(false);
        setUserMenuOpen(false);
        setNotifOpen(false);
        setSearchOpen(false);
        menuButtonRef.current?.focus?.();
      }
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, []);

  useEffect(() => {
    if (!searchOpen) return undefined;
    const timer = setTimeout(() => {
      searchInputRef.current?.focus?.();
    }, 20);
    return () => clearTimeout(timer);
  }, [searchOpen]);

  useEffect(() => {
    if (onLoginRoute || status !== 'active' || !client) return undefined;
    let cancelled = false;
    (async () => {
      try {
        const role = profile?.role || 'viewer';
        const reads = [
          client
            .from('settings')
            .select('deployment_status, deployment_app_version, low_balance_amount')
            .eq('id', 1)
            .maybeSingle(),
          client
            .from('tickets')
            .select('id', { count: 'exact', head: true })
            .in('status', ['open', 'in_progress', 'waiting_customer']),
          client
            .from('v_followups_masked')
            .select('id', { count: 'exact', head: true })
            .in('status', ['scheduled', 'needs_review']),
          can(role, 'reviewCalls')
            ? client
                .from('v_calls_masked')
                .select('id', { count: 'exact', head: true })
                .eq('review_state', 'flagged')
            : Promise.resolve({ count: null, error: null }),
          role !== 'viewer'
            ? client.from('v_wallet').select('balance').maybeSingle()
            : Promise.resolve({ data: null, error: null }),
          can(role, 'readManagerAlerts')
            ? client
                .from('notifications')
                .select('id, kind, ref_id, body, sent, created_at')
                .order('created_at', { ascending: false })
                .limit(20)
            : Promise.resolve({ data: [], error: null }),
        ];
        const [settingsRes, ticketRes, followupRes, reviewRes, walletRes, notifRes] =
          await Promise.all(reads);
        if (cancelled) return;
        const settingsRow =
          settingsRes && !settingsRes.error && settingsRes.data ? settingsRes.data : null;
        setAgentInfo({
          available: Boolean(
            settingsRow && typeof settingsRow.deployment_status === 'string',
          ),
          status:
            settingsRow && typeof settingsRow.deployment_status === 'string'
              ? settingsRow.deployment_status
              : '',
          version:
            settingsRow && settingsRow.deployment_app_version !== undefined
              ? settingsRow.deployment_app_version
              : null,
        });
        setCounts({
          tickets: Number.isInteger(ticketRes?.count) ? ticketRes.count : null,
          followups: Number.isInteger(followupRes?.count) ? followupRes.count : null,
          review: Number.isInteger(reviewRes?.count) ? reviewRes.count : null,
        });
        const rawBalance = walletRes?.data?.balance;
        setWallet(
          rawBalance !== null && rawBalance !== undefined && Number.isFinite(Number(rawBalance))
            ? Number(rawBalance)
            : null,
        );
        const rawThreshold = settingsRow?.low_balance_amount;
        setWalletThreshold(
          rawThreshold !== null &&
            rawThreshold !== undefined &&
            Number.isFinite(Number(rawThreshold))
            ? Number(rawThreshold)
            : null,
        );
        setNotifications(Array.isArray(notifRes?.data) ? notifRes.data : []);
      } catch {
        if (cancelled) return;
        setAgentInfo({ available: false, status: '', version: null });
        setWallet(null);
        setWalletThreshold(null);
        setNotifications([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [client, status, profile?.role, onLoginRoute]);

  useEffect(() => {
    if (!searchOpen || status !== 'active' || !client) return undefined;
    const trimmed = searchQuery.trim();
    if (trimmed.length < 2) {
      setSearchResults({ contacts: [], tickets: [], calls: [], products: [], branches: [] });
      setSearchLoading(false);
      return undefined;
    }
    const seq = searchSeqRef.current + 1;
    searchSeqRef.current = seq;
    setSearchLoading(true);
    const safe = trimmed.replace(/[%_,()]/g, ' ').trim();
    if (!safe) {
      setSearchLoading(false);
      return undefined;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const numericMatch = trimmed.match(/^(?:T-)?(\d+)$/i);
        const numeric = numericMatch ? Number(numericMatch[1]) : null;
        const isCallId =
          /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(trimmed);
        const queries = [
          client
            .from('v_contacts_masked')
            .select('id, name, phone_e164')
            .or(`name.ilike.%${safe}%,phone_e164.ilike.%${safe}%`)
            .limit(5),
          numeric !== null
            ? client
                .from('tickets')
                .select('id, number, summary, status')
                .or(`summary.ilike.%${safe}%,number.eq.${numeric}`)
                .limit(5)
            : client
                .from('tickets')
                .select('id, number, summary, status')
                .or(`summary.ilike.%${safe}%,type.ilike.%${safe}%`)
                .limit(5),
          client
            .from('v_calls_masked')
            .select('id, started_at, intent, summary')
            .or(
              isCallId
                ? `summary.ilike.%${safe}%,intent.ilike.%${safe}%,id.eq.${trimmed}`
                : `summary.ilike.%${safe}%,intent.ilike.%${safe}%`,
            )
            .order('started_at', { ascending: false })
            .limit(5),
          client
            .from('catalog_items')
            .select('id, brand, series, category, price, price_unit')
            .or(`brand.ilike.%${safe}%,series.ilike.%${safe}%`)
            .limit(5),
          client.from('branches').select('id, name').ilike('name', `%${safe}%`).limit(5),
        ];
        const [contactsRes, ticketsRes, callsRes, productsRes, branchesRes] =
          await Promise.all(queries);
        if (cancelled || seq !== searchSeqRef.current) return;
        setSearchResults({
          contacts: Array.isArray(contactsRes?.data) ? contactsRes.data : [],
          tickets: Array.isArray(ticketsRes?.data) ? ticketsRes.data : [],
          calls: Array.isArray(callsRes?.data) ? callsRes.data : [],
          products: Array.isArray(productsRes?.data) ? productsRes.data : [],
          branches: Array.isArray(branchesRes?.data) ? branchesRes.data : [],
        });
        setSearchLoading(false);
      } catch {
        if (cancelled || seq !== searchSeqRef.current) return;
        setSearchResults({ contacts: [], tickets: [], calls: [], products: [], branches: [] });
        setSearchLoading(false);
      }
    }, 160);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [searchOpen, searchQuery, client, status]);

  if (onLoginRoute) {
    return children;
  }

  if (status !== 'active') {
    return (
      <div className="app-shell auth-gate">
        <main className="page">
          <div className="card card--pad">
            {configError ? (
              <p className="notice notice-error" role="alert">
                {configError}
              </p>
            ) : (
              <p role="status" aria-live="polite">
                Checking session…
              </p>
            )}
          </div>
        </main>
      </div>
    );
  }

  const displayName = (profile && profile.full_name) || 'Staff';
  const role = (profile && profile.role) || 'viewer';
  const roleLabel = ROLE_LABELS[role] || 'Staff';
  const roleText = role === 'viewer' ? 'Viewer · read-only' : role;
  const roleDisplayLabel = role === 'viewer' ? roleText : roleLabel;
  const navItems = isManagerOrAdmin(role)
    ? [...NAV_ITEMS, ...MANAGER_NAV_ITEMS]
    : NAV_ITEMS;
  const mobileNavItems = navItems.filter((item) => MOBILE_NAV_HREFS.includes(item.href));
  const pageTitle = navItems.find((item) => isActivePath(currentPath, item.href))?.label || 'Operations';

  const extraItems = [];
  if (can(role, 'reviewCalls') && !navItems.some((item) => item.href === '/review')) {
    extraItems.push({ href: '/review', label: 'Review queue' });
  }
  const allNavItems = [...navItems, ...extraItems];
  const sidebarGroups = NAV_GROUPS.map((group) => ({
    label: group.label,
    items: group.hrefs
      .map((href) => allNavItems.find((item) => item.href === href))
      .filter(Boolean),
  }));
  const currentItem =
    allNavItems.find((item) => isActivePath(currentPath, item.href)) || null;
  const displayTitle =
    currentPath === '/call'
      ? 'Conversation details'
      : currentPath === '/agent'
        ? 'AI receptionist'
        : currentItem
          ? DISPLAY_LABELS[currentItem.href] || pageTitle
          : DISPLAY_LABELS[currentPath] || 'Operations';
  const unreadCount = notifications.filter((item) => item && item.sent !== true).length;
  const visibleNotifications = notifications.filter((item) => {
    if (!item) return false;
    if (notifFilter === 'unread') return item.sent !== true;
    if (notifFilter === 'important') {
      return /urgent|failed|low|mismatch|complaint/i.test(
        `${item.kind || ''} ${item.body || ''}`,
      );
    }
    return true;
  });
  const badgeFor = (href) => {
    if (href === '/tickets' && Number.isInteger(counts.tickets)) return counts.tickets;
    if (href === '/followups' && Number.isInteger(counts.followups)) return counts.followups;
    if (href === '/review' && Number.isInteger(counts.review)) return counts.review;
    return null;
  };
  const agentDot =
    !agentInfo.available
      ? 'status-dot status-dot--muted'
      : agentInfo.status === 'active'
        ? 'status-dot'
        : agentInfo.status === 'paused'
          ? 'status-dot status-dot--warning'
          : 'status-dot status-dot--muted';
  const agentTitle = !agentInfo.available
    ? 'Status unavailable'
    : agentInfo.status === 'active'
      ? 'AI agent active'
      : agentInfo.status === 'paused'
        ? 'AI agent paused'
        : `AI agent ${agentInfo.status || 'status unavailable'}`;

  const walletIsLow =
    wallet !== null && walletThreshold !== null && Number.isFinite(walletThreshold)
      ? wallet <= walletThreshold
      : wallet !== null && wallet <= 0;

  const toggleGroup = (label) => {
    setCollapsedGroups((current) => ({ ...current, [label]: !current[label] }));
  };

  const closeMenu = () => {
    setMenuOpen(false);
    menuButtonRef.current?.focus?.();
  };

  const handleSignOut = async () => {
    await signOut();
    router.replace('/login');
  };

  const closeOverlays = () => {
    setSearchOpen(false);
    setNotifOpen(false);
    setUserMenuOpen(false);
    setMobileMoreOpen(false);
  };

  const searchHasResults =
    searchResults.contacts.length +
      searchResults.tickets.length +
      searchResults.calls.length +
      searchResults.products.length +
      searchResults.branches.length >
    0;

  return (
    <div className={collapsed ? 'app app-shell is-collapsed' : 'app app-shell'}>
      <a className="skip-link" href="#main-content">
        Skip to main content
      </a>
      <button
        type="button"
        className="drawer-scrim"
        data-open={menuOpen}
        aria-label="Close navigation"
        tabIndex={menuOpen ? 0 : -1}
        onClick={() => setMenuOpen(false)}
      />
      <aside
        ref={sidebarRef}
        className="sidebar app-sidebar"
        id="primary-navigation"
        data-open={menuOpen}
        aria-label="Main navigation"
      >
        <div className="sidebar__top">
          <Link className="brand-lockup brand" href="/" onClick={() => setMenuOpen(false)}>
            <span className="brand-mark" aria-hidden="true">
              <Icon name="audio-lines" size={17} />
            </span>
            <span className="brand-text">
              <span className="brand-name">CallDesk</span>
              <span className="brand-caption sr-only">
                Inbound operations · AI Inbound Call Dashboard
              </span>
            </span>
          </Link>
        </div>
        <nav className="sidebar__nav" aria-label="Primary">
          {sidebarGroups.map((group) => {
            const groupCollapsed = Boolean(collapsedGroups[group.label]);
            return (
              <div
                className={groupCollapsed ? 'nav-group is-collapsed' : 'nav-group'}
                key={group.label}
              >
                <button
                  type="button"
                  className="nav-group__label"
                  aria-expanded={!groupCollapsed}
                  onClick={() => toggleGroup(group.label)}
                >
                  <span>{group.label}</span>
                  <Icon name="chevron-down" size={12} />
                </button>
                {groupCollapsed
                  ? null
                  : group.items.map((item) => {
                      const active = isActivePath(currentPath, item.href);
                      const badge = badgeFor(item.href);
                      const showBadge = badge !== null && badge > 0;
                      return (
                        <Link
                          key={item.href}
                          href={item.href}
                          className={
                            active
                              ? 'nav-item nav-link nav-link-active is-active'
                              : 'nav-item nav-link'
                          }
                          aria-current={active ? 'page' : undefined}
                          title={DISPLAY_LABELS[item.href] || item.label}
                          onClick={() => setMenuOpen(false)}
                        >
                          <NavIcon name={item.label.toLowerCase()} />
                          <span className="nav-item__label">
                            {DISPLAY_LABELS[item.href] || item.label}
                          </span>
                          {showBadge ? (
                            <span className="nav-item__badge">{badge}</span>
                          ) : null}
                        </Link>
                      );
                    })}
              </div>
            );
          })}
        </nav>
        <div className="sidebar__bottom">
          {agentInfo.available && agentInfo.status === 'paused' ? (
            <Link className="sidebar__alert" href="/agent">
              <span className="status-dot status-dot--warning" aria-hidden="true" />
              <span>AI agent paused</span>
            </Link>
          ) : null}
          <button
            type="button"
            className="user-card"
            aria-haspopup="menu"
            aria-expanded={userMenuOpen}
            onClick={() => setUserMenuOpen((open) => !open)}
          >
            <span className="avatar avatar--sm" aria-hidden="true">
              {initialsFor(displayName)}
            </span>
            <span className="user-card__text">
              <b>{displayName}</b>
              <span>{roleDisplayLabel}</span>
            </span>
            <Icon name="chevrons-up-down" size={15} />
          </button>
          {userMenuOpen ? (
            <div className="menu-popover sidebar-menu" role="menu">
              <div className="menu-label">
                Signed in as {displayName}
              </div>
              <div className="menu-label" style={{ paddingTop: 0 }}>
                {roleDisplayLabel}
              </div>
              <div className="menu-sep" />
              {isManagerOrAdmin(role) ? (
                <Link className="menu-item" href="/settings" onClick={() => setUserMenuOpen(false)}>
                  <Icon name="settings" size={15} /> Settings
                </Link>
              ) : null}
              <Link className="menu-item" href="/setup" onClick={() => setUserMenuOpen(false)}>
                <Icon name="list-checks" size={15} /> Setup checklist
              </Link>
              <div className="menu-sep" />
              <button
                type="button"
                className="menu-item menu-item--danger"
                onClick={handleSignOut}
              >
                <Icon name="lock" size={15} /> Sign out
              </button>
            </div>
          ) : null}
        </div>
      </aside>
      <div className="main app-main">
        <header className="topbar app-topbar">
          <button
            type="button"
            className="icon-btn topbar__collapse"
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-pressed={collapsed}
            onClick={() => setCollapsed((value) => !value)}
          >
            <Icon name="menu" size={19} />
          </button>
          <button
            ref={menuButtonRef}
            type="button"
            className="icon-btn mobile-menu-button"
            aria-label="Open navigation menu"
            aria-expanded={menuOpen}
            aria-controls="primary-navigation"
            onClick={() => setMenuOpen(true)}
          >
            <Icon name="menu" size={20} />
          </button>
          <nav className="topbar__crumbs" aria-label="Breadcrumb">
            <span className="topbar__crumb-root">Workspace</span>
            <span className="topbar__crumb-sep" aria-hidden="true">
              /
            </span>
            <span className="topbar__crumb-current" aria-current="page">
              {displayTitle}
            </span>
          </nav>
          <span className="sr-only">
            AI Inbound Call Dashboard · Inbound operations · Times shown in IST
          </span>
          <div className="topbar__right">
            <button
              type="button"
              className="topbar__search"
              aria-label="Search calls, contacts, tickets"
              onClick={() => setSearchOpen(true)}
            >
              <Icon name="search" size={15} />
              <span>Search anything...</span>
              <span className="kbd">Ctrl K</span>
            </button>
            {role !== 'viewer' ? (
              <Link
                href="/credit"
                className={walletIsLow ? 'topbar__wallet is-low' : 'topbar__wallet'}
                title="Prepaid wallet balance"
              >
                <span className="topbar__wallet-label">Balance</span>
                <span className="numeric">{wallet !== null ? formatMoney(wallet) : '—'}</span>
              </Link>
            ) : null}
            <button
              type="button"
              className="icon-btn"
              aria-label={
                unreadCount > 0
                  ? `Notifications, ${unreadCount} unread`
                  : 'Notifications'
              }
              onClick={() => setNotifOpen(true)}
            >
              <Icon name="bell" size={17} />
              {unreadCount > 0 ? <span className="notif-dot" aria-hidden="true" /> : null}
            </button>
            <div className="relative">
              <button
                type="button"
                className="topbar__user"
                aria-label="Account menu"
                aria-haspopup="menu"
                aria-expanded={userMenuOpen}
                onClick={() => setUserMenuOpen((open) => !open)}
              >
                <span className="avatar avatar--sm" aria-hidden="true">
                  {initialsFor(displayName)}
                </span>
              </button>
              {userMenuOpen ? (
                <div className="menu-popover" role="menu">
                  <div className="menu-label">
                    Signed in as {displayName}
                  </div>
                  <div className="menu-label" style={{ paddingTop: 0 }}>
                    {roleDisplayLabel}
                  </div>
                  <div className="menu-sep" />
                  {isManagerOrAdmin(role) ? (
                    <Link
                      className="menu-item"
                      href="/settings"
                      onClick={() => setUserMenuOpen(false)}
                    >
                      <Icon name="settings" size={15} /> Settings
                    </Link>
                  ) : null}
                  <Link
                    className="menu-item"
                    href="/setup"
                    onClick={() => setUserMenuOpen(false)}
                  >
                    <Icon name="list-checks" size={15} /> Setup checklist
                  </Link>
                  <div className="menu-sep" />
                  <button
                    type="button"
                    className="menu-item menu-item--danger"
                    onClick={handleSignOut}
                  >
                    <Icon name="lock" size={15} /> Sign out
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        </header>
        <span className="sr-only" aria-live="polite">
          {displayTitle}
        </span>
        <div id="main-content" className="main-content" tabIndex={-1}>
          {children}
        </div>
      </div>

      <nav className="mobile-nav mobile-bottom-nav" aria-label="Primary mobile navigation">
        {mobileNavItems.map((item) => {
          const active = isActivePath(currentPath, item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={active ? 'nav-link nav-link-active is-active' : 'nav-link'}
              aria-current={active ? 'page' : undefined}
              onClick={() => setMenuOpen(false)}
            >
              <NavIcon name={item.label.toLowerCase()} />
              <span>{DISPLAY_LABELS[item.href] || item.label}</span>
            </Link>
          );
        })}
        <button
          type="button"
          className="mobile-nav-more"
          aria-haspopup="dialog"
          onClick={() => setMobileMoreOpen(true)}
        >
          <Icon name="menu" size={20} />
          <span>More</span>
        </button>
      </nav>

      {mobileMoreOpen ? (
        <div
          className="modal-backdrop"
          role="presentation"
          onClick={() => setMobileMoreOpen(false)}
        >
          <div
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-label="More sections"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="modal__head">
              <div>
                <h2 className="modal__title">More sections</h2>
                <div className="modal__sub">Every section of the workspace.</div>
              </div>
              <button
                type="button"
                className="icon-btn"
                aria-label="Close"
                onClick={() => setMobileMoreOpen(false)}
              >
                <Icon name="x" />
              </button>
            </div>
            <div className="modal__body more-sections">
              {sidebarGroups.map((group) =>
                group.items.length > 0 ? (
                  <section className="more-section" key={group.label}>
                    <p className="more-section__label">{group.label}</p>
                    <div className="more-grid">
                      {group.items.map((item) => {
                        const active = isActivePath(currentPath, item.href);
                        return (
                          <Link
                            key={item.href}
                            href={item.href}
                            className={active ? 'menu-item is-active' : 'menu-item'}
                            aria-current={active ? 'page' : undefined}
                            onClick={() => setMobileMoreOpen(false)}
                          >
                            <NavIcon name={item.label.toLowerCase()} />
                            <span>{DISPLAY_LABELS[item.href] || item.label}</span>
                          </Link>
                        );
                      })}
                    </div>
                  </section>
                ) : null,
              )}
              <section className="more-section">
                <p className="more-section__label">Setup</p>
                <div className="more-grid">
                  <Link
                    className="menu-item"
                    href="/setup"
                    onClick={() => setMobileMoreOpen(false)}
                  >
                    <Icon name="list-checks" size={16} />
                    <span>Setup checklist</span>
                  </Link>
                </div>
              </section>
            </div>
          </div>
        </div>
      ) : null}

      {searchOpen ? (
        <div
          className="modal-backdrop search-backdrop"
          role="presentation"
          onClick={() => setSearchOpen(false)}
        >
          <div
            className="search-modal"
            role="dialog"
            aria-modal="true"
            aria-label="Search everything"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="search-modal__top">
              <Icon name="search" size={18} />
              <input
                ref={searchInputRef}
                type="text"
                placeholder="Search everything..."
                aria-label="Search everything"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
              />
              <button
                type="button"
                className="kbd"
                onClick={() => setSearchOpen(false)}
                aria-label="Close search"
              >
                Esc
              </button>
            </div>
            <div className="search-modal__body">
              {searchLoading ? (
                <div className="search-group">
                  <div className="search-group__label">Searching…</div>
                  <div className="search-row">
                    <span className="skeleton" style={{ width: '100%', height: 18 }} />
                  </div>
                </div>
              ) : null}
              {!searchLoading && searchQuery.trim().length >= 2 && !searchHasResults ? (
                <div className="search-group">
                  <div className="search-group__label">
                    No matching calls, contacts, tickets, products or branches.
                  </div>
                </div>
              ) : null}
              {searchResults.contacts.length > 0 ? (
                <div className="search-group">
                  <div className="search-group__label">Contacts</div>
                  {searchResults.contacts.map((item) => (
                    <Link
                      key={item.id}
                      className="search-row"
                      href={`/contacts?id=${item.id}`}
                      onClick={() => setSearchOpen(false)}
                    >
                      <span className="search-row__ico">
                        <Icon name="user" size={15} />
                      </span>
                      <span className="search-row__main">
                        <span className="search-row__title">{item.name || 'Unnamed caller'}</span>
                        <span className="search-row__sub">{item.phone_e164 || '—'}</span>
                      </span>
                    </Link>
                  ))}
                </div>
              ) : null}
              {searchResults.tickets.length > 0 ? (
                <div className="search-group">
                  <div className="search-group__label">Tickets</div>
                  {searchResults.tickets.map((item) => (
                    <Link
                      key={item.id}
                      className="search-row"
                      href="/tickets"
                      onClick={() => setSearchOpen(false)}
                    >
                      <span className="search-row__ico">
                        <Icon name="tickets" size={15} />
                      </span>
                      <span className="search-row__main">
                        <span className="search-row__title">
                          T-{String(item.number ?? 0).padStart(4, '0')} ·{' '}
                          {item.summary || 'Ticket'}
                        </span>
                        <span className="search-row__sub">{item.status || 'Open'}</span>
                      </span>
                    </Link>
                  ))}
                </div>
              ) : null}
              {searchResults.calls.length > 0 ? (
                <div className="search-group">
                  <div className="search-group__label">Calls</div>
                  {searchResults.calls.map((item) => (
                    <Link
                      key={item.id}
                      className="search-row"
                      href={`/call?id=${item.id}`}
                      onClick={() => setSearchOpen(false)}
                    >
                      <span className="search-row__ico">
                        <Icon name="phone-incoming" size={15} />
                      </span>
                      <span className="search-row__main">
                        <span className="search-row__title">
                          {item.intent || 'Call'} · {item.summary || 'View call'}
                        </span>
                        <span className="search-row__sub">{formatIst(item.started_at)}</span>
                      </span>
                    </Link>
                  ))}
                </div>
              ) : null}
              {searchResults.products.length > 0 ? (
                <div className="search-group">
                  <div className="search-group__label">Products</div>
                  {searchResults.products.map((item) => (
                    <Link
                      key={item.id}
                      className="search-row"
                      href="/catalog"
                      onClick={() => setSearchOpen(false)}
                    >
                      <span className="search-row__ico">
                        <Icon name="package" size={15} />
                      </span>
                      <span className="search-row__main">
                        <span className="search-row__title">
                          {[item.brand, item.series].filter(Boolean).join(' / ') || 'Product'}
                        </span>
                        <span className="search-row__sub">
                          {item.price !== null && item.price !== undefined
                            ? `₹${item.price}${item.price_unit ? ` ${item.price_unit}` : ''}`
                            : 'Price not set'}
                        </span>
                      </span>
                    </Link>
                  ))}
                </div>
              ) : null}
              {searchResults.branches.length > 0 ? (
                <div className="search-group">
                  <div className="search-group__label">Branches</div>
                  {searchResults.branches.map((item) => (
                    <Link
                      key={item.id}
                      className="search-row"
                      href="/branches"
                      onClick={() => setSearchOpen(false)}
                    >
                      <span className="search-row__ico">
                        <Icon name="store" size={15} />
                      </span>
                      <span className="search-row__main">
                        <span className="search-row__title">{item.name || 'Branch'}</span>
                      </span>
                    </Link>
                  ))}
                </div>
              ) : null}
              {searchQuery.trim().length < 2 ? (
                <div className="search-group">
                  <div className="search-group__label">Go to</div>
                  {allNavItems.map((item) => (
                    <Link
                      key={item.href}
                      className="search-row"
                      href={item.href}
                      onClick={() => setSearchOpen(false)}
                    >
                      <span className="search-row__ico">
                        <NavIcon name={item.label.toLowerCase()} />
                      </span>
                      <span className="search-row__main">
                        <span className="search-row__title">
                          {DISPLAY_LABELS[item.href] || item.label}
                        </span>
                      </span>
                    </Link>
                  ))}
                </div>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      {notifOpen ? (
        <div
          className="drawer-backdrop"
          role="presentation"
          onClick={() => setNotifOpen(false)}
        >
          <aside
            className="drawer drawer--narrow"
            role="dialog"
            aria-modal="true"
            aria-label="Notifications"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="drawer__head">
              <div>
                <h2 className="drawer__title">Notifications</h2>
                <div className="drawer__sub">
                  {unreadCount > 0 ? `${unreadCount} unread` : 'You are up to date'}
                </div>
              </div>
              <button
                type="button"
                className="icon-btn"
                aria-label="Close"
                onClick={() => setNotifOpen(false)}
              >
                <Icon name="x" />
              </button>
            </div>
            <div className="drawer__body">
              <div className="tabs-row">
                {[
                  ['all', 'All'],
                  ['unread', 'Unread'],
                  ['important', 'Important'],
                ].map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    className={notifFilter === key ? 'tab-btn is-active' : 'tab-btn'}
                    aria-pressed={notifFilter === key}
                    onClick={() => setNotifFilter(key)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {visibleNotifications.length === 0 ? (
                <div className="empty-state">
                  <div className="empty-state__icon">
                    <Icon name="bell" size={20} />
                  </div>
                  <div className="empty-state__title">No notifications</div>
                  <p className="empty-state__text">
                    Alerts that need your attention will appear here.
                  </p>
                </div>
              ) : (
                <div className="notification-list">
                  {visibleNotifications.map((item) => (
                    <Link
                      className="notification-row"
                      key={item.id}
                      href={notificationHref(item.kind)}
                      onClick={() => setNotifOpen(false)}
                    >
                      <span className="icon-box" aria-hidden="true">
                        <Icon name={notificationIcon(item.kind)} size={17} />
                      </span>
                      <span className="notification-row__body">
                        <b>
                          {item.sent === true ? '' : <span className="notification-unread" aria-hidden="true" />}
                          {item.kind ? humaniseLabel(item.kind) : 'Notification'}
                        </b>
                        <span>{item.body || 'No details provided.'}</span>
                        <small>{formatIst(item.created_at)}</small>
                      </span>
                      <Icon name="chevron-right" size={15} className="chevron" />
                    </Link>
                  ))}
                </div>
              )}
            </div>
            <div className="drawer__foot">
              <button
                type="button"
                className="btn btn--block"
                onClick={() => setNotifOpen(false)}
              >
                Close
              </button>
            </div>
          </aside>
        </div>
      ) : null}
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
