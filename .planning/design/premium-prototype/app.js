/* CallDesk — Quiet Intelligence prototype (design-only; synthetic data; no network). */
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = (n) => '₹' + Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  /* ---------- Icons (Lucide-style outline) ---------- */
  const ICONS = {
    'layout-dashboard': '<rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/>',
    'phone-incoming': '<polyline points="16 2 16 8 22 8"/><line x1="23" y1="1" x2="16" y2="8"/><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.8 19.8 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.9.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z"/>',
    tickets: '<path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2z"/><path d="M13 5v2M13 17v2M13 11v2"/>',
    'calendar-clock': '<path d="M21 7.5V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h3.5"/><path d="M16 2v4M8 2v4M3 10h5"/><circle cx="16" cy="16" r="6"/><path d="M16 14v2l1 1"/>',
    users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
    'list-checks': '<path d="M3 6h11M3 12h11M3 18h11"/><path d="M17 6l2 2 4-4"/><path d="M17 14l2 2 4-4"/>',
    chart: '<path d="M3 3v18h18"/><path d="M7 16l4-6 4 4 5-8"/>',
    package: '<path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><path d="M3.3 7L12 12l8.7-5M12 22V12"/>',
    store: '<path d="M3 9l1.5-5h15L21 9"/><path d="M4 9v11h16V9"/><path d="M9 20v-6h6v6"/><path d="M3 9h18"/>',
    'audio-lines': '<path d="M2 10v4M6 6v12M10 3v18M14 8v8M18 5v14M22 10v4"/>',
    contact: '<path d="M16 2v2M8 2v2M3 8h18"/><rect x="3" y="4" width="18" height="18" rx="2"/><circle cx="12" cy="12" r="3"/><path d="M7 20c.8-2 2.7-3 5-3s4.2 1 5 3"/>',
    wallet: '<path d="M20 12V8a2 2 0 0 0-2-2H5a2 2 0 0 0 0 4h15a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2"/><path d="M16 14h2"/>',
    settings: '<path d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.88l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06A1.7 1.7 0 0 0 15 19.4a1.7 1.7 0 0 0-1 .6 1.7 1.7 0 0 0-.4 1.1V21a2 2 0 1 1-4 0v-.09A1.7 1.7 0 0 0 8.6 19.4a1.7 1.7 0 0 0-1.88.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-.6-1 1.7 1.7 0 0 0-1.1-.4H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.6 8.6a1.7 1.7 0 0 0-.34-1.88l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1-.6 1.7 1.7 0 0 0 .4-1.1V3a2 2 0 1 1 4 0v.09A1.7 1.7 0 0 0 15.4 4.6a1.7 1.7 0 0 0 1.88-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 19.4 9c.14.38.35.72.6 1 .3.26.7.4 1.1.4H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51.6z"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>',
    bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 7 3 9H3c0-2 3-2 3-9"/><path d="M10.3 21a2 2 0 0 0 3.4 0"/>',
    'chevron-down': '<path d="M6 9l6 6 6-6"/>',
    'chevron-right': '<path d="M9 6l6 6-6 6"/>',
    menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    refresh: '<path d="M21 12a9 9 0 1 1-3-6.7"/><path d="M21 4v5h-5"/>',
    phone: '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.8 19.8 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.9.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 6.5"/>',
    'alert-triangle': '<path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17.5h.01"/>',
    play: '<path d="M7 4.5l12 7.5-12 7.5z" fill="currentColor" stroke="none"/>',
    volume: '<path d="M11 5L6 9H2v6h4l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.5a9 9 0 0 1 0 13"/>',
    archive: '<rect x="3" y="4" width="18" height="5" rx="1"/><path d="M5 9v11h14V9"/><path d="M10 13h4"/>',
    more: '<circle cx="5" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.4" fill="currentColor" stroke="none"/>',
    download: '<path d="M12 3v12M7 10l5 5 5-5M4 21h16"/>',
    upload: '<path d="M12 16V4M7 9l5-5 5 5M4 21h16"/>',
    filter: '<path d="M3 5h18l-7 8v5l-4 2v-7z"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
    columns: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16M15 4v16"/>',
    note: '<path d="M4 4h16v12l-4 4H4z"/><path d="M8 9h8M8 13h5"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>',
    'arrow-right': '<path d="M5 12h14M13 6l6 6-6 6"/>',
    shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
    sliders: '<path d="M4 6h10M18 6h2M4 12h2M10 12h10M4 18h10M18 18h2"/><circle cx="16" cy="6" r="2"/><circle cx="8" cy="12" r="2"/><circle cx="16" cy="18" r="2"/>',
    file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h6"/>',
    star: '<path d="M12 3l2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.8 6.6 19.7l1.1-6.1L3.2 9.4l6.1-.8z"/>',
    lock: '<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c.8-4 3.5-6 8-6s7.2 2 8 6"/>',
    edit: '<path d="M4 20h4l11-11-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
    'trending-up': '<path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/>',
    copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/>',
  };
  function icon(name, size = 18, cls = '') {
    return `<svg class="icon ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ICONS.info}</svg>`;
  }

  /* ---------- Data (synthetic; shaped to backend) ---------- */
  const ROLES = {
    admin: { label: 'Administrator', user: 'Anand Rao', initials: 'AR' },
    manager: { label: 'Manager', user: 'Anand Rao', initials: 'AR' },
    agent: { label: 'Staff', user: 'Priya N', initials: 'PN' },
    viewer: { label: 'Viewer', user: 'Madhuri V', initials: 'MV' },
  };
  const state = {
    route: 'today', id: null, role: 'admin', collapsed: false,
    overlay: null, overlayId: null, menu: null,
    ticketView: 'list', ticketTab: 'all', ticketId: null,
    callTab: 'all', callFilters: [], callQuery: '',
    followTab: 'today', reviewId: 'C-1044',
    catalogTab: 'all', publishStep: 1,
    agentTab: 'overview', staffTab: 'directory',
    reportTab: 'overview', settingsTab: 'general',
    searchQuery: '', toastTimer: null, modal: null,
  };

  const todayMetrics = [
    { key: 'calls', label: 'Inbound calls', value: '128', sub: '12 more than yesterday so far', icon: 'phone-incoming', href: '#/calls' },
    { key: 'estimates', label: 'Estimates waiting', value: '12', sub: '4 unassigned', icon: 'file', href: '#/tickets' },
    { key: 'callbacks', label: 'Callbacks due', value: '6', sub: '2 need a time', icon: 'calendar-clock', href: '#/followups' },
    { key: 'visits', label: 'Planned visits', value: '8', sub: 'Across 3 branches', icon: 'store', href: '#/today' },
  ];
  const attentionItems = [
    { id: 'T-1042', type: 'complaint', icon: 'alert-triangle', title: 'Delivery complaint', customer: 'Ravi Kumar', meta: 'T-1042 · Urgent', time: '12 min ago', priority: 'Urgent', badge: 'red' },
    { id: 'T-1041', type: 'estimate', icon: 'file', title: 'House electrical estimate', customer: 'Suresh Rao · Madhurawada', meta: 'T-1041 · High', time: '25 min ago', priority: 'High', badge: 'amber' },
    { id: 'T-1040', type: 'estimate', icon: 'file', title: 'Plumbing material estimate', customer: 'Kiran Kumar · Outside Vizag', meta: 'T-1040 · High', time: '40 min ago', priority: 'High', badge: 'amber' },
    { id: 'T-1039', type: 'product', icon: 'package', title: 'Confirm Finolex wire price', customer: 'Anil Sharma · Unassigned', meta: 'T-1039 · Normal', time: '1 hr ago', priority: 'Normal', badge: 'neutral' },
    { id: 'T-1038', type: 'complaint', icon: 'alert-triangle', title: 'Damaged switch box', customer: 'Meghana · Head office', meta: 'T-1038 · Urgent', time: '1 hr ago', priority: 'Urgent', badge: 'red' },
  ];
  const callbacks = [
    { time: '10:30 AM', name: 'Ravi Kumar', reason: 'Switch price confirmation', phone: '+91 98765 43210' },
    { time: '11:00 AM', name: 'Suresh Rao', reason: 'Construction estimate', phone: '+91 98490 55120' },
    { time: '3:30 PM', name: 'Sana', reason: 'Switch prices for a new flat', phone: '+91 98220 44110' },
    { time: 'Needs a time', name: 'Kiran Kumar', reason: '“Call me in the evening”', phone: '+91 97000 14420', needsTime: true },
  ];
  const recentCalls = [
    { id: 'C-1050', customer: 'Ravi Kumar', enquiry: 'House estimate', outcome: 'Ticket created', time: '10:42 AM', duration: '03:42' },
    { id: 'C-1049', customer: 'Anil Sharma', enquiry: 'Switch prices', outcome: 'Info given', time: '10:38 AM', duration: '01:20' },
    { id: 'C-1048', customer: 'Kiran Rao', enquiry: 'Branch address', outcome: 'Info given', time: '10:31 AM', duration: '00:54' },
    { id: 'C-1047', customer: 'Suresh', enquiry: 'Lighting', outcome: 'Visit planned', time: '10:25 AM', duration: '02:10' },
    { id: 'C-1046', customer: 'Unknown caller', enquiry: '—', outcome: 'Abandoned', time: '10:21 AM', duration: '00:06' },
  ];
  const visits = [
    { branch: 'Lighting branch', name: 'Ravi Kumar', time: '“Today around 4 PM”' },
    { branch: 'Head office', name: 'Anil Sharma', time: '“After lunch”' },
    { branch: 'Jaguar exclusive store', name: 'Kiran', time: 'Time not specified' },
  ];
  const tickets = [
    { id: 'T-1042', customer: 'Ravi Kumar', phone: '+91 98765 43210', type: 'Estimate request', title: 'House electrical estimate', priority: 'Urgent', status: 'Open', owner: 'Unassigned', due: 'Due today 12:30 PM', summary: 'Customer requested electrical goods for a new house in Madhurawada and asked for a cost estimate.', site: 'Madhurawada', inVizag: 'Yes', estimate: 'Yes', requirements: 'Electrical wiring and switches for two floors. 12 boxes of switches, Finolex wire coils.', call: 'C-1050' },
    { id: 'T-1041', customer: 'Suresh Rao', phone: '+91 98490 55120', type: 'Estimate request', title: 'House electrical estimate', priority: 'High', status: 'Open', owner: 'Unassigned', due: 'Due today 2:00 PM', summary: 'New flat wiring estimate requested; wants Legrand switches and Finolex wires.', site: 'Madhurawada', inVizag: 'Yes', estimate: 'Yes', requirements: 'Wiring for a 2 BHK flat, Legrand Myrius switches, Finolex Gold wire.', call: 'C-1045' },
    { id: 'T-1040', customer: 'Kiran Kumar', phone: '+91 97000 14420', type: 'Estimate request', title: 'Plumbing material estimate', priority: 'High', status: 'Open', owner: 'Priya N', due: 'Due tomorrow', summary: 'Site is outside Vizag; caller asked for a plumbing material estimate.', site: 'Rajahmundry (outside Vizag)', inVizag: 'No', estimate: 'Yes', requirements: 'Plumbing material for a new house; wants a callback with estimate.', call: 'C-1044' },
    { id: 'T-1039', customer: 'Anil Sharma', phone: '+91 98220 44110', type: 'Product follow-up', title: 'Confirm Finolex wire price', priority: 'Normal', status: 'In progress', owner: 'Priya N', due: 'Due today 5:00 PM', summary: 'Caller asked for the price of a 90 m Finolex Gold wire coil.', site: 'Head office', inVizag: 'Yes', estimate: 'No', requirements: 'Finolex Gold wire, 90 m coil.', call: 'C-1043' },
    { id: 'T-1038', customer: 'Meghana', phone: '+91 99590 30021', type: 'Complaint', title: 'Damaged switch box', priority: 'Urgent', status: 'In progress', owner: 'Priya N', due: 'Overdue 1 hr', summary: 'Switch box delivered with a cracked faceplate; caller wants a replacement.', site: 'Head office', inVizag: 'Yes', estimate: 'No', requirements: 'Replacement for a damaged switch box.', call: 'C-1042' },
    { id: 'T-1037', customer: 'Lakshmi P', phone: '+91 98480 55221', type: 'Estimate request', title: '2 BHK estimate', priority: 'Normal', status: 'Waiting for customer', owner: 'Kiran', due: '—', summary: 'Estimate shared; waiting for the customer to confirm the switch series.', site: 'MVP Colony', inVizag: 'Yes', estimate: 'Yes', requirements: '2 BHK wiring and switches.', call: 'C-1031' },
    { id: 'T-1036', customer: 'Rajesh', phone: '+91 98660 41270', type: 'Complaint', title: 'Wire coil colour mismatch', priority: 'High', status: 'Resolved', owner: 'Priya N', due: '—', summary: 'Finolex wire coil delivered in a different colour; resolved with exchange.', site: 'Lighting branch', inVizag: 'Yes', estimate: 'No', requirements: 'Exchange wire coil.', call: 'C-1030' },
  ];
  const calls = [
    { id: 'C-1050', customer: 'Ravi Kumar', phone: '+91 98765 43210', intent: 'House construction', outcome: 'Ticket created', duration: '03:42', time: '10:42 AM', review: 'Price mismatch', lang: 'Telugu', sentiment: 'Neutral', ticket: 'T-1042', brand: 'Legrand', category: 'Switches', site: 'In Vizag', direction: 'Inbound', flagged: true },
    { id: 'C-1049', customer: 'Anil Sharma', phone: '+91 98220 44110', intent: 'Switch prices', outcome: 'Info given', duration: '01:20', time: '10:38 AM', review: '', lang: 'Telugu & English', sentiment: 'Positive', ticket: '—', brand: 'Anchor', category: 'Switches', site: 'In Vizag', direction: 'Inbound', flagged: false },
    { id: 'C-1048', customer: 'Kiran Rao', phone: '+91 98660 10042', intent: 'Branch & directions', outcome: 'Info given', duration: '00:54', time: '10:31 AM', review: '', lang: 'Telugu', sentiment: 'Neutral', ticket: '—', brand: '—', category: 'Branch', site: 'In Vizag', direction: 'Inbound', flagged: false },
    { id: 'C-1047', customer: 'Suresh', phone: '+91 98490 55120', intent: 'Lighting & fans', outcome: 'Visit planned', duration: '02:10', time: '10:25 AM', review: '', lang: 'Telugu & English', sentiment: 'Positive', ticket: '—', brand: 'Wipro', category: 'Lighting', site: 'In Vizag', direction: 'Inbound', flagged: false },
    { id: 'C-1046', customer: 'Unknown caller', phone: 'Number withheld', intent: '—', outcome: 'Abandoned', duration: '00:06', time: '10:21 AM', review: 'Missing details', lang: 'Unknown', sentiment: 'Neutral', ticket: '—', brand: '—', category: '—', site: 'Unknown', direction: 'Inbound', flagged: false },
    { id: 'C-1045', customer: 'Suresh Rao', phone: '+91 98490 55120', intent: 'House construction', outcome: 'Ticket created', duration: '04:12', time: '10:18 AM', review: '', lang: 'Telugu', sentiment: 'Neutral', ticket: 'T-1041', brand: 'Legrand', category: 'Switches', site: 'In Vizag', direction: 'Inbound', flagged: false },
    { id: 'C-1044', customer: 'Kiran Kumar', phone: '+91 97000 14420', intent: 'House construction', outcome: 'Ticket created', duration: '03:05', time: '10:10 AM', review: 'Outside Vizag', lang: 'Telugu & English', sentiment: 'Neutral', ticket: 'T-1040', brand: 'Finolex', category: 'Wires', site: 'Outside Vizag', direction: 'Inbound', flagged: false },
    { id: 'C-1043', customer: 'Anil Sharma', phone: '+91 98220 44110', intent: 'Wire prices', outcome: 'Ticket created', duration: '01:48', time: '10:02 AM', review: '', lang: 'English', sentiment: 'Neutral', ticket: 'T-1039', brand: 'Finolex', category: 'Wires', site: 'In Vizag', direction: 'Inbound', flagged: false },
    { id: 'C-1042', customer: 'Meghana', phone: '+91 99590 30021', intent: 'Complaint', outcome: 'Ticket created', duration: '02:30', time: '09:55 AM', review: 'Complaint', lang: 'Telugu', sentiment: 'Negative', ticket: 'T-1038', brand: 'Anchor', category: 'Switches', site: 'In Vizag', direction: 'Inbound', flagged: true },
    { id: 'C-1041', customer: 'Priya', phone: '+91 98490 55120', intent: 'Product availability', outcome: 'Info given', duration: '01:05', time: '09:48 AM', review: '', lang: 'English', sentiment: 'Neutral', ticket: '—', brand: 'Jaguar', category: 'Sanitary', site: 'In Vizag', direction: 'Inbound', flagged: false },
  ];
  const contacts = [
    { id: 'k_ravi', name: 'Ravi Kumar', phone: '+91 98765 43210', score: 85, band: 'Hot', latest: 'House estimate', calls: 5, openTickets: 1, last: '12 min ago', tags: ['Estimate', 'Hot'], language: 'Telugu', blocked: false, doNotCall: false },
    { id: 'k_suresh', name: 'Suresh Rao', phone: '+91 98490 55120', score: 78, band: 'Hot', latest: 'House estimate', calls: 3, openTickets: 1, last: '25 min ago', tags: ['Estimate', 'Visit planned'], language: 'Telugu', blocked: false, doNotCall: false },
    { id: 'k_kiran', name: 'Kiran Kumar', phone: '+91 97000 14420', score: 72, band: 'Hot', latest: 'Plumbing estimate', calls: 2, openTickets: 1, last: '40 min ago', tags: ['Outside Vizag'], language: 'Telugu', blocked: false, doNotCall: false },
    { id: 'k_anil', name: 'Anil Sharma', phone: '+91 98220 44110', score: 55, band: 'Warm', latest: 'Wire price', calls: 4, openTickets: 1, last: '1 hr ago', tags: ['Product'], language: 'English', blocked: false, doNotCall: false },
    { id: 'k_meghana', name: 'Meghana', phone: '+91 99590 30021', score: 42, band: 'Warm', latest: 'Complaint', calls: 2, openTickets: 1, last: '1 hr ago', tags: ['Complaint'], language: 'Telugu', blocked: false, doNotCall: false },
    { id: 'k_sana', name: 'Sana', phone: '+91 98220 44110', score: 60, band: 'Warm', latest: 'Switch prices', calls: 1, openTickets: 0, last: '3 hr ago', tags: ['Callback'], language: 'Telugu & English', blocked: false, doNotCall: false },
    { id: 'k_vip', name: 'Farhan', phone: '+91 98480 55221', score: 82, band: 'Hot', latest: 'Jaguar products', calls: 9, openTickets: 0, last: 'Yesterday', tags: ['VIP'], language: 'English', blocked: false, doNotCall: false },
    { id: 'k_blocked', name: 'Unknown caller', phone: 'Number withheld', score: 0, band: 'Closed', latest: '—', calls: 1, openTickets: 0, last: 'Yesterday', tags: ['Blocked'], language: 'Unknown', blocked: true, doNotCall: true },
  ];
  const followups = [
    { id: 'F-201', time: '10:30 AM', name: 'Ravi Kumar', reason: 'Estimate follow-up', requested: '“Call me in the morning”', mode: 'Manual', status: 'Due now', ticket: 'T-1042', attempts: 0, assigned: 'Priya N' },
    { id: 'F-202', time: '11:00 AM', name: 'Kiran Rao', reason: 'Product confirmation', requested: '“After 11”', mode: 'Automatic', status: 'Scheduled', ticket: '—', attempts: 1, assigned: 'Unassigned' },
    { id: 'F-203', time: '3:30 PM', name: 'Suresh', reason: 'Switch enquiry', requested: '“After lunch”', mode: 'Manual', status: 'Later today', ticket: 'T-1041', attempts: 0, assigned: 'Priya N' },
    { id: 'F-204', time: 'Needs a time', name: 'Naveen', reason: 'Wire prices', requested: '“Call me in the evening”', mode: 'Manual', status: 'Needs a time', ticket: '—', attempts: 0, assigned: 'Unassigned' },
    { id: 'F-205', time: 'Tomorrow 10:00 AM', name: 'Shanti', reason: 'Estimate follow-up', requested: '“Tomorrow morning”', mode: 'Manual', status: 'Upcoming', ticket: '—', attempts: 0, assigned: 'Swarna L' },
  ];
  const reviews = [
    { callId: 'C-1050', customer: 'Ravi Kumar', reason: 'Price mismatch', detail: 'The quoted price differs from the price published for this call.', time: '10:42 AM', severity: 'High' },
    { callId: 'C-1042', customer: 'Meghana', reason: 'Negative sentiment', detail: 'The caller reported a damaged switch box and sounded frustrated.', time: '09:55 AM', severity: 'High' },
    { callId: 'C-1046', customer: 'Unknown caller', reason: 'Missing details', detail: 'The call ended before the agent could capture a request.', time: '10:21 AM', severity: 'Normal' },
    { callId: 'C-1044', customer: 'Kiran Kumar', reason: 'Outside Vizag', detail: 'The site is outside Vizag; staff must decide how to follow up.', time: '10:10 AM', severity: 'Normal' },
  ];
  const catalog = [
    { id: 'p1', brand: 'Legrand', series: 'Allzy', category: 'Switches', price: 23, unit: 'Not set', status: 'Needs confirmation', approx: false, notes: '' },
    { id: 'p2', brand: 'Legrand', series: 'Mylinc', category: 'Switches', price: 36, unit: 'Not set', status: 'Needs confirmation', approx: false, notes: '' },
    { id: 'p3', brand: 'Legrand', series: 'Myrius', category: 'Switches', price: 165, unit: 'per module', status: 'Confirmed', approx: false, notes: 'Recommended for new flats' },
    { id: 'p4', brand: 'Anchor', series: 'Roma Urban', category: 'Switches', price: 150, unit: 'per module', status: 'Confirmed', approx: false, notes: '' },
    { id: 'p5', brand: 'Schneider', series: 'Zencelo', category: 'Switches', price: 220, unit: 'Not set', status: 'Needs confirmation', approx: true, notes: 'Approximate price' },
    { id: 'p6', brand: 'Finolex', series: 'Gold', category: 'Wires', price: 0, unit: '—', status: 'Needs confirmation', approx: false, notes: 'Coils 90 / 180 / 300 m; recommended' },
    { id: 'p7', brand: 'Polycab', series: 'Etira', category: 'Wires', price: 0, unit: '—', status: 'Needs confirmation', approx: false, notes: 'Coils 90 / 180 m' },
    { id: 'p8', brand: 'Panasonic', series: '—', category: 'Switches', price: null, unit: '—', status: 'Not quoted', approx: false, notes: 'Series and price not written' },
  ];
  const branches = [
    { id: 'b1', name: 'Head office', type: 'Head office', sells: 'Electrical goods', phone: 'Not provided', address: 'Not provided', landmark: 'Not provided', hours: 'Not configured', status: 'Needs confirmation' },
    { id: 'b2', name: 'Lighting branch', type: 'Branch', sells: 'Lighting', phone: 'Requires verification', address: 'Not provided', landmark: 'Opposite head office', hours: 'Not configured', status: 'Needs confirmation' },
    { id: 'b3', name: 'Sanitary & plumbing', type: 'Branch', sells: 'Sanitary, plumbing, fans and appliances', phone: 'Requires verification', address: 'Not provided', landmark: 'Opposite head office', hours: 'Not configured', status: 'Needs confirmation' },
    { id: 'b4', name: 'Jaguar exclusive store', type: 'Exclusive store', sells: 'Jaguar products', phone: 'Requires verification', address: 'Not provided', landmark: 'Beside HDFC Bank', hours: 'Not configured', status: 'Needs confirmation' },
  ];
  const staff = [
    { name: 'Priya N', department: 'Sales', phone: '+91 90000 00021', days: 'Mon–Sat', hours: 'Configured', priority: 1, active: true },
    { name: 'Kiran', department: 'Support', phone: '+91 90000 00022', days: 'Mon–Fri', hours: 'Configured', priority: 2, active: true },
    { name: 'Swarna L', department: 'Sales', phone: '+91 90000 00023', days: 'Mon–Sat', hours: 'Configured', priority: 3, active: true },
  ];
  const transactions = [
    { date: '17 Dec', desc: 'Inbound call · C-1050', ref: 'C-1050', amount: -6.0, balance: 4850.0, type: 'charge' },
    { date: '17 Dec', desc: 'Wallet top-up · REF-104', ref: 'REF-104', amount: 5000.0, balance: 4856.0, type: 'topup' },
    { date: '16 Dec', desc: 'Inbound call · C-1044', ref: 'C-1044', amount: -6.0, balance: 150.0, type: 'charge' },
    { date: '15 Dec', desc: 'Wallet top-up · REF-103', ref: 'REF-103', amount: 5000.0, balance: 156.0, type: 'topup' },
  ];
  const hourly = [8, 14, 22, 31, 44, 38, 29, 25, 33, 41, 36, 22, 12];
  const hourLabels = ['8a', '9a', '10a', '11a', '12p', '1p', '2p', '3p', '4p', '5p', '6p', '7p', '8p'];

  /* ---------- Shell ---------- */
  const NAV = [
    { label: 'Workspace', items: [
      ['today', 'Today', 'layout-dashboard', ''],
      ['calls', 'Calls', 'phone-incoming', ''],
      ['tickets', 'Tickets', 'tickets', '12'],
      ['followups', 'Follow-ups', 'calendar-clock', '6'],
      ['contacts', 'Contacts', 'users', ''],
    ] },
    { label: 'Intelligence', items: [
      ['review', 'Review queue', 'list-checks', '4'],
      ['reports', 'Reports', 'chart', ''],
    ] },
    { label: 'Knowledge', items: [
      ['catalog', 'Product catalog', 'package', ''],
      ['branches', 'Branches', 'store', ''],
    ] },
    { label: 'Management', items: [
      ['agent', 'AI agent', 'audio-lines', ''],
      ['staff', 'Staff & hours', 'contact', ''],
      ['billing', 'Billing', 'wallet', ''],
      ['settings', 'Settings', 'settings', ''],
    ] },
  ];
  const routeBase = (r) => (r || state.route).split('/')[0];

  function sidebarHTML() {
    const base = routeBase();
    const role = ROLES[state.role];
    return `<aside class="sidebar" aria-label="Main navigation">
      <div class="sidebar__top">
        <span class="brand-mark">${icon('audio-lines', 18)}</span>
        <div class="brand-text"><div class="brand-name">CallDesk</div></div>
      </div>
      <nav class="sidebar__nav">${NAV.map((g) => `<div class="nav-group"><div class="nav-group__label">${esc(g.label)}</div>${g.items.map(([key, label, ico, badge]) => `<a class="nav-item ${base === key ? 'is-active' : ''}" href="#/${key}" aria-current="${base === key ? 'page' : 'false'}">${icon(ico, 18)}<span class="nav-item__label">${esc(label)}</span>${badge ? `<span class="nav-item__badge">${esc(badge)}</span>` : ''}</a>`).join('')}</div>`).join('')}</nav>
      <div class="sidebar__bottom">
        <div class="agent-status"><span class="status-dot"></span><span class="agent-status__text"><b>AI agent active</b><small>Version 12</small></span></div>
        <button class="user-card" type="button" data-action="toggle-user-menu">${avatar(role.initials, '')}<span class="user-card__text"><b>${esc(role.user)}</b><span>${esc(role.label)}</span></span>${icon('chevron-down', 14)}</button>
      </div>
    </aside>`;
  }
  function avatar(initials, cls) { return `<span class="avatar ${cls}">${esc(initials)}</span>`; }
  function topbarHTML() {
    const role = ROLES[state.role];
    return `<header class="topbar">
      <button class="icon-btn topbar__collapse" type="button" data-action="toggle-sidebar" aria-label="Collapse sidebar">${icon('menu', 20)}</button>
      <button class="topbar__search" type="button" data-action="open-search" aria-label="Search calls, contacts, tickets">${icon('search', 16)}<span>Search calls, contacts, tickets...</span><span class="kbd">Ctrl K</span></button>
      <div class="topbar__right">
        ${state.role !== 'viewer' ? `<span class="topbar__wallet">${icon('wallet', 15)} ₹4,850.00</span>` : ''}
        <button class="icon-btn" type="button" data-action="open-notifications" aria-label="Notifications, 3 unread">${icon('bell', 18)}<span class="notif-dot"></span></button>
        <button class="topbar__user" type="button" data-action="toggle-user-menu" aria-label="Account menu">${avatar(role.initials, 'avatar--sm')}${icon('chevron-down', 14)}</button>
      </div>
    </header>`;
  }
  function userMenuHTML() {
    if (state.menu !== 'user') return '';
    const role = ROLES[state.role];
    return `<div class="menu-popover" role="menu" style="right:16px;top:60px;position:fixed">
      <div class="menu-label">${esc(role.user)} · ${esc(role.label)}</div>
      <div class="menu-label" style="padding-top:2px">Preview as</div>
      ${Object.entries(ROLES).map(([k, v]) => `<button class="menu-item" type="button" data-action="set-role" data-role="${k}">${state.role === k ? icon('check', 14) : '<span style="width:14px"></span>'}${esc(v.label)}</button>`).join('')}
      <div class="menu-sep"></div>
      <a class="menu-item" href="#/settings">${icon('settings', 15)} Settings</a>
      <a class="menu-item" href="#/login">${icon('lock', 15)} Sign out</a>
    </div>`;
  }
  function mobileNavHTML() {
    const base = routeBase();
    const items = [['today', 'Today', 'layout-dashboard'], ['calls', 'Calls', 'phone-incoming'], ['tickets', 'Tickets', 'tickets'], ['followups', 'Follow-ups', 'calendar-clock'], ['more', 'More', 'menu']];
    return `<nav class="mobile-nav" aria-label="Main navigation on phone">${items.map(([key, label, ico]) => key === 'more' ? `<button type="button" data-action="open-more">${icon(ico, 20)}<span>${label}</span></button>` : `<a class="${base === key ? 'is-active' : ''}" href="#/${key}">${icon(ico, 20)}<span>${label}</span></a>`).join('')}</nav>`;
  }

  /* ---------- Page builders ---------- */
  const pageHead = (title, sub, actions = '') => `<div class="page-head"><div><h1 class="page-title">${esc(title)}</h1>${sub ? `<p class="page-sub">${esc(sub)}</p>` : ''}</div>${actions ? `<div class="page-actions">${actions}</div>` : ''}</div>`;
  const badge = (text, tone = 'neutral') => `<span class="badge badge--${tone}">${esc(text)}</span>`;
  const statusBadge = (s) => {
    const map = { 'Open': 'blue', 'In progress': 'blue', 'Waiting for customer': 'amber', 'Resolved': 'green', 'Closed': 'neutral', 'Urgent': 'red', 'High': 'amber', 'Normal': 'neutral', 'Needs confirmation': 'amber', 'Confirmed': 'green', 'Not quoted': 'neutral', 'Active': 'green', 'Paused': 'amber', 'Failed': 'red', 'Won': 'green', 'Lost': 'red' };
    return badge(s, map[s] || 'neutral');
  };

  function todayView() {
    return `${pageHead('Today', 'Thursday, 17 December 2026 · IST · Updated 1 min ago', `<button class="btn btn--primary" type="button" data-action="toast" data-msg="New ticket form is out of scope for this prototype">${icon('plus', 16)} New ticket</button>`)}
      <div class="kpi-grid">${todayMetrics.map((m) => `<a class="card kpi" href="${m.href}"><div class="kpi__top"><span class="kpi__label">${esc(m.label)}</span><span class="kpi__icon">${icon(m.icon, 18)}</span></div><div class="kpi__value">${esc(m.value)}</div><div class="kpi__sub">${esc(m.sub)}</div></a>`).join('')}</div>
      <div class="today-grid">
        <div class="col-8 stack-gap">
          <section class="card card--flush">
            <div class="card__head"><div><h2 class="card__title">Needs attention</h2><p class="card__sub">Priority work queue · open a ticket to work it</p></div><a class="card__link" href="#/tickets">View all ${icon('arrow-right', 13)}</a></div>
            <div class="attention-tabs"><button class="tab-btn is-active" type="button">All <span class="tab-btn__count">9</span></button><button class="tab-btn" type="button">Urgent <span class="tab-btn__count">2</span></button><button class="tab-btn" type="button">Estimates <span class="tab-btn__count">5</span></button><button class="tab-btn" type="button">Complaints <span class="tab-btn__count">2</span></button></div>
            <div class="attention-list">${attentionItems.map((it) => `<a class="attention-row" href="#/tickets" data-action="open-ticket" data-id="${it.id}"><span class="attention-row__icon">${icon(it.icon, 17)}</span><div><div class="attention-row__title">${esc(it.title)}</div><div class="attention-row__meta">${esc(it.customer)} <span class="muted">·</span> ${esc(it.meta)}</div></div><div class="attention-row__right"><span class="attention-row__time">${esc(it.time)}</span>${badge(it.priority, it.badge)}${icon('chevron-right', 16, 'chevron')}</div></a>`).join('')}</div>
          </section>
          <section class="card card--flush">
            <div class="card__head card__head--border"><div><h2 class="card__title">Recent calls</h2></div><a class="card__link" href="#/calls">All calls ${icon('arrow-right', 13)}</a></div>
            <table class="mini-table"><thead><tr><th>Customer</th><th>Enquiry</th><th>Outcome</th><th class="right">Time</th></tr></thead><tbody>${recentCalls.map((c) => `<tr><td><a class="cell-main" href="#/call/${c.id}">${esc(c.customer)}</a></td><td>${esc(c.enquiry)}</td><td>${badge(c.outcome, c.outcome === 'Ticket created' ? 'blue' : c.outcome === 'Visit planned' ? 'green' : c.outcome === 'Abandoned' ? 'red' : 'neutral')}</td><td class="right muted numeric">${esc(c.time)}</td></tr>`).join('')}</tbody></table>
          </section>
          <div class="today-grid" style="gap:var(--grid-gap)">
            <section class="card compact-card col-4"><div class="compact-card__title">${icon('list-checks', 16)} Call review</div><div class="compact-card__stat">4</div><div class="compact-card__text">1 price mismatch, 1 negative sentiment, 2 missing details.</div><a class="compact-card__link" href="#/review">Open review queue ${icon('arrow-right', 13)}</a></section>
            <section class="card compact-card col-4"><div class="compact-card__title">${icon('phone-incoming', 16)} Missed &amp; transfers</div><div class="compact-card__stat">3</div><div class="compact-card__text">2 abandoned calls, 1 possible failed transfer.</div><a class="compact-card__link" href="#/calls">Review calls ${icon('arrow-right', 13)}</a></section>
            <section class="card compact-card col-4"><div class="compact-card__title">${icon('file', 16)} Unanswered questions</div><div class="compact-card__stat">5</div><div class="compact-card__text">Top: Finolex Gold price, Panasonic availability.</div><a class="compact-card__link" href="#/reports">Open AI quality ${icon('arrow-right', 13)}</a></section>
          </div>
        </div>
        <div class="col-4 stack-gap">
          <section class="card card--flush">
            <div class="card__head"><div><h2 class="card__title">Callbacks</h2><p class="card__sub">Today · 6</p></div><a class="card__link" href="#/followups">View all</a></div>
            <div class="callback-list">${callbacks.map((cb) => `<div class="callback-item"><div class="callback-item__time">${esc(cb.time)}</div><div class="callback-item__name">${esc(cb.name)}</div><div class="callback-item__reason">${esc(cb.reason)}</div><div class="callback-item__actions">${cb.needsTime ? `<button class="btn btn--sm" type="button" data-action="toast" data-msg="Time picker is out of scope for this prototype">Set time</button>` : `<button class="btn btn--sm btn--primary" type="button" data-action="toast" data-msg="Calling is simulated in this prototype">${icon('phone', 14)} Call now</button>`}<button class="icon-btn" type="button" aria-label="More actions" data-action="toast" data-msg="Callback actions are in Follow-ups">${icon('more', 16)}</button></div></div>`).join('')}</div>
          </section>
          <section class="card card--flush">
            <div class="card__head"><div><h2 class="card__title">Planned visits</h2></div><a class="card__link" href="#/calls">View all</a></div>
            <div class="visit-list">${visits.map((v) => `<div class="visit-item"><div class="visit-branch">${esc(v.branch)}</div><div class="visit-name">${esc(v.name)}</div><div class="visit-time">${esc(v.time)}</div></div>`).join('')}</div>
          </section>
        </div>
      </div>`;
  }

  /* ---------- Calls ---------- */
  function callRows() {
    const f = state.callFilters;
    const q = state.callQuery.trim().toLowerCase();
    return calls.filter((c) => {
      if (state.callTab === 'flagged' && !c.flagged) return false;
      if (state.callTab === 'outbound' && c.direction !== 'Outbound') return false;
      if (f.includes('Flagged') && !c.flagged) return false;
      if (f.includes('Switches') && c.category !== 'Switches') return false;
      if (f.includes('Last 7 days')) { /* range is sample-wide */ }
      if (q && !`${c.customer} ${c.phone} ${c.id} ${c.intent} ${c.outcome}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }
  function callsView() {
    const rows = callRows();
    return `${pageHead('Calls', 'View and review your customer conversations.', `<button class="btn" type="button" data-action="toast" data-msg="CSV export is simulated in this prototype">${icon('download', 16)} Export CSV</button>`)}
      <div class="tabs-row" style="border-bottom:0;margin-bottom:8px">${[['all', 'All calls'], ['inbound', 'Inbound'], ['outbound', 'Outbound'], ['flagged', 'Flagged'], ['archived', 'Archived']].map(([k, l]) => `<button class="tab-btn ${state.callTab === k ? 'is-active' : ''}" type="button" data-action="call-tab" data-tab="${k}">${l}</button>`).join('')}</div>
      <div class="toolbar">
        <div class="search-input">${icon('search', 16)}<input class="input" id="call-search" placeholder="Search calls..." value="${esc(state.callQuery)}" aria-label="Search calls"></div>
        <select class="select" aria-label="Date range"><option>Today</option><option>Last 7 days</option><option>Last 30 days</option></select>
        <select class="select" aria-label="Outcome"><option>All outcomes</option><option>Info given</option><option>Ticket created</option><option>Transferred</option><option>Abandoned</option></select>
        <button class="btn" type="button" data-action="open-filters">${icon('filter', 16)} Filters</button>
        <button class="btn" type="button" data-action="toast" data-msg="Column chooser is out of scope for this prototype">${icon('columns', 16)} Columns</button>
      </div>
      ${state.callFilters.length ? `<div class="filter-chips">${state.callFilters.map((f) => `<span class="chip">${esc(f)} <button type="button" data-action="remove-filter" data-filter="${esc(f)}" aria-label="Remove ${esc(f)} filter">${icon('x', 11)}</button></span>`).join('')}<button class="btn btn--link" type="button" data-action="clear-filters">Clear all</button></div>` : ''}
      <div class="card card--flush table-card">
        <div class="table-wrap"><table class="data-table">
          <thead><tr><th>Customer</th><th>Intent</th><th>Outcome</th><th>Duration</th><th>Date and time</th><th>Review</th><th></th></tr></thead>
          <tbody>${rows.map((c) => `<tr class="is-clickable" data-action="open-call" data-id="${c.id}"><td><div class="cell-main">${esc(c.customer)}</div><div class="cell-sub">${esc(state.role === 'viewer' ? '•••• ' + String(c.phone).slice(-4) : c.phone)}</div></td><td>${esc(c.intent)}</td><td>${badge(c.outcome, c.outcome === 'Ticket created' ? 'blue' : c.outcome === 'Visit planned' ? 'green' : c.outcome === 'Abandoned' ? 'red' : 'neutral')}</td><td class="numeric">${esc(c.duration)}</td><td><div>${esc(c.time)}</div><div class="cell-sub">${esc(c.id)} · ${esc(c.lang)}</div></td><td>${c.review ? badge(c.review, c.review === 'Price mismatch' ? 'amber' : c.review === 'Complaint' || c.review === 'Negative sentiment' ? 'red' : 'neutral') : '<span class="muted">—</span>'}</td><td class="right">${icon('chevron-right', 16, 'chevron')}</td></tr>`).join('')}</tbody>
        </table></div>
        <div class="mobile-cards">${rows.map((c) => `<a class="m-card" href="#/call/${c.id}"><div class="m-card__top"><span class="m-card__title">${esc(c.customer)}</span><span class="m-card__time">${esc(c.time)} · ${esc(c.duration)}</span></div><div class="m-card__sub">${esc(c.intent)} · ${esc(c.outcome)}</div><div class="m-card__meta">${c.review ? badge(c.review, c.review === 'Price mismatch' ? 'amber' : 'neutral') : ''}${badge(c.lang, 'neutral')}</div></a>`).join('')}</div>
        <div class="table-foot"><span>Showing 1–${rows.length} of 1,280</span><div class="pager"><button class="btn" type="button">Previous</button><span class="numeric">Page 1 of 52</span><button class="btn" type="button">Next</button></div></div>
      </div>`;
  }

  function callDetailView(id) {
    const c = calls.find((x) => x.id === id) || calls[0];
    const masked = state.role === 'viewer';
    const phone = masked ? '•••• ' + String(c.phone).slice(-4) : c.phone;
    return `<div class="breadcrumb"><a href="#/calls">Calls</a>${icon('chevron-right', 12)}<span>Call details</span></div>
      <div class="call-head"><div><h1 class="call-title">${esc(c.customer)}</h1><div class="call-meta"><span>${esc(phone)}</span><span>·</span><span>Inbound call</span><span>·</span><span>${esc(c.time)}</span><span>·</span><span>${esc(c.duration)}</span></div></div><div class="page-actions"><button class="btn" type="button" data-action="toast" data-msg="Archiving is simulated in this prototype">${icon('archive', 16)} Archive</button><button class="icon-btn" type="button" aria-label="More actions" data-action="toast" data-msg="More call actions are out of scope">${icon('more', 18)}</button></div></div>
      <div class="call-layout">
        <div class="call-main">
          <section class="card card--pad"><div class="card__head" style="padding:0 0 10px"><h2 class="card__title">AI summary</h2>${c.review ? badge(c.review, 'amber') : ''}</div><p style="font-size:14px;line-height:22px;color:var(--text-body)">${esc(c.customer)} requested electrical goods for a new house in Madhurawada and asked for a cost estimate. The caller wants Legrand switches and Finolex wiring for two floors.</p><div class="kv mt-3"><div class="kv__row"><span class="kv__key">Intent</span><span class="kv__val">${esc(c.intent)}</span></div><div class="kv__row"><span class="kv__key">Requirements</span><span class="kv__val">Switches and electrical wiring, 12 boxes</span></div><div class="kv__row"><span class="kv__key">Outcome</span><span class="kv__val">${esc(c.outcome)} · ${esc(c.ticket)}</span></div><div class="kv__row"><span class="kv__key">Unanswered</span><span class="kv__val">Exact price for Finolex 90 m coil</span></div></div></section>
          <section class="card card--pad audio-card"><div class="row row--between" style="margin-bottom:12px"><h2 class="card__title">Call recording</h2><span class="muted small">${esc(c.duration)} · stereo</span></div><div class="audio-player"><button class="audio-play" type="button" aria-label="Play recording" data-action="toast" data-msg="Audio playback is simulated in this prototype">${icon('play', 16)}</button><button class="audio-skip" type="button" aria-label="Back 15 seconds">−15s</button><div class="audio-track" aria-hidden="true"><span></span><i></i></div><button class="audio-skip" type="button" aria-label="Forward 15 seconds">+15s</button><span class="audio-time">01:12 / ${esc(c.duration)}</span><select class="select select--sm" style="width:74px" aria-label="Playback speed"><option>1.0×</option><option>1.5×</option><option>2×</option></select><button class="icon-btn" type="button" aria-label="Volume">${icon('volume', 16)}</button></div><div class="audio-note">Recording loads on demand from the recording store. Transcript is saved separately.</div></section>
          <section class="card card--flush"><div class="card__head card__head--border"><div><h2 class="card__title">Transcript</h2><p class="card__sub">Telugu &amp; English · sensitive data masked</p></div><div class="seg"><button type="button" class="is-active">Both</button><button type="button">Telugu</button><button type="button">English</button></div></div><div class="transcript-tools"><div class="search-input">${icon('search', 15)}<input class="input input--sm" placeholder="Search transcript..."></div><button class="btn btn--sm" type="button">${icon('copy', 14)} Copy</button></div><div class="transcript"><div class="tr-turn"><div class="tr-speaker">AI assistant</div><div><div class="tr-text te" lang="te">నమస్తే అండి, ఇది ఆటోమేటిక్ సహాయకుడు. ఈ కాల్ రికార్డ్ అవుతుంది. మీకు ఏమి కావాలి?</div><div class="tr-text tr-text--en">Hello, this is the AI assistant. This call may be recorded. How can I help you?</div></div></div><div class="tr-turn"><div class="tr-speaker">Customer</div><div><div class="tr-text te" lang="te">నేను కొత్త ఇల్లు కట్టిస్తున్నాను. రెండు ఫ్లోర్లకు స్విచ్లు మరియు వైరింగ్ కావాలి.</div><div class="tr-text tr-text--en">I am constructing a house and need switches and wiring for two floors.</div></div></div><div class="tr-turn"><div class="tr-speaker">AI assistant</div><div><div class="tr-text te" lang="te">మీ సైట్ ఎక్కడ ఉంది?</div><div class="tr-text tr-text--en">Could you tell me where your site is located?</div></div></div><div class="tr-turn"><div class="tr-speaker">Customer</div><div><div class="tr-text te" lang="te">మధురవాడలో ఉంది. ఎస్టిమేట్ కావాలి.</div><div class="tr-text tr-text--en">It is in Madhurawada. I want an estimate.</div></div></div><div class="tr-turn"><div class="tr-speaker">AI assistant</div><div><div class="tr-text te" lang="te">Legrand Myrius ఒక్కటి <span class="quote-mark">₹165</span>. మీకు ఎస్టిమేట్ కోసం కాల్ చేస్తాము.</div><div class="tr-text tr-text--en">Legrand Myrius is <span class="quote-mark">₹165</span> per module. Our team will call you with an estimate.</div></div></div></div></section>
        </div>
        <aside class="call-side">
          <section class="card side-card"><div class="side-card__head"><span class="side-card__title">Call information</span></div><div class="kv"><div class="kv__row"><span class="kv__key">Duration</span><span class="kv__val numeric">${esc(c.duration)}</span></div><div class="kv__row"><span class="kv__key">Language</span><span class="kv__val">${esc(c.lang)}</span></div><div class="kv__row"><span class="kv__key">Sentiment</span><span class="kv__val">${esc(c.sentiment)}</span></div><div class="kv__row"><span class="kv__key">Intent</span><span class="kv__val">${esc(c.intent)}</span></div><div class="kv__row"><span class="kv__key">Outcome</span><span class="kv__val">${esc(c.outcome)}</span></div></div></section>
          <section class="card side-card"><div class="side-card__head"><span class="side-card__title">Customer</span></div><div class="row">${avatar('RK', 'avatar--lg')}<div><div style="font-weight:500;color:var(--text-primary)">${esc(c.customer)}</div><div class="muted small">${esc(phone)}</div><div class="small">Score 85 / 100 · ${badge('Hot', 'blue')}</div></div></div><div class="mt-2"><a class="card__link" href="#/contacts/k_ravi">View profile ${icon('arrow-right', 13)}</a></div></section>
          <section class="card side-card"><div class="side-card__head"><span class="side-card__title">Linked ticket</span></div>${c.ticket !== '—' ? `<div class="row row--between"><a class="cell-main" href="#/tickets" data-action="open-ticket" data-id="${c.ticket}">${esc(c.ticket)}</a>${badge('High', 'amber')}</div><div class="muted small">Estimate request · Open</div><div class="mt-2"><a class="card__link" href="#/tickets" data-action="open-ticket" data-id="${c.ticket}">View ticket ${icon('arrow-right', 13)}</a></div>` : '<div class="muted small">No ticket created from this call.</div>'}</section>
          <section class="card side-card"><div class="side-card__head"><span class="side-card__title">Billing</span></div><div class="kv"><div class="kv__row"><span class="kv__key">Billed minutes</span><span class="kv__val numeric">4</span></div><div class="kv__row"><span class="kv__key">Charge</span><span class="kv__val numeric">₹6.00</span></div></div></section>
          <section class="card side-card"><div class="side-card__head"><span class="side-card__title">Price verification</span>${badge('Needs review', 'amber')}</div><table class="price-table"><thead><tr><th>Product</th><th class="right">Quoted</th><th class="right">Published</th></tr></thead><tbody><tr class="price-mismatch"><td>Legrand Myrius</td><td class="right numeric">₹165</td><td class="right numeric">₹170</td></tr><tr><td>Finolex Gold</td><td class="right numeric">—</td><td class="right numeric">—</td></tr></tbody></table><div class="muted small mt-2">Catalog used on call: v8</div><div class="small mt-1">The quoted price differs from the published price.</div><div class="transfer-actions"><button class="btn btn--sm" type="button" data-action="toast" data-msg="Opens the review conversation in the full app">Review conversation</button><button class="btn btn--sm btn--primary" type="button" data-action="toast" data-msg="Marked reviewed (simulated)">Mark reviewed</button></div></section>
          <section class="card side-card"><div class="side-card__head"><span class="side-card__title">Transfer verification</span></div><div class="small">The call was transferred to a staff member. Was the transfer answered?</div><div class="transfer-actions"><button class="btn btn--sm" type="button" data-action="toast" data-msg="Transfer marked answered (simulated)">Yes, answered</button><button class="btn btn--sm" type="button" data-action="toast" data-msg="Transfer marked unanswered (simulated)">No, unanswered</button><button class="btn btn--sm" type="button" data-action="toast" data-msg="Transfer left as not sure">Not sure</button></div></section>
          <section class="card side-card"><div class="side-card__head"><span class="side-card__title">Extracted information</span></div><div class="kv"><div class="kv__row"><span class="kv__key">Customer name</span><span class="kv__val">Ravi Kumar</span></div><div class="kv__row"><span class="kv__key">Site location</span><span class="kv__val">Madhurawada</span></div><div class="kv__row"><span class="kv__key">Inside Vizag</span><span class="kv__val">Yes</span></div><div class="kv__row"><span class="kv__key">Estimate requested</span><span class="kv__val">Yes</span></div><div class="kv__row"><span class="kv__key">Requirements</span><span class="kv__val">Switches and electrical wiring</span></div><div class="kv__row"><span class="kv__key">Quantity</span><span class="kv__val">12 boxes</span></div></div></section>
        </aside>
      </div>`;
  }

  /* ---------- Tickets ---------- */
  function ticketMatches(t) {
    if (state.ticketTab === 'my' && t.owner !== 'Priya N') return false;
    if (state.ticketTab === 'unassigned' && t.owner !== 'Unassigned') return false;
    if (state.ticketTab === 'estimates' && t.type !== 'Estimate request') return false;
    if (state.ticketTab === 'complaints' && t.type !== 'Complaint') return false;
    return true;
  }
  function ticketsView() {
    const rows = tickets.filter(ticketMatches);
    return `${pageHead('Tickets', 'Estimate requests, product follow-ups and complaints raised by the AI.', `<button class="btn btn--primary" type="button" data-action="toast" data-msg="New ticket form is out of scope for this prototype">${icon('plus', 16)} New ticket</button>`)}
      <div class="tabs-row">${[['all', 'All tickets'], ['my', 'My tickets'], ['unassigned', 'Unassigned'], ['estimates', 'Estimates'], ['complaints', 'Complaints']].map(([k, l]) => `<button class="tab-btn ${state.ticketTab === k ? 'is-active' : ''}" type="button" data-action="ticket-tab" data-tab="${k}">${l}</button>`).join('')}</div>
      <div class="toolbar"><div class="search-input">${icon('search', 16)}<input class="input" placeholder="Search tickets..."></div><select class="select" aria-label="Priority"><option>Priority</option><option>Urgent</option><option>High</option><option>Normal</option></select><select class="select" aria-label="Assignee"><option>Assignee</option><option>Unassigned</option><option>Priya N</option></select><button class="btn" type="button" data-action="open-filters">${icon('filter', 16)} Filters</button><span class="toolbar__spacer"></span><div class="seg"><button type="button" class="${state.ticketView === 'list' ? 'is-active' : ''}" data-action="ticket-view" data-view="list">${icon('list', 14)} List</button><button type="button" class="${state.ticketView === 'board' ? 'is-active' : ''}" data-action="ticket-view" data-view="board">${icon('columns', 14)} Board</button></div></div>
      ${state.ticketView === 'board' ? ticketsBoard(rows) : `<div class="card card--flush table-card"><div class="table-wrap"><table class="data-table"><thead><tr><th>Ticket</th><th>Customer</th><th>Type</th><th>Priority</th><th>Status</th><th>Assigned</th><th></th></tr></thead><tbody>${rows.map((t) => `<tr class="is-clickable" data-action="open-ticket" data-id="${t.id}"><td><span class="mono">${esc(t.id)}</span><div class="cell-sub clip-1">${esc(t.title)}</div></td><td><div class="cell-main">${esc(t.customer)}</div><div class="cell-sub">${esc(state.role === 'viewer' ? '•••• ' + t.phone.slice(-4) : t.phone)}</div></td><td>${esc(t.type)}</td><td>${statusBadge(t.priority)}</td><td>${statusBadge(t.status)}</td><td>${esc(t.owner)}<div class="cell-sub">${esc(t.due)}</div></td><td class="right">${icon('chevron-right', 16, 'chevron')}</td></tr>`).join('')}</tbody></table></div><div class="mobile-cards">${rows.map((t) => `<a class="m-card" href="#/tickets" data-action="open-ticket" data-id="${t.id}"><div class="m-card__top"><span class="m-card__title">${esc(t.customer)} · ${esc(t.id)}</span><span class="m-card__time">${esc(t.due)}</span></div><div class="m-card__sub">${esc(t.summary)}</div><div class="m-card__meta">${statusBadge(t.priority)} ${statusBadge(t.status)} ${badge(t.type, 'neutral')}</div></a>`).join('')}</div><div class="table-foot"><span>${rows.length} tickets · list view is default</span><div class="pager"><button class="btn" type="button">Previous</button><span class="numeric">Page 1 of 2</span><button class="btn" type="button">Next</button></div></div></div>`}`;
  }
  function ticketsBoard(rows) {
    const cols = [['Open', 'Open'], ['In progress', 'In progress'], ['Waiting for customer', 'Waiting for customer'], ['Resolved', 'Resolved'], ['Closed', 'Closed']];
    return `<div class="board">${cols.map(([label, key]) => {
      const colRows = rows.filter((t) => (key === 'Closed' ? t.status === 'Closed' || t.status === 'Resolved' && false : t.status === key));
      const list = key === 'Closed' ? [] : colRows;
      return `<div class="board-col"><div class="board-col__head"><span class="board-col__title">${esc(label)}</span><span class="board-col__count">${list.length}</span></div><div class="board-cards">${list.length ? list.map((t) => `<div class="board-card" data-action="open-ticket" data-id="${t.id}" role="button" tabindex="0"><div class="board-card__id">${esc(t.id)}</div><div class="board-card__title">${esc(t.title)}</div><div class="board-card__customer">${esc(t.customer)}</div><div class="board-card__foot">${statusBadge(t.priority)}${avatar(t.owner === 'Unassigned' ? '—' : t.owner.split(' ').map((x) => x[0]).join(''), 'avatar--sm')}</div></div>`).join('') : '<div class="board-empty">Nothing here right now</div>'}</div></div>`;
    }).join('')}</div>`;
  }
  function ticketDrawerHTML() {
    if (state.overlay !== 'ticket') return '';
    const t = tickets.find((x) => x.id === state.overlayId) || tickets[0];
    return `<div class="drawer-backdrop" data-action="close-overlay"><aside class="drawer" role="dialog" aria-modal="true" aria-label="Ticket ${esc(t.id)}" onclick="event.stopPropagation()"><div class="drawer__head"><div><div class="mono muted">${esc(t.id)}</div><h2 class="drawer__title">${esc(t.title)}</h2><div class="row mt-2">${statusBadge(t.priority)} ${statusBadge(t.status)}</div></div><button class="icon-btn" type="button" data-action="close-overlay" aria-label="Close ticket">${icon('x', 18)}</button></div>
      <div class="drawer__body">
        <div class="drawer-section"><div class="row row--between"><div><div class="field__label">Assigned to</div><select class="select select--sm" style="width:160px"><option>${esc(t.owner)}</option><option>Priya N</option><option>Kiran</option></select></div><div><div class="field__label">Status</div><select class="select select--sm" style="width:150px">${['Open', 'In progress', 'Waiting for customer', 'Resolved', 'Closed'].map((s) => `<option ${s === t.status ? 'selected' : ''}>${s}</option>`).join('')}</select></div></div></div>
        <div class="drawer-section"><div class="drawer-label">Customer</div><div class="row">${avatar(t.customer.split(' ').map((x) => x[0]).join('').slice(0, 2))}<div><div style="font-weight:500;color:var(--text-primary)">${esc(t.customer)}</div><div class="muted small">${esc(state.role === 'viewer' ? '•••• ' + t.phone.slice(-4) : t.phone)}</div></div></div></div>
        <div class="drawer-section"><div class="drawer-label">Estimate details</div><div class="kv"><div class="kv__row"><span class="kv__key">Construction site</span><span class="kv__val">${esc(t.site)}</span></div><div class="kv__row"><span class="kv__key">Inside Vizag</span><span class="kv__val">${esc(t.inVizag)}</span></div><div class="kv__row"><span class="kv__key">Estimate requested</span><span class="kv__val">${esc(t.estimate)}</span></div><div class="kv__row"><span class="kv__key">Requirements</span><span class="kv__val">${esc(t.requirements)}</span></div><div class="kv__row"><span class="kv__key">Source call</span><span class="kv__val"><a href="#/call/${esc(t.call)}" data-action="close-overlay">${esc(t.call)} · audio and transcript</a></span></div></div>${t.inVizag === 'No' ? `<div class="info-banner mt-3">${icon('alert-triangle', 17)}<div><b>Site outside Vizag</b>This enquiry requires a staff decision. The customer has not been refused service.</div></div>` : ''}</div>
        <div class="drawer-section"><div class="drawer-label">What the caller asked for</div><div class="note-box">${esc(t.summary)}</div></div>
        <div class="drawer-section"><div class="drawer-label">Activity</div><div class="timeline"><div class="tl-item"><div class="tl-dot"></div><div class="tl-body"><b>Ticket created from inbound call</b>${esc(t.call)} · ${esc(t.customer)}<div class="tl-time">${esc(t.due)}</div></div></div><div class="tl-item"><div class="tl-dot"></div><div class="tl-body"><b>Assigned to ${esc(t.owner)}</b>${esc(t.type)}<div class="tl-time">Today</div></div></div><div class="tl-item"><div class="tl-dot"></div><div class="tl-body"><b>Internal note added</b>Customer needs a callback.<div class="tl-time">Today</div></div></div></div><div class="field mt-3"><label for="ticket-note">Add an internal note</label><textarea class="textarea" id="ticket-note" placeholder="Add an internal note..."></textarea></div></div>
      </div>
      <div class="drawer__foot"><button class="btn" type="button" data-action="toast" data-msg="Follow-up scheduling is in Follow-ups">Schedule follow-up</button><button class="btn btn--primary" type="button" data-action="open-resolve" data-id="${esc(t.id)}">Resolve ticket</button></div>
      </aside></div>`;
  }
  function resolveModalHTML() {
    if (state.modal !== 'resolve') return '';
    const t = tickets.find((x) => x.id === state.modalId) || tickets[0];
    return `<div class="modal-backdrop" data-action="close-modal"><div class="modal" role="dialog" aria-modal="true" aria-label="Resolve estimate request" onclick="event.stopPropagation()"><div class="modal__head"><div><h2 class="modal__title">Resolve estimate request</h2><p class="modal__sub">${esc(t.id)} · ${esc(t.customer)}</p></div><button class="icon-btn" type="button" data-action="close-modal" aria-label="Close">${icon('x', 18)}</button></div><div class="modal__body"><div class="field"><label>What was the outcome?</label><div class="row" style="gap:16px"><label class="checkbox"><input type="radio" name="outcome" value="won"> Won</label><label class="checkbox"><input type="radio" name="outcome" value="lost"> Lost</label><label class="checkbox"><input type="radio" name="outcome" value="no_response"> No response</label></div></div><div class="field mt-3"><label for="resolve-note">Resolution note</label><textarea class="textarea" id="resolve-note" placeholder="Add a short resolution note..."></textarea><div class="field__hint">Required for estimate requests when closing.</div></div></div><div class="modal__foot"><button class="btn" type="button" data-action="close-modal">Cancel</button><button class="btn btn--primary" type="button" data-action="confirm-resolve">Resolve ticket</button></div></div></div>`;
  }

  /* ---------- Contacts ---------- */
  function contactsView() {
    const q = '';
    return `${pageHead('Contacts', 'Customer profiles, enquiry scores and conversation history.', `<button class="btn btn--primary" type="button" data-action="toast" data-msg="Add contact is out of scope for this prototype">${icon('plus', 16)} Add contact</button>`)}
      <div class="tabs-row"><button class="tab-btn is-active" type="button">All contacts</button><button class="tab-btn" type="button">Hot enquiries</button><button class="tab-btn" type="button">VIP</button><button class="tab-btn" type="button">Visit planned</button><button class="tab-btn" type="button">Blocked</button></div>
      <div class="toolbar"><div class="search-input">${icon('search', 16)}<input class="input" placeholder="Search by name or number..."></div><button class="btn" type="button" data-action="open-filters">${icon('filter', 16)} Filters</button><button class="btn" type="button">Columns</button></div>
      <div class="card card--flush table-card"><div class="table-wrap"><table class="data-table"><thead><tr><th>Customer</th><th>Phone</th><th>Enquiry score</th><th>Latest enquiry</th><th>Total calls</th><th>Open tickets</th><th>Last interaction</th><th>Tags</th></tr></thead><tbody>${contacts.map((c) => `<tr class="is-clickable" data-action="open-contact" data-id="${c.id}"><td><div class="cell-main">${esc(c.name)}</div></td><td>${esc(state.role === 'viewer' ? '•••• ' + String(c.phone).slice(-4) : c.phone)}</td><td><div class="row">${badge(c.band, c.band === 'Hot' ? 'blue' : c.band === 'Warm' ? 'amber' : 'neutral')}<span class="numeric">${c.score}</span></div></td><td>${esc(c.latest)}</td><td class="numeric">${c.calls}</td><td class="numeric">${c.openTickets}</td><td>${esc(c.last)}</td><td>${c.tags.map((t) => badge(t, t === 'VIP' ? 'green' : t === 'Blocked' ? 'red' : 'neutral')).join(' ')}</td></tr>`).join('')}</tbody></table></div><div class="mobile-cards">${contacts.map((c) => `<a class="m-card" href="#/contacts/${c.id}"><div class="m-card__top"><span class="m-card__title">${esc(c.name)}</span><span class="m-card__time">${esc(c.last)}</span></div><div class="m-card__sub">${esc(c.latest)} · ${c.calls} calls</div><div class="m-card__meta">${badge(c.band, c.band === 'Hot' ? 'blue' : 'neutral')}${c.tags.map((t) => badge(t, 'neutral')).join('')}</div></a>`).join('')}</div><div class="table-foot"><span>${contacts.length} contacts</span><div class="pager"><button class="btn" type="button">Previous</button><span class="numeric">Page 1 of 1</span><button class="btn" type="button">Next</button></div></div></div>`;
  }
  function contactProfileView(id) {
    const c = contacts.find((x) => x.id === id) || contacts[0];
    return `${pageHead('Contacts', 'Customer profile', `<button class="btn" type="button" data-action="toast" data-msg="Edit contact is out of scope">${icon('edit', 16)} Edit contact</button>`)}
      <div class="split-layout">
        <div class="stack-gap">
          <section class="card profile-card"><div class="profile-head">${avatar(c.name.split(' ').map((x) => x[0]).join('').slice(0, 2), 'avatar--lg')}<div><div class="profile-name">${esc(c.name)}</div><div class="profile-phone">${esc(state.role === 'viewer' ? '•••• ' + String(c.phone).slice(-4) : c.phone)}</div><div class="row mt-2">${c.tags.map((t) => badge(t, t === 'VIP' ? 'green' : t === 'Blocked' ? 'red' : 'blue')).join(' ')}</div></div></div><div class="row mt-3"><button class="btn btn--primary btn--sm" type="button" data-action="toast" data-msg="Calling is simulated in this prototype">${icon('phone', 14)} Call</button><button class="btn btn--sm" type="button" data-action="toast" data-msg="Add note is out of scope">${icon('note', 14)} Add note</button></div><hr class="divider"><div class="kv"><div class="kv__row"><span class="kv__key">Language</span><span class="kv__val">${esc(c.language)}</span></div><div class="kv__row"><span class="kv__key">Calls</span><span class="kv__val numeric">${c.calls}</span></div><div class="kv__row"><span class="kv__key">Open tickets</span><span class="kv__val numeric">${c.openTickets}</span></div><div class="kv__row"><span class="kv__key">Last interaction</span><span class="kv__val">${esc(c.last)}</span></div></div></section>
          <section class="card profile-card"><div class="card__title">Enquiry score</div><div class="row row--between mt-2"><span class="numeric" style="font-size:24px;font-weight:600;color:var(--text-primary)">${c.score} / 100</span>${badge(c.band, c.band === 'Hot' ? 'blue' : c.band === 'Warm' ? 'amber' : 'neutral')}</div><div class="score-bar"><span style="width:${c.score}%"></span></div><div class="score-row"><span>House construction</span><b>+45</b></div><div class="score-row"><span>Estimate requested</span><b>+20</b></div><div class="score-row"><span>Quantity provided</span><b>+10</b></div><div class="score-row"><span>Call longer than 60 seconds</span><b>+10</b></div><div class="score-row"><span>Total</span><b>${c.score}</b></div><div class="mt-2"><a class="card__link" href="#/settings">View score breakdown ${icon('arrow-right', 13)}</a></div></section>
        </div>
        <section class="card"><div class="card__head card__head--border"><div><h2 class="card__title">Activity</h2><p class="card__sub">Calls, tickets, notes and follow-ups</p></div></div><div class="card__body"><div class="tabs-row" style="margin-bottom:8px"><button class="tab-btn is-active" type="button">All</button><button class="tab-btn" type="button">Calls</button><button class="tab-btn" type="button">Tickets</button><button class="tab-btn" type="button">Notes</button><button class="tab-btn" type="button">Tasks</button></div><div class="activity-item"><div class="tl-dot"></div><div class="tl-body"><b>Inbound call · 03:42</b>Requested house construction estimate.<div class="tl-time">Today, 10:42 AM · ${esc(c.phone)}</div></div></div><div class="activity-item"><div class="tl-dot"></div><div class="tl-body"><b>Ticket T-1042 created</b>High priority estimate request · ${badge('Open', 'blue')}<div class="tl-time">Today, 10:43 AM</div></div></div><div class="activity-item"><div class="tl-dot"></div><div class="tl-body"><b>Internal note added</b>Customer needs a callback after lunch.<div class="tl-time">Today, 11:05 AM</div></div></div><div class="activity-item"><div class="tl-dot"></div><div class="tl-body"><b>Product price enquiry</b>Asked for Legrand Myrius and Anchor Roma Urban prices.<div class="tl-time">Yesterday, 4:18 PM</div></div></div><div class="activity-item"><div class="tl-dot"></div><div class="tl-body"><b>Branch visit planned</b>Lighting branch · “Today around 4 PM”.<div class="tl-time">Yesterday, 4:21 PM</div></div></div></div></section>
      </div>`;
  }

  /* ---------- Follow-ups ---------- */
  function followupsView() {
    const rows = followups.filter((f) => {
      if (state.followTab === 'today') return ['Due now', 'Later today', 'Scheduled'].includes(f.status);
      if (state.followTab === 'upcoming') return f.status === 'Upcoming';
      if (state.followTab === 'needs') return f.status === 'Needs a time';
      if (state.followTab === 'missed') return false;
      if (state.followTab === 'completed') return false;
      return true;
    });
    return `${pageHead('Follow-ups', 'Callbacks, messages and missed-call tasks. Manual callbacks are the default.', `<button class="btn btn--primary" type="button" data-action="toast" data-msg="New follow-up form is out of scope for this prototype">${icon('plus', 16)} New follow-up</button>`)}
      <div class="banner banner--info">${icon('info', 18)}<div class="banner__body"><div class="banner__title">Automatic callbacks are off</div>Every callback is a manual staff task. Turn automatic callbacks on only after callback hours and a test callback are configured.</div></div>
      <div class="tabs-row">${[['today', 'Today'], ['upcoming', 'Upcoming'], ['needs', 'Needs a time'], ['missed', 'Missed'], ['completed', 'Completed']].map(([k, l]) => `<button class="tab-btn ${state.followTab === k ? 'is-active' : ''}" type="button" data-action="follow-tab" data-tab="${k}">${l}</button>`).join('')}</div>
      <div class="toolbar"><div class="search-input">${icon('search', 16)}<input class="input" placeholder="Search follow-ups..."></div><select class="select" aria-label="Type"><option>Type</option><option>Callback</option><option>Missed call</option></select><select class="select" aria-label="Assigned"><option>Assigned to</option><option>Priya N</option><option>Unassigned</option></select><select class="select" aria-label="Mode"><option>Mode</option><option>Manual</option><option>Automatic</option></select></div>
      <div class="card card--flush"><div class="card__head card__head--border"><div><h2 class="card__title">${state.followTab === 'today' ? 'Due now and later today' : state.followTab === 'needs' ? 'Needs a time' : state.followTab === 'upcoming' ? 'Upcoming' : state.followTab === 'missed' ? 'Missed calls' : 'Completed'}</h2><p class="card__sub">${rows.length} follow-up${rows.length === 1 ? '' : 's'}</p></div></div>${rows.length ? rows.map((f) => `<div class="followup-row"><div class="followup-time">${esc(f.time)}<small>${esc(f.mode)}</small></div><div><div class="followup-title">${esc(f.name)} · ${esc(f.reason)}</div><div class="followup-meta">${badge(f.status, f.status === 'Due now' ? 'blue' : f.status === 'Needs a time' ? 'amber' : 'neutral')}${f.ticket !== '—' ? `<a href="#/tickets" data-action="open-ticket" data-id="${f.ticket}">${esc(f.ticket)}</a>` : ''}<span>Requested: ${esc(f.requested)}</span><span>·</span><span>${f.attempts} attempt${f.attempts === 1 ? '' : 's'}</span><span>·</span><span>${esc(f.assigned)}</span></div></div><div class="followup-actions">${f.status === 'Needs a time' ? `<button class="btn btn--sm" type="button" data-action="toast" data-msg="Set time dialog is out of scope">Set time</button>` : `<button class="btn btn--sm btn--primary" type="button" data-action="toast" data-msg="Calling is simulated in this prototype">${icon('phone', 14)} Call now</button><button class="btn btn--sm" type="button" data-action="toast" data-msg="Snooze menu: 15 min, 30 min, 1 hr, later today, tomorrow, custom">Snooze</button>`}<button class="icon-btn" type="button" aria-label="More actions" data-action="toast" data-msg="Reassign, add note, mark complete, cancel">${icon('more', 16)}</button></div></div>`).join('') : `<div class="empty-state"><div class="empty-state__icon">${icon('calendar-clock', 20)}</div><div class="empty-state__title">Nothing here right now</div><div class="empty-state__text">Follow-ups appear here when a caller asks for a callback or a call is missed.</div></div>`}</div>`;
  }

  /* ---------- Review queue ---------- */
  function reviewView() {
    const selected = reviews.find((r) => r.callId === state.reviewId) || reviews[0];
    return `${pageHead('Review queue', 'Review conversations that may require human attention.', `<button class="btn" type="button" data-action="toast" data-msg="Review filters are out of scope">${icon('filter', 16)} Filters</button>`)}
      <div class="tabs-row"><button class="tab-btn is-active" type="button">All <span class="tab-btn__count">4</span></button><button class="tab-btn" type="button">Price issues <span class="tab-btn__count">1</span></button><button class="tab-btn" type="button">Complaints <span class="tab-btn__count">1</span></button><button class="tab-btn" type="button">Transfers</button><button class="tab-btn" type="button">Missing details <span class="tab-btn__count">1</span></button></div>
      <div class="review-workspace">
        <section class="card review-list">${reviews.map((r) => `<button class="review-list__item ${r.callId === selected.callId ? 'is-active' : ''}" type="button" data-action="select-review" data-id="${r.callId}"><div class="row row--between"><span class="review-list__title">${esc(r.reason)}</span><span class="muted small">${esc(r.time)}</span></div><div class="review-list__sub">${esc(r.customer)} · ${esc(r.callId)}</div></button>`).join('')}</section>
        <section class="card"><div class="card__head card__head--border"><div><h2 class="card__title">${esc(selected.customer)} · ${esc(selected.callId)}</h2><p class="card__sub">${esc(selected.time)} · flagged for ${esc(selected.reason)}</p></div><a class="btn btn--sm" href="#/call/${selected.callId}">Open call ${icon('arrow-right', 13)}</a></div><div class="card__body"><div class="drawer-label">Why this was flagged</div><div class="note-box">${esc(selected.detail)}</div><div class="drawer-label mt-4">Recording &amp; transcript preview</div><div class="audio-player" style="margin-bottom:10px"><button class="audio-play" type="button" aria-label="Play recording" data-action="toast" data-msg="Playback simulated">${icon('play', 16)}</button><div class="audio-track" aria-hidden="true"><span></span><i></i></div><span class="audio-time">0:00 / 03:42</span></div><div class="transcript"><div class="tr-turn"><div class="tr-speaker">AI assistant</div><div class="tr-text">Legrand Myrius ఒక్కటి <span class="quote-mark">₹165</span> per module.</div></div><div class="tr-turn"><div class="tr-speaker">Customer</div><div class="tr-text">మీరు చెప్పిన ధర కరెక్ట్ కాదు అనుకుంటా?</div><div class="tr-text tr-text--en">I think the price you said is not correct?</div></div></div><div class="row mt-4"><button class="btn" type="button" data-action="toast" data-msg="Correction form is out of scope">Correct outcome</button><button class="btn btn--primary" type="button" data-action="toast" data-msg="Marked reviewed (simulated)">${icon('check', 16)} Mark reviewed</button></div></div></section>
      </div>`;
  }

  /* ---------- Catalog / publish ---------- */
  function catalogView() {
    const rows = catalog.filter((p) => {
      if (state.catalogTab === 'switches' && p.category !== 'Switches') return false;
      if (state.catalogTab === 'wires' && p.category !== 'Wires') return false;
      if (state.catalogTab === 'needs' && p.status !== 'Needs confirmation') return false;
      return true;
    });
    return `${pageHead('Product catalog', 'Manage the product information available to your AI agent.', `<button class="btn" type="button" data-action="toast" data-msg="CSV import is out of scope">${icon('upload', 16)} Import CSV</button><button class="btn btn--primary" type="button" data-action="open-product" data-id="new">${icon('plus', 16)} Add item</button>`)}
      <div class="banner banner--warning">${icon('alert-triangle', 18)}<div class="banner__body"><div class="banner__title">Your AI agent is using an earlier catalog version.</div>4 changes are waiting to be published.</div><div class="banner__actions"><a class="btn btn--sm" href="#/publish">Review changes</a><a class="btn btn--sm btn--primary" href="#/publish">Publish</a></div></div>
      <div class="tabs-row">${[['all', 'All products'], ['switches', 'Switches'], ['wires', 'Wires'], ['needs', 'Needs confirmation'], ['history', 'History']].map(([k, l]) => `<button class="tab-btn ${state.catalogTab === k ? 'is-active' : ''}" type="button" data-action="catalog-tab" data-tab="${k}">${l}</button>`).join('')}</div>
      <div class="summary-strip"><div class="summary-cell"><div class="summary-cell__label">Total items</div><div class="summary-cell__value">24</div></div><div class="summary-cell"><div class="summary-cell__label">Confirmed</div><div class="summary-cell__value">15</div></div><div class="summary-cell"><div class="summary-cell__label">Need confirmation</div><div class="summary-cell__value">9</div></div><div class="summary-cell"><div class="summary-cell__label">Draft changes</div><div class="summary-cell__value">4</div></div></div>
      <div class="toolbar"><div class="search-input">${icon('search', 16)}<input class="input" placeholder="Search brand or series..."></div><select class="select" aria-label="Brand"><option>Brand</option><option>Legrand</option><option>Anchor</option><option>Finolex</option></select><select class="select" aria-label="Status"><option>Status</option><option>Confirmed</option><option>Needs confirmation</option></select></div>
      <div class="card card--flush table-card"><div class="table-wrap"><table class="data-table"><thead><tr><th>Brand</th><th>Series</th><th>Price</th><th>Unit</th><th>Status</th><th>Notes</th><th></th></tr></thead><tbody>${rows.map((p) => `<tr class="is-clickable" data-action="open-product" data-id="${p.id}"><td class="cell-main">${esc(p.brand)}</td><td>${esc(p.series)}</td><td class="numeric">${p.price == null ? '—' : (p.approx ? '~' : '') + '₹' + p.price}</td><td>${esc(p.unit)}</td><td>${statusBadge(p.status)}</td><td class="muted">${esc(p.notes || '—')}</td><td class="right">${icon('chevron-right', 16, 'chevron')}</td></tr>`).join('')}</tbody></table></div><div class="mobile-cards">${rows.map((p) => `<a class="m-card" href="#/catalog" data-action="open-product" data-id="${p.id}"><div class="m-card__top"><span class="m-card__title">${esc(p.brand)} ${esc(p.series)}</span><span class="m-card__time">${p.price == null ? '—' : '₹' + p.price}</span></div><div class="m-card__sub">${esc(p.unit)} · ${esc(p.category)}</div><div class="m-card__meta">${statusBadge(p.status)}</div></a>`).join('')}</div></div>`;
  }
  function productDrawerHTML() {
    if (state.overlay !== 'product') return '';
    const p = catalog.find((x) => x.id === state.overlayId) || { brand: '', series: '', category: 'Switches', price: null, unit: 'Not set', status: 'Needs confirmation', approx: false, notes: '' };
    return `<div class="drawer-backdrop" data-action="close-overlay"><aside class="drawer drawer--narrow" role="dialog" aria-modal="true" aria-label="Edit product" onclick="event.stopPropagation()"><div class="drawer__head"><div><div class="drawer__title">Edit product</div><div class="drawer__sub">${esc(p.brand)} ${esc(p.series)}</div></div><button class="icon-btn" type="button" data-action="close-overlay" aria-label="Close">${icon('x', 18)}</button></div><div class="drawer__body"><div class="drawer-label">Product details</div><div class="form-grid"><div class="field"><label>Category</label><select class="select"><option>Switches</option><option>Wires</option><option>Lighting</option><option>Sanitary</option></select></div><div class="field"><label>Brand</label><input class="input" value="${esc(p.brand)}"></div><div class="field"><label>Series</label><input class="input" value="${esc(p.series)}"></div><div class="field"><label>Price</label><input class="input" value="${p.price == null ? '' : p.price}" placeholder="₹"></div><div class="field"><label>Price unit</label><select class="select"><option>${esc(p.unit)}</option><option>per module</option><option>per piece</option><option>per coil</option></select></div><div class="field span-2"><label class="checkbox"><input type="checkbox" ${p.approx ? 'checked' : ''}> This is an approximate price</label></div></div><hr class="divider"><div class="drawer-label">Agent behaviour</div><div class="row" style="gap:16px"><label class="checkbox"><input type="checkbox"> Recommended product</label><label class="checkbox"><input type="checkbox"> Available on request</label></div>${p.category === 'Wires' ? `<div class="field mt-3"><label>Available coil lengths</label><div class="row"><span class="chip">90 m ${icon('x', 11)}</span><span class="chip">180 m ${icon('x', 11)}</span><span class="chip">300 m ${icon('x', 11)}</span><button class="btn btn--sm" type="button">${icon('plus', 14)} Add</button></div></div>` : ''}<div class="field mt-3"><label>Additional notes</label><textarea class="textarea">${esc(p.notes)}</textarea></div><hr class="divider"><div class="drawer-label">Confirmation</div><label class="checkbox"><input type="checkbox"> I have verified the product details and price unit.</label><div class="info-banner mt-3">${icon('info', 17)}<div>The agent will not quote this price until the unit is confirmed and the catalog is released.</div></div></div><div class="drawer__foot"><button class="btn" type="button" data-action="close-overlay">Cancel</button><button class="btn btn--primary" type="button" data-action="save-product">Save changes</button></div></aside></div>`;
  }
  function publishView() {
    const steps = [['1', 'Review changes'], ['2', 'Preview agent knowledge'], ['3', 'Test version'], ['4', 'Release']];
    const step = state.publishStep;
    let body = '';
    if (step === 1) body = `<div class="card card--pad"><h2 class="section-title">Catalog changes</h2><p class="page-sub">Live catalog v8 · Draft catalog v9</p><div class="row mt-4">${badge('3 products updated', 'blue')} ${badge('1 branch updated', 'blue')} ${badge('2 entries excluded — need confirmation', 'amber')}</div><table class="price-table mt-4"><thead><tr><th>Product</th><th>Previous value</th><th>New value</th></tr></thead><tbody><tr><td>Legrand Myrius</td><td><span class="change-old">₹165 / module</span></td><td><span class="change-new">₹170 / module</span></td></tr><tr><td>Anchor Roma Urban</td><td><span class="change-old">₹150 / module</span></td><td><span class="change-new">₹152 / module</span></td></tr><tr><td>Jaguar exclusive store phone</td><td><span class="change-old">•••• 81001</span></td><td><span class="change-new">•••• 81002</span></td></tr></tbody></table></div>`;
    if (step === 2) body = `<div class="card card--pad"><h2 class="section-title">What the agent knows</h2><p class="page-sub">Human-readable knowledge generated from confirmed catalog, branches and settings only.</p><div class="knowledge-box mt-3">BRANCHES
Head office — Electrical goods. Phone not provided. Hours not configured.
Lighting branch — Lighting. Phone requires verification.
Jaguar exclusive store — Jaguar products. Landmark: beside HDFC Bank.

SWITCHES
Legrand Myrius — ₹170 per module. Recommended for new flats.
Anchor Roma Urban — ₹152 per module.
Legrand Allzy — ₹23. Price unit not confirmed, so the agent will not quote it.

WIRES
Finolex Gold — price not confirmed; coils 90 / 180 / 300 m; recommended. The team will confirm the price.

EXCLUDED
Panasonic switch — no series or price written.</div></div>`;
    if (step === 3) body = `<div class="card card--pad"><h2 class="section-title">Staging validation</h2><p class="page-sub">Test the draft knowledge before releasing it to callers. Automated agent authoring is manual-assisted at launch.</p><div class="mt-4">${['Branch information checked', 'Product prices checked', 'Price units checked', 'Transfer behaviour checked', 'Languages tested'].map((t, i) => `<label class="checkbox" style="display:flex;margin-bottom:10px"><input type="checkbox" ${i < 3 ? 'checked' : ''}> ${esc(t)}</label>`).join('')}</div><div class="row mt-4"><button class="btn" type="button" data-action="toast" data-msg="Knowledge text copied to clipboard (simulated)">${icon('copy', 16)} Copy knowledge text</button><button class="btn btn--primary" type="button" data-action="toast" data-msg="Staging version prepared (simulated)">Prepare staging version</button></div></div>`;
    if (step === 4) body = `<div class="card card--pad"><h2 class="section-title">Release confirmation</h2><p class="page-sub">Release agent version 13? Current version 12, new version 13, catalog version 9.</p><div class="kv mt-4"><div class="kv__row"><span class="kv__key">Current version</span><span class="kv__val">12</span></div><div class="kv__row"><span class="kv__key">New version</span><span class="kv__val">13</span></div><div class="kv__row"><span class="kv__key">Catalog version</span><span class="kv__val">9</span></div><div class="kv__row"><span class="kv__key">Active calls</span><span class="kv__val">0 <small>Verified from the current-call counter</small></span></div></div><div class="info-banner mt-4">${icon('alert-triangle', 17)}<div><b>New incoming calls may not be answered during the short deployment pause.</b>Calls already in progress will finish normally.</div></div><label class="checkbox mt-4"><input type="checkbox" id="release-ack"> I understand the temporary service interruption.</label><div class="row mt-4"><button class="btn" type="button" data-action="toast" data-msg="Release cancelled">Cancel</button><button class="btn btn--primary" type="button" data-action="confirm-release">Release version</button></div></div>`;
    return `${pageHead('Publish changes to AI agent', 'Saving a price is not the same as making it live for callers.', `<a class="btn" href="#/catalog">Back to catalog</a>`)}
      <div class="stepper">${steps.map(([n, l]) => `<div class="step ${Number(n) === step ? 'is-active' : Number(n) < step ? 'is-done' : ''}"><span class="step__num">${Number(n) < step ? icon('check', 12) : n}</span>${esc(l)}</div>`).join('')}</div>
      ${body}
      <div class="row row--between mt-4"><button class="btn" type="button" data-action="publish-prev" ${step === 1 ? 'disabled' : ''}>Back</button>${step < 4 ? `<button class="btn btn--primary" type="button" data-action="publish-next">Next step ${icon('arrow-right', 16)}</button>` : ''}</div>`;
  }

  /* ---------- Branches / agent / staff ---------- */
  function branchesView() {
    return `${pageHead('Branches', 'Manage locations, contact details and business information.', `<button class="btn btn--primary" type="button" data-action="toast" data-msg="Add branch is out of scope">${icon('plus', 16)} Add branch</button>`)}
      <div class="branch-grid">${branches.map((b) => `<section class="card branch-card"><div class="branch-card__head"><div><div class="branch-card__name">${esc(b.name)}</div><div class="mt-1">${badge(b.status, 'amber')}</div></div><button class="icon-btn" type="button" aria-label="More actions">${icon('more', 16)}</button></div><dl class="branch-card__dl"><dt>Products</dt><dd>${esc(b.sells)}</dd><dt>Phone</dt><dd>${esc(b.phone)}</dd><dt>Hours</dt><dd>${esc(b.hours)}</dd><dt>Landmark</dt><dd>${esc(b.landmark)}</dd></dl><div class="branch-card__foot"><span class="muted small">Hours unknown is not the same as closed.</span><button class="btn btn--sm" type="button" data-action="open-branch" data-id="${b.id}">Review details</button></div></section>`).join('')}</div>`;
  }
  function branchModalHTML() {
    if (state.modal !== 'branch') return '';
    const b = branches.find((x) => x.id === state.modalId) || branches[0];
    return `<div class="modal-backdrop" data-action="close-modal"><div class="modal modal--lg" role="dialog" aria-modal="true" aria-label="Edit branch" onclick="event.stopPropagation()"><div class="modal__head"><div><h2 class="modal__title">${esc(b.name)}</h2><p class="modal__sub">Confirm or edit branch details before they reach the agent.</p></div><button class="icon-btn" type="button" data-action="close-modal" aria-label="Close">${icon('x', 18)}</button></div><div class="modal__body"><div class="form-grid"><div class="field"><label>Branch name</label><input class="input" value="${esc(b.name)}"></div><div class="field"><label>Branch type</label><select class="select"><option>${esc(b.type)}</option><option>Branch</option><option>Exclusive store</option></select></div><div class="field span-2"><label>Products sold</label><input class="input" value="${esc(b.sells)}"></div><div class="field"><label>Phone number</label><input class="input" value="${esc(b.phone === 'Not provided' || b.phone === 'Requires verification' ? '' : b.phone)}" placeholder="Enter phone number"></div><div class="field"><label>Landmark</label><input class="input" value="${esc(b.landmark === 'Not provided' ? '' : b.landmark)}"></div><div class="field span-2"><label>Address</label><input class="input" value="${esc(b.address === 'Not provided' ? '' : b.address)}"></div><div class="field span-2"><label>Opening hours</label><select class="select"><option>Not configured</option><option>Configured</option></select><div class="field__hint">Opening hours not configured. Never shown as closed.</div></div></div><label class="checkbox mt-4"><input type="checkbox"> I have checked these details are correct.</label></div><div class="modal__foot"><button class="btn" type="button" data-action="close-modal">Cancel</button><button class="btn btn--primary" type="button" data-action="save-branch">Save changes</button></div></div></div>`;
  }
  function agentView() {
    const tabs = [['overview', 'Overview'], ['knowledge', 'Knowledge'], ['behaviour', 'Behaviour'], ['versions', 'Versions'], ['advanced', 'Advanced']];
    let body = '';
    if (state.agentTab === 'overview') body = `<div class="stack-gap"><section class="card agent-hero"><div class="row row--between"><div class="agent-hero__title">Inbound receptionist ${badge('Active', 'green')}</div><div class="page-actions"><button class="btn btn--danger-outline" type="button" data-action="open-pause">Pause agent</button><a class="btn btn--primary" href="#/publish">Manage release</a></div></div><div class="agent-meta-grid"><div><div class="agent-meta__k">Business number</div><div class="agent-meta__v">•••• 1024</div></div><div><div class="agent-meta__k">Agent version</div><div class="agent-meta__v">v12</div></div><div><div class="agent-meta__k">Live catalog</div><div class="agent-meta__v">v8</div></div><div><div class="agent-meta__k">Answering schedule</div><div class="agent-meta__v">24 hours</div></div><div><div class="agent-meta__k">Languages</div><div class="agent-meta__v">2 configured</div></div><div><div class="agent-meta__k">Last release</div><div class="agent-meta__v">14 Dec, 04:30 PM</div></div><div><div class="agent-meta__k">Capacity</div><div class="agent-meta__v">Peak 5 of 10 calls</div></div><div><div class="agent-meta__k">Latest status</div><div class="agent-meta__v">Verified</div></div></div></section><section class="card card--pad"><h2 class="card__title">Operational warnings</h2><div class="kv mt-2"><div class="kv__row"><span class="kv__key">Knowledge</span><span class="kv__val">4 catalog changes waiting to be published</span></div><div class="kv__row"><span class="kv__key">Callbacks</span><span class="kv__val">Automatic callbacks off — manual by default</span></div><div class="kv__row"><span class="kv__key">Transfers</span><span class="kv__val">Transfer calls off — destination and hours not configured</span></div></div></section></div>`;
    if (state.agentTab === 'knowledge') body = `<div class="card card--pad"><h2 class="section-title">Knowledge</h2><p class="page-sub">The agent answers only from confirmed catalog, branches and settings. Changes require a release.</p><div class="knowledge-box mt-3">Live knowledge version v8 · catalog v8\n\nBranches: 4 (all needs confirmation)\nSwitches: 5 series\nWires: Finolex Gold, Polycab Etira (price not confirmed)\nHours: not configured — agent will not mention hours\nHand-over: not configured</div><div class="mt-3"><a class="btn btn--primary" href="#/publish">Review and publish changes</a></div></div>`;
    if (state.agentTab === 'behaviour') body = `<div class="stack-gap"><section class="card card--pad"><h2 class="card__title">Recognise returning callers</h2><p class="setting-help">Use previous customer information when answering a call.</p><div class="choice-grid mt-3"><label class="choice-card is-selected"><input type="radio" name="hook" checked><b>Off</b><span>The agent uses the standard greeting without checking caller history. Recommended for faster answering.</span></label><label class="choice-card"><input type="radio" name="hook"><b>Lite</b><span>Brief caller history is shared with the agent before the call starts.</span></label><label class="choice-card"><input type="radio" name="hook"><b>Full</b><span>Full caller context is loaded before the call starts.</span></label></div></section><section class="card card--pad"><h2 class="card__title">Create tickets during calls</h2><p class="setting-help">The standard mode creates a ticket and can share its ticket number. Reduced processing acknowledges the request and creates the ticket after the call.</p><div class="choice-grid mt-3"><label class="choice-card is-selected"><input type="radio" name="ticket" checked><b>Standard</b><span>Create a ticket during the call and share the ticket number.</span></label><label class="choice-card"><input type="radio" name="ticket"><b>Reduced processing</b><span>Acknowledge the request; create the ticket after the call.</span></label></div><div class="info-banner mt-3">${icon('info', 17)}<div><b>These changes require a new agent version and release.</b>They do not affect the next call until the version is released.</div></div><div class="form-actions"><a class="btn btn--primary" href="#/publish">Review and release</a></div></section></div>`;
    if (state.agentTab === 'versions') body = `<div class="card card--flush"><table class="data-table"><thead><tr><th>Version</th><th>Knowledge</th><th>Released by</th><th>Date</th><th>Status</th><th></th></tr></thead><tbody><tr><td class="mono">v12</td><td>Catalog v8</td><td>Admin</td><td>14 Dec</td><td>${badge('Live', 'green')}</td><td class="right"><button class="btn btn--sm" type="button">View details</button></td></tr><tr><td class="mono">v11</td><td>Catalog v7</td><td>Admin</td><td>12 Dec</td><td>${badge('Previous', 'neutral')}</td><td class="right"><button class="btn btn--sm" type="button" data-action="toast" data-msg="Rollback confirmation is simulated">Roll back</button></td></tr><tr><td class="mono">v10</td><td>Catalog v6</td><td>Admin</td><td>08 Dec</td><td>${badge('Archived', 'neutral')}</td><td class="right"><button class="btn btn--sm" type="button">View changes</button></td></tr></tbody></table></div>`;
    if (state.agentTab === 'advanced') body = `<div class="card card--pad"><h2 class="section-title">Advanced</h2><p class="page-sub">Technical details for the developer. Not shown to branch staff.</p><div class="kv mt-3"><div class="kv__row"><span class="kv__key">Deployment</span><span class="kv__val">Active · verified from latest deployment check</span></div><div class="kv__row"><span class="kv__key">Webhook health</span><span class="kv__val">Last received 1 min ago</span></div><div class="kv__row"><span class="kv__key">Reconcile</span><span class="kv__val">Last run 4 min ago</span></div><div class="kv__row"><span class="kv__key">Database size</span><span class="kv__val">62 MB of 500 MB</span></div><div class="kv__row"><span class="kv__key">Starred audio storage</span><span class="kv__val">34 MB of 1 GB</span></div></div></div>`;
    return `${pageHead('AI agent', 'Manage the AI assistant answering your business calls.', `<button class="btn" type="button" data-action="toast" data-msg="Status refreshed (simulated)">${icon('refresh', 16)} Refresh status</button>`)}
      <div class="tabs-row">${tabs.map(([k, l]) => `<button class="tab-btn ${state.agentTab === k ? 'is-active' : ''}" type="button" data-action="agent-tab" data-tab="${k}">${l}</button>`).join('')}</div>${body}`;
  }
  function pauseModalHTML() {
    if (state.modal !== 'pause') return '';
    return `<div class="modal-backdrop" data-action="close-modal"><div class="modal modal--sm" role="dialog" aria-modal="true" aria-label="Pause incoming calls" onclick="event.stopPropagation()"><div class="modal__head"><div><h2 class="modal__title">Pause incoming calls?</h2></div><button class="icon-btn" type="button" data-action="close-modal" aria-label="Close">${icon('x', 18)}</button></div><div class="modal__body"><p class="small" style="line-height:22px">The AI agent will stop answering new incoming calls.</p><p class="small" style="line-height:22px;margin-top:8px">Existing calls will continue until they finish. You can resume the agent at any time.</p></div><div class="modal__foot"><button class="btn" type="button" data-action="close-modal">Cancel</button><button class="btn btn--danger" type="button" data-action="confirm-pause">Pause agent</button></div></div></div>`;
  }
  function staffView() {
    const tabs = [['directory', 'Staff directory'], ['hours', 'Business hours'], ['holidays', 'Holidays'], ['transfers', 'Transfers']];
    let body = '';
    if (state.staffTab === 'directory') body = `<div class="card card--flush"><div class="card__head card__head--border"><div><h2 class="card__title">Staff directory</h2><p class="card__sub">Staff who can receive transferred calls.</p></div><button class="btn btn--primary btn--sm" type="button" data-action="toast" data-msg="Add staff is out of scope">${icon('plus', 14)} Add staff</button></div><div class="table-wrap"><table class="data-table"><thead><tr><th>Staff member</th><th>Department</th><th>Transfer destination</th><th>Available days</th><th>Hours</th><th>Status</th></tr></thead><tbody>${staff.map((s) => `<tr><td><div class="row">${avatar(s.name.split(' ').map((x) => x[0]).join('').slice(0, 2), 'avatar--sm')}<span class="cell-main">${esc(s.name)}</span></div></td><td>${esc(s.department)}</td><td>${esc(s.phone)}</td><td>${esc(s.days)}</td><td>${esc(s.hours)}</td><td>${badge(s.active ? 'Active' : 'Inactive', s.active ? 'green' : 'neutral')}</td></tr>`).join('')}</tbody></table></div></div>`;
    if (state.staffTab === 'hours') body = `<div class="card card--pad"><div class="row row--between"><div><h2 class="card__title">Business hours</h2><p class="card__sub">Timezone: Asia/Kolkata (IST)</p></div><button class="btn btn--sm" type="button" data-action="toast" data-msg="Copy hours to selected days (simulated)">Copy hours</button></div><div class="mt-4">${['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map((d, i) => `<div class="row" style="display:grid;grid-template-columns:120px 130px 1fr 30px 1fr;gap:10px;padding:8px 0;border-bottom:1px solid var(--border);align-items:center"><span style="font-weight:500;color:var(--text-primary)">${d}</span><select class="select select--sm"><option>${i === 6 ? 'Closed' : i === 5 ? 'Not set' : 'Open'}</option><option>Open</option><option>Not set</option><option>Closed</option></select><select class="select select--sm" ${i >= 5 ? 'disabled' : ''}><option>09:00 AM</option></select><span class="muted small" style="text-align:center">to</span><select class="select select--sm" ${i >= 5 ? 'disabled' : ''}><option>06:00 PM</option></select></div>`).join('')}</div><div class="form-actions"><button class="btn" type="button">Discard</button><button class="btn btn--primary" type="button" data-action="toast" data-msg="Business hours saved (simulated)">Save changes</button></div></div>`;
    if (state.staffTab === 'holidays') body = `<div class="card card--pad"><div class="row row--between"><h2 class="card__title">Holidays</h2><button class="btn btn--sm" type="button" data-action="toast" data-msg="Add holiday is out of scope">${icon('plus', 14)} Add holiday</button></div><div class="kv mt-3"><div class="kv__row"><span class="kv__key">25 Dec 2026</span><span class="kv__val">Christmas · Closed</span></div><div class="kv__row"><span class="kv__key">01 Jan 2027</span><span class="kv__val">New Year · Closed</span></div><div class="kv__row"><span class="kv__key">14 Jan 2027</span><span class="kv__val">Sankranti · Closed</span></div></div></div>`;
    if (state.staffTab === 'transfers') body = `<div class="card card--pad"><div class="row row--between"><div><h2 class="card__title">Call transfers</h2><p class="card__sub">Allow the AI agent to transfer calls to available staff.</p></div>${badge('Off', 'neutral')}</div><div class="form-grid mt-4"><div class="field span-2"><label>Transfer destination</label><input class="input" placeholder="Enter phone number"></div><div class="field"><label>Available days</label><select class="select"><option>Select days</option></select></div><div class="field"><label>Transfer hours</label><div class="row"><input class="input" placeholder="Start time"><input class="input" placeholder="End time"></div></div></div><div class="info-banner mt-3">${icon('info', 17)}<div>A destination number and availability hours are required before transfers can be enabled.</div></div><div class="form-actions"><button class="btn btn--primary" type="button" data-action="toast" data-msg="Transfers remain off until configured and tested">Save</button></div></div>`;
    return `${pageHead('Staff & hours', 'Staff directory, business hours, holidays and transfer configuration.', `<button class="btn" type="button" data-action="toast" data-msg="Refresh simulated">${icon('refresh', 16)} Refresh</button>`)}
      <div class="tabs-row">${tabs.map(([k, l]) => `<button class="tab-btn ${state.staffTab === k ? 'is-active' : ''}" type="button" data-action="staff-tab" data-tab="${k}">${l}</button>`).join('')}</div>${body}`;
  }

  /* ---------- Billing ---------- */
  function billingView() {
    const canTopup = state.role === 'admin';
    const usage = [18, 22, 16, 28, 24, 20, 30, 26, 22, 24, 20, 28, 18, 16, 22, 24, 26, 20, 18, 24, 22, 20, 26, 24, 20, 18, 22, 24, 26, 20];
    return `${pageHead('Billing', 'Monitor your prepaid credit and call usage.', canTopup ? `<button class="btn btn--primary" type="button" data-action="open-topup">${icon('plus', 16)} Record top-up</button>` : badge('Read-only for your role', 'neutral'))}
      <div class="billing-top"><section class="card balance-card"><div class="balance-card__label">${icon('wallet', 16)} Available balance</div><div class="balance-card__value numeric">${money(4850)}</div><div class="balance-card__sub">Prepaid wallet · client rate ₹10 per started minute</div></section><section class="card balance-card"><div class="balance-card__label">Usage today</div><div class="balance-card__value numeric">${money(186)}</div><div class="balance-card__sub">124 billed minutes</div></section><section class="card balance-card"><div class="balance-card__label">Credit left</div><div class="balance-card__value">~26 days</div><div class="balance-card__sub">Estimated at the recent rate</div></section></div>
      <section class="card card--pad mb-4"><div class="row row--between"><div><h2 class="card__title">Daily usage</h2><p class="card__sub">Last 30 days · ₹ per day</p></div><select class="select select--sm" style="width:130px" aria-label="Usage range"><option>Last 30 days</option></select></div><div class="usage-chart">${usage.map((v, i) => `<div class="usage-bar ${i === 6 ? 'is-peak' : ''}" style="height:${Math.round((v / 30) * 100)}%"></div>`).join('')}</div><div class="usage-labels"><span>18 Nov</span><span>24 Nov</span><span>30 Nov</span><span>06 Dec</span><span>12 Dec</span><span>17 Dec</span></div></section>
      <div class="tabs-row"><button class="tab-btn is-active" type="button">Transactions</button><button class="tab-btn" type="button">Call charges</button><button class="tab-btn" type="button">Top-ups</button><button class="tab-btn" type="button">Alert settings</button></div>
      <div class="card card--flush table-card"><div class="table-wrap"><table class="data-table"><thead><tr><th>Date</th><th>Description</th><th>Reference</th><th class="right">Amount</th><th class="right">Balance</th></tr></thead><tbody>${transactions.map((t) => `<tr><td>${esc(t.date)}</td><td class="cell-main">${esc(t.desc)}</td><td>${t.type === 'charge' ? `<a href="#/call/${t.ref}">${esc(t.ref)}</a>` : esc(t.ref)}</td><td class="right numeric" style="color:${t.amount < 0 ? 'var(--text-primary)' : 'var(--success)'}">${t.amount < 0 ? '−' : '+'}${money(Math.abs(t.amount))}</td><td class="right numeric">${money(t.balance)}</td></tr>`).join('')}</tbody></table></div></div>
      <div class="banner banner--info mt-4">${icon('info', 18)}<div class="banner__body">Provider cost and profit margin are never shown. Historical call charges stay unchanged after rate changes. Incoming calls remain active even if the balance reaches zero.</div></div>`;
  }
  function topupModalHTML() {
    if (state.modal !== 'topup') return '';
    return `<div class="modal-backdrop" data-action="close-modal"><div class="modal" role="dialog" aria-modal="true" aria-label="Record wallet top-up" onclick="event.stopPropagation()"><div class="modal__head"><div><h2 class="modal__title">Record wallet top-up</h2><p class="modal__sub">Admin only · records a prepaid top-up, not an online payment</p></div><button class="icon-btn" type="button" data-action="close-modal" aria-label="Close">${icon('x', 18)}</button></div><div class="modal__body"><div class="form-grid"><div class="field"><label>Credit amount</label><input class="input" id="topup-credit" type="number" value="5000" placeholder="₹"></div><div class="field"><label>GST amount</label><input class="input" type="number" value="900" placeholder="₹"></div><div class="field span-2"><label>Payment reference</label><input class="input" placeholder="UPI / NEFT reference"></div><div class="field span-2"><label>Internal note</label><input class="input" placeholder="Optional note"></div></div><hr class="divider"><div class="kv"><div class="kv__row"><span class="kv__key">Current balance</span><span class="kv__val numeric">${money(4850)}</span></div><div class="kv__row"><span class="kv__key">Credit added</span><span class="kv__val numeric">₹5,000.00</span></div><div class="kv__row"><span class="kv__key">New wallet balance</span><span class="kv__val numeric" style="font-weight:600">₹9,850.00</span></div></div></div><div class="modal__foot"><button class="btn" type="button" data-action="close-modal">Cancel</button><button class="btn btn--primary" type="button" data-action="confirm-topup">Record top-up</button></div></div></div>`;
  }

  /* ---------- Reports ---------- */
  function reportsView() {
    const tabs = [['overview', 'Overview'], ['calls', 'Calls'], ['products', 'Products'], ['enquiries', 'Enquiries'], ['quality', 'AI quality'], ['costs', 'Costs']];
    let body = '';
    if (state.reportTab === 'overview') body = `<div class="report-grid">
      <section class="card report-card report-card--wide"><div class="report-q">Call volume over time</div><p class="report-answer"><b>128 inbound calls</b> today · 12 more than the same time yesterday. Peak hour: 11 AM.</p><div class="chart-bars">${hourly.map((v, i) => `<div class="chart-bar ${i === 4 ? 'is-peak' : ''}"><span class="chart-bar__val">${v}</span><span class="chart-bar__fill" style="height:${Math.round((v / 44) * 100)}%"></span><span class="chart-bar__label">${hourLabels[i]}</span></div>`).join('')}</div></section>
      <section class="card report-card"><div class="report-q">Call outcomes</div><p class="report-answer"><b>72%</b> answered with information · <b>18%</b> raised a request · <b>6%</b> handed over · <b>4%</b> abandoned.</p><div class="hbar-list">${[['Info given', 92], ['Ticket created', 23], ['Visit planned', 8], ['Transferred', 8], ['Abandoned', 5]].map(([l, v]) => `<div class="hbar"><span class="hbar__label">${l}</span><span class="hbar__track"><span class="hbar__fill" style="width:${Math.round((v / 92) * 100)}%"></span></span><span class="hbar__val">${v}</span></div>`).join('')}</div></section>
      <section class="card report-card"><div class="report-q">Top enquiry categories</div><p class="report-answer"><b>Switch prices</b> is the most asked category, followed by house construction estimates.</p><div class="hbar-list">${[['Switch prices', 42], ['House construction', 31], ['Wire prices', 24], ['Product availability', 19], ['Branch & directions', 16], ['Complaint', 7]].map(([l, v]) => `<div class="hbar"><span class="hbar__label">${l}</span><span class="hbar__track"><span class="hbar__fill" style="width:${Math.round((v / 42) * 100)}%"></span></span><span class="hbar__val">${v}</span></div>`).join('')}</div></section>
    </div>`;
    if (state.reportTab === 'calls') body = `<div class="report-grid"><section class="card report-card"><div class="report-q">Average handling time</div><p class="report-answer"><b>2m 18s</b> average across 128 calls today. Abandoned calls: 5.</p><div class="big-pair"><div class="big-pair__cell"><div class="big-pair__k">Avg duration</div><div class="big-pair__v">2m 18s</div><div class="big-pair__s">All completed calls</div></div><div class="big-pair__cell"><div class="big-pair__k">Abandoned</div><div class="big-pair__v">5</div><div class="big-pair__s">Under 10 seconds</div></div></div></section><section class="card report-card"><div class="report-q">Language distribution</div><p class="report-answer">Telugu is the most common language, with Telugu &amp; English second.</p><div class="hbar-list">${[['Telugu', 58], ['Telugu & English', 44], ['English', 22], ['Unknown', 4]].map(([l, v]) => `<div class="hbar"><span class="hbar__label">${l}</span><span class="hbar__track"><span class="hbar__fill" style="width:${Math.round((v / 58) * 100)}%"></span></span><span class="hbar__val">${v}</span></div>`).join('')}</div></section><section class="card report-card report-card--wide"><div class="report-q">Peak simultaneous calls</div><p class="report-answer">The busiest moment was <b>5 calls at once</b> — 50% of the 10-call plan limit.</p><div class="line-plot"><div class="limit" style="top:8%"><span>Plan limit: 10</span></div><svg viewBox="0 0 100 100" preserveAspectRatio="none"><polyline points="2,72 18,66 34,50 50,64 66,74 82,66 98,66"/></svg></div><div class="line-labels"><span>Mon</span><span>Tue</span><span>Wed</span><span>Thu</span><span>Fri</span><span>Sat</span><span>Sun</span></div></section></div>`;
    if (state.reportTab === 'products') body = `<div class="report-grid"><section class="card report-card report-card--wide"><div class="report-q">Most requested brands</div><p class="report-answer"><b>Legrand</b> is the most requested brand in the last 30 days, followed by Finolex and Polycab.</p><div class="hbar-list">${[['Legrand', 124], ['Finolex', 98], ['Polycab', 76], ['Anchor', 58], ['Schneider', 46], ['Jaguar', 38]].map(([l, v]) => `<div class="hbar"><span class="hbar__label">${l}</span><span class="hbar__track"><span class="hbar__fill" style="width:${Math.round((v / 124) * 100)}%"></span></span><span class="hbar__val">${v}</span></div>`).join('')}</div></section><section class="card report-card"><div class="report-q">Products without confirmed prices</div><p class="report-answer">9 catalog items still need a confirmed price and unit.</p><table class="price-table"><thead><tr><th>Product</th><th>Reason</th></tr></thead><tbody><tr><td>Finolex Gold</td><td>Price not written</td></tr><tr><td>Polycab Etira</td><td>Price not written</td></tr><tr><td>Panasonic</td><td>Series and price missing</td></tr></tbody></table></section><section class="card report-card"><div class="report-q">Requested but not in agent knowledge</div><p class="report-answer">Callers asked about 5 items the agent could not answer.</p><table class="price-table"><thead><tr><th>Question</th><th class="right">Times</th></tr></thead><tbody><tr><td>Finolex Gold price</td><td class="right numeric">18</td></tr><tr><td>Panasonic availability</td><td class="right numeric">12</td></tr><tr><td>Delivery to other cities</td><td class="right numeric">8</td></tr></tbody></table></section></div>`;
    if (state.reportTab === 'enquiries') body = `<div class="report-grid"><section class="card report-card"><div class="report-q">Estimate requests</div><p class="report-answer"><b>12</b> estimate requests today · <b>9</b> inside Vizag · <b>2</b> outside Vizag · <b>1</b> location unknown.</p><div class="big-pair"><div class="big-pair__cell"><div class="big-pair__k">Inside Vizag</div><div class="big-pair__v">9</div><div class="big-pair__s">Staff follow-up</div></div><div class="big-pair__cell"><div class="big-pair__k">Outside Vizag</div><div class="big-pair__v">2</div><div class="big-pair__s">Never refused automatically</div></div></div></section><section class="card report-card"><div class="report-q">Planned visits by branch</div><p class="report-answer">Planned visits are not confirmed store visits or completed purchases.</p><div class="hbar-list">${[['Lighting branch', 4], ['Head office', 3], ['Jaguar exclusive store', 1]].map(([l, v]) => `<div class="hbar"><span class="hbar__label">${l}</span><span class="hbar__track"><span class="hbar__fill" style="width:${Math.round((v / 4) * 100)}%"></span></span><span class="hbar__val">${v}</span></div>`).join('')}</div></section><section class="card report-card report-card--wide"><div class="report-q">Estimate outcomes</div><p class="report-answer"><b>6 won</b>, <b>2 lost</b>, <b>1 no response</b>, <b>3 still open</b>.</p><table class="price-table"><thead><tr><th>Ticket</th><th>Customer</th><th>Outcome</th><th class="right">Resolution time</th></tr></thead><tbody><tr><td>T-1037</td><td>Lakshmi P</td><td>${badge('Won', 'green')}</td><td class="right">4h 12m</td></tr><tr><td>T-1036</td><td>Rajesh</td><td>${badge('Lost', 'red')}</td><td class="right">1d 2h</td></tr></tbody></table></section></div>`;
    if (state.reportTab === 'quality') body = `<div class="report-grid"><section class="card report-card"><div class="report-q">AI quality overview</div><p class="report-answer"><b>4 calls</b> require review today · 1 price mismatch · 1 negative sentiment · 2 missing details.</p><div class="big-pair"><div class="big-pair__cell"><div class="big-pair__k">Calls requiring review</div><div class="big-pair__v">4</div><div class="big-pair__s">Open in review queue</div></div><div class="big-pair__cell"><div class="big-pair__k">Unanswered questions</div><div class="big-pair__v">5</div><div class="big-pair__s">Top: Finolex Gold price</div></div></div><a class="card__link" href="#/review">Open review queue ${icon('arrow-right', 13)}</a></section><section class="card report-card report-card--wide"><div class="report-q">Unanswered questions</div><p class="report-answer">These are questions the agent could not answer from confirmed knowledge.</p><table class="data-table"><thead><tr><th>Question</th><th>Frequency</th><th>Category</th><th>Action</th></tr></thead><tbody><tr><td>What is the price of Finolex Gold?</td><td class="numeric">18</td><td>Wires</td><td><a href="#/catalog">Review catalog</a></td></tr><tr><td>Is Panasonic available?</td><td class="numeric">12</td><td>Switches</td><td><a href="#/catalog">Review catalog</a></td></tr><tr><td>Do you deliver to other cities?</td><td class="numeric">8</td><td>Delivery</td><td><a href="#/settings">Review script</a></td></tr></tbody></table></section></div>`;
    if (state.reportTab === 'costs') body = `<div class="report-grid"><section class="card report-card report-card--wide"><div class="report-q">Daily spending</div><p class="report-answer"><b>₹186</b> today · <b>₹1,284</b> in the last 7 days · credit lasts <b>~26 days</b> at the recent rate.</p><div class="chart-bars">${[12, 18, 14, 22, 19, 16, 21, 17, 15, 20, 18, 16, 22, 19].map((v, i) => `<div class="chart-bar ${i === 6 ? 'is-peak' : ''}"><span class="chart-bar__val">${v}</span><span class="chart-bar__fill" style="height:${Math.round((v / 22) * 100)}%"></span></div>`).join('')}</div><div class="line-labels"><span>Mon</span><span>Wed</span><span>Fri</span><span>Sun</span></div></section><section class="card report-card"><div class="report-q">Cost per call</div><p class="report-answer">Average <b>₹1.45</b> per call at ₹10 per started minute.</p><div class="big-pair"><div class="big-pair__cell"><div class="big-pair__k">Cost per call</div><div class="big-pair__v">₹1.45</div><div class="big-pair__s">Today</div></div><div class="big-pair__cell"><div class="big-pair__k">Billed minutes</div><div class="big-pair__v">124</div><div class="big-pair__s">Started-minute billing</div></div></div></section><section class="card report-card"><div class="report-q">Billing reconciliation</div><p class="report-answer">Wallet charges and recorded call durations match for today.</p><table class="price-table"><thead><tr><th>Check</th><th>Status</th></tr></thead><tbody><tr><td>Wallet ledger vs calls</td><td>${badge('Matched', 'green')}</td></tr><tr><td>Top-up reference present</td><td>${badge('Matched', 'green')}</td></tr><tr><td>Provider cost exposed</td><td>${badge('Never', 'neutral')}</td></tr></tbody></table></section></div>`;
    return `${pageHead('Reports', 'Calls, products, enquiries, AI quality and costs — one focused section at a time.', `<button class="btn" type="button" data-action="toast" data-msg="Report export is simulated in this prototype">${icon('download', 16)} Export</button>`)}
      <div class="toolbar"><select class="select" aria-label="Date range"><option>Last 30 days</option><option>Today</option><option>Last 7 days</option></select><button class="btn" type="button">Compare period</button><button class="btn" type="button" data-action="open-filters">${icon('filter', 16)} Filters</button></div>
      <div class="report-tabs">${tabs.map(([k, l]) => `<button class="tab-btn ${state.reportTab === k ? 'is-active' : ''}" type="button" data-action="report-tab" data-tab="${k}">${l}</button>`).join('')}</div>${body}`;
  }

  /* ---------- Settings / setup / login ---------- */
  function settingsView() {
    const sections = [['general', 'General'], ['users', 'Users & roles'], ['languages', 'Languages'], ['callbacks', 'Callback rules'], ['tickets', 'Ticket rules'], ['scoring', 'Enquiry scoring'], ['notifications', 'Notifications'], ['recordings', 'Recordings'], ['privacy', 'Privacy'], ['audit', 'Audit history']];
    let body = '';
    if (state.settingsTab === 'general') body = `<h2>General settings</h2><p class="page-sub">Business information and timezone.</p><div class="setting-block"><div class="setting-title">Business information</div><div class="setting-help">Used on the dashboard and in customer-facing copy.</div><div class="form-grid mt-3"><div class="field span-2"><label>Business name</label><input class="input" value="Sri Venkata Electricals" placeholder="Business name"></div><div class="field"><label>Timezone</label><select class="select"><option>Asia/Kolkata (IST)</option></select></div><div class="field"><label>Currency</label><select class="select"><option>INR — Indian Rupee (₹)</option></select></div></div></div><div class="setting-block"><div class="setting-title">Business hours</div><div class="setting-help">Hours are not configured yet. The agent will not mention opening hours until they are set.</div><div class="mt-2"><a class="btn btn--sm" href="#/staff" data-action="go-staff-hours">Open business hours</a></div></div><div class="form-actions"><button class="btn" type="button">Discard</button><button class="btn btn--primary" type="button" data-action="toast" data-msg="Settings saved (simulated)">Save changes</button></div>`;
    if (state.settingsTab === 'users') body = `<h2>Users &amp; roles</h2><p class="page-sub">Admin, manager, agent and viewer access. Backend authorisation always enforces permissions independently of the UI.</p><div class="card card--flush mt-4"><table class="data-table"><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th></tr></thead><tbody><tr><td>Anand Rao</td><td>anand@example.in</td><td>${badge('Admin', 'blue')}</td><td>${badge('Active', 'green')}</td></tr><tr><td>Priya N</td><td>priya@example.in</td><td>${badge('Staff', 'neutral')}</td><td>${badge('Active', 'green')}</td></tr><tr><td>Madhuri V</td><td>madhuri@example.in</td><td>${badge('Viewer', 'neutral')}</td><td>${badge('Active', 'green')}</td></tr></tbody></table></div><div class="form-actions"><button class="btn btn--primary" type="button" data-action="toast" data-msg="Invite flow is out of scope">Invite user</button></div>`;
    if (state.settingsTab === 'languages') body = `<h2>Languages</h2><p class="page-sub">Supported languages and testing status.</p><div class="setting-block"><div class="row row--between"><div><div class="setting-title">Telugu</div><div class="setting-help">Default language · always on.</div></div>${badge('Active', 'green')}</div></div><div class="setting-block"><div class="row row--between"><div><div class="setting-title">English</div><div class="setting-help">Enabled after a successful test call.</div></div>${badge('Tested', 'green')}</div></div><div class="setting-block"><div class="row row--between"><div><div class="setting-title">Hindi</div><div class="setting-help">Requires a test call in Hindi before turning on.</div></div>${badge('Off', 'neutral')}</div></div><div class="form-actions"><button class="btn btn--primary" type="button" data-action="toast" data-msg="Language changes saved (simulated)">Save changes</button></div>`;
    if (state.settingsTab === 'callbacks') body = `<h2>Callback rules</h2><p class="page-sub">Automatic callbacks are off. Manual callbacks are the default.</p><div class="setting-block"><div class="setting-title">Automatic callbacks</div><div class="setting-help">Requires callback hours, a test callback and positive wallet balance.</div><div class="mt-2">${badge('Off — staff make every callback', 'neutral')}</div></div><div class="setting-block"><div class="setting-title">Callback hours</div><div class="form-grid mt-2"><div class="field"><label>From</label><input class="input" placeholder="Start time"></div><div class="field"><label>To</label><input class="input" placeholder="End time"></div></div></div><div class="form-actions"><button class="btn btn--primary" type="button" data-action="toast" data-msg="Callback rules saved (simulated)">Save changes</button></div>`;
    if (state.settingsTab === 'tickets') body = `<h2>Ticket rules</h2><p class="page-sub">Ticket response deadlines and repeat enquiry handling.</p><div class="setting-block"><div class="setting-title">Ticket due times</div><div class="setting-help">Due times are off by default. Requests show age only until configured.</div><div class="mt-2">${badge('Off', 'neutral')}</div></div><div class="setting-block"><div class="setting-title">Merge repeat enquiries</div><div class="setting-help">Combine repeat enquiries from the same caller within a time window.</div><select class="select mt-2" style="max-width:240px"><option>Off</option><option>Within 24 hours</option></select></div>`;
    if (state.settingsTab === 'scoring') body = `<h2>Enquiry scoring</h2><p class="page-sub">Weights and thresholds used to score callers. The score breakdown on customer profiles reflects these weights.</p><div class="form-grid mt-4"><div class="field"><label>House construction</label><input class="input" value="+45"></div><div class="field"><label>Estimate requested</label><input class="input" value="+20"></div><div class="field"><label>Quantity provided</label><input class="input" value="+10"></div><div class="field"><label>Call longer than 60 seconds</label><input class="input" value="+10"></div></div><div class="setting-block"><div class="setting-title">Score bands</div><div class="setting-help">Hot 70–100 · Warm 40–69 · Cold 1–39 · Closed 0</div></div><div class="form-actions"><button class="btn btn--primary" type="button" data-action="toast" data-msg="Scoring saved (simulated)">Save changes</button></div>`;
    if (state.settingsTab === 'notifications') body = `<h2>Notifications</h2><p class="page-sub">Alerts, digest and quiet hours.</p><div class="setting-block"><div class="setting-title">Who gets alerts</div><div class="setting-help">No alert contacts yet. Low credit, flagged calls and hot leads show only in the dashboard until contacts are added.</div></div><div class="setting-block"><div class="setting-title">Daily digest</div><div class="setting-help">Off by default. Sends once a day at the client-set time when enabled.</div><div class="mt-2">${badge('Off', 'neutral')}</div></div><div class="setting-block"><div class="setting-title">Quiet hours</div><div class="setting-help">Urgent alerts are never held during quiet hours.</div></div>`;
    if (state.settingsTab === 'recordings') body = `<h2>Recordings</h2><p class="page-sub">Audio is on demand by default. Free-plan storage is limited to 1 GB.</p><div class="setting-block"><div class="setting-title">Call audio</div><div class="setting-help">On request recommended. Starred-only and every-call options use more storage.</div><div class="choice-grid mt-3" style="grid-template-columns:1fr"><label class="choice-card is-selected"><input type="radio" name="audio" checked><b>On request (recommended)</b><span>Recordings load on demand; starred calls are kept for review.</span></label><label class="choice-card"><input type="radio" name="audio"><b>Starred only</b><span>Only starred recordings are archived.</span></label></div></div>`;
    if (state.settingsTab === 'privacy') body = `<h2>Privacy</h2><p class="page-sub">India DPDP obligations and sensitive-information handling.</p><div class="setting-block"><div class="setting-title">Mask phone numbers for viewers</div><div class="setting-help">Always on. Viewers see the last four digits only.</div><div class="mt-2">${badge('Always on', 'green')}</div></div><div class="setting-block"><div class="setting-title">Sensitive information</div><div class="setting-help">Card, OTP and password values are masked before a transcript is saved.</div></div><div class="setting-block"><div class="setting-title">Data requests</div><div class="setting-help">Admin can erase personal data on request; do-not-call is honoured before dialling.</div></div>`;
    if (state.settingsTab === 'audit') body = `<h2>Audit history</h2><p class="page-sub">Authorised changes and significant actions.</p><div class="card card--flush mt-4"><table class="data-table"><thead><tr><th>Time</th><th>Who</th><th>Action</th><th>Record</th></tr></thead><tbody><tr><td>10:42 AM</td><td>AI agent</td><td>Ticket created</td><td>T-1042</td></tr><tr><td>10:15 AM</td><td>Anand Rao</td><td>Catalog change saved</td><td>Legrand Myrius</td></tr><tr><td>09:50 AM</td><td>Priya N</td><td>Callback completed</td><td>F-198</td></tr><tr><td>Yesterday</td><td>Anand Rao</td><td>Version released</td><td>v12</td></tr></tbody></table></div>`;
    return `${pageHead('Settings', 'General, users, rules, notifications and privacy.', '')}
      <div class="settings-layout"><nav class="card settings-nav" aria-label="Settings sections">${sections.map(([k, l]) => `<button class="settings-nav__item ${state.settingsTab === k ? 'is-active' : ''}" type="button" data-action="settings-tab" data-tab="${k}">${esc(l)}</button>`).join('')}</nav><section class="card settings-content">${body}</section></div>`;
  }
  function setupView() {
    const items = [
      ['Business phone connected', 'Inbound number and deployment are active.', true, ''],
      ['Branch information imported', '4 branches imported; details still need confirmation.', true, ''],
      ['Product catalog imported', '24 catalog items imported from the price list.', true, ''],
      ['Confirm branch details', 'Confirm phone, address and landmark so the agent shares only checked information.', false, 'branches'],
      ['Confirm product prices and units', 'Unconfirmed prices are excluded from quotes until the unit is confirmed.', false, 'catalog'],
      ['Configure and test languages', 'Telugu is on; English tested; Hindi needs a test call.', false, 'settings'],
      ['Test and release your AI agent', 'Prepare staging knowledge and release when the checklist passes.', false, 'publish'],
    ];
    return `${pageHead('Complete your setup', 'Required items before go-live. Optional features stay off until configured.', `<a class="btn" href="#/today">Back to Today</a>`)}
      <div class="card setup-progress"><div class="row row--between"><div><h2 class="card__title">3 of 7 sections completed</h2><p class="card__sub">Optional features are never forced before using the core application.</p></div><span class="numeric" style="font-weight:600;color:var(--text-primary)">43%</span></div><div class="setup-progress__bar"><span style="width:43%"></span></div></div>
      <div class="card setup-list">${items.map(([title, text, done, href]) => `<div class="setup-row ${done ? 'is-done' : ''}"><span class="setup-row__icon">${done ? icon('check', 13) : ''}</span><div class="setup-row__body"><div class="setup-row__title">${esc(title)}</div><div class="setup-row__text">${esc(text)}</div></div><div class="setup-row__side">${done ? badge('Done', 'green') : `<a class="btn btn--sm" href="#/${href}">${href === 'publish' ? 'Set up' : 'Review'}</a>`}</div></div>`).join('')}</div>`;
  }
  function loginView() {
    return `<div class="login-wrap"><div class="login-card"><div class="login-brand"><span class="brand-mark">${icon('audio-lines', 20)}</span><h1 class="login-title">Sign in to your workspace</h1></div><form data-form="login"><div class="field"><label for="login-email">Email address</label><input class="input" id="login-email" type="email" value="anand@example.in" autocomplete="username"></div><div class="field"><label for="login-password">Password</label><input class="input" id="login-password" type="password" value="prototype" autocomplete="current-password"></div><button class="btn btn--primary btn--block mt-4" type="submit">Sign in</button></form><div class="login-foot"><a href="#/today">Forgot password?</a> · Prototype only — no real sign-in.</div></div></div>`;
  }

  /* ---------- Overlays: search, notifications, filters, more ---------- */
  function overlayHTML() {
    if (state.overlay === 'ticket') return ticketDrawerHTML();
    if (state.overlay === 'product') return productDrawerHTML();
    if (state.overlay === 'search') return `<div class="modal-backdrop" data-action="close-overlay"><div class="search-modal" role="dialog" aria-modal="true" aria-label="Search everything" onclick="event.stopPropagation()"><div class="search-modal__top">${icon('search', 18)}<input id="global-search" placeholder="Search everything..." value="${esc(state.searchQuery)}" aria-label="Search everything"><span class="kbd">Esc</span></div><div class="search-modal__body"><div class="search-group"><div class="search-group__label">Contacts</div><a class="search-row" href="#/contacts/k_ravi" data-action="close-overlay"><span class="search-row__ico">${icon('user', 15)}</span><span class="search-row__main"><div class="search-row__title">Ravi Kumar</div><div class="search-row__sub">${state.role === 'viewer' ? '•••• 4521' : '+91 98765 43210'}</div></span></a></div><div class="search-group"><div class="search-group__label">Tickets</div><a class="search-row" href="#/tickets" data-action="open-ticket" data-id="T-1042"><span class="search-row__ico">${icon('tickets', 15)}</span><span class="search-row__main"><div class="search-row__title">T-1042 · Electrical estimate request</div><div class="search-row__sub">Ravi Kumar · Urgent</div></span></a></div><div class="search-group"><div class="search-group__label">Products</div><a class="search-row" href="#/catalog" data-action="close-overlay"><span class="search-row__ico">${icon('package', 15)}</span><span class="search-row__main"><div class="search-row__title">Legrand / Myrius</div><div class="search-row__sub">₹165 per module · Confirmed</div></span></a></div><div class="search-group"><div class="search-group__label">Recent searches</div><a class="search-row" href="#/branches" data-action="close-overlay"><span class="search-row__ico">${icon('store', 15)}</span><span class="search-row__main"><div class="search-row__title">Lighting branch</div></span></a></div></div></div></div>`;
    if (state.overlay === 'notifications') return `<div class="drawer-backdrop" data-action="close-overlay"><aside class="drawer drawer--narrow" role="dialog" aria-modal="true" aria-label="Notifications" onclick="event.stopPropagation()"><div class="drawer__head"><div><h2 class="drawer__title">Notifications</h2><div class="drawer__sub">3 unread · click an item to open the record</div></div><button class="icon-btn" type="button" data-action="close-overlay" aria-label="Close">${icon('x', 18)}</button></div><div class="drawer__body"><div class="tabs-row"><button class="tab-btn is-active" type="button">All</button><button class="tab-btn" type="button">Unread</button><button class="tab-btn" type="button">Important</button></div><div class="timeline"><div class="tl-item"><div class="tl-dot"></div><div class="tl-body"><b>New estimate request</b>Ravi Kumar requested an electrical estimate.<div class="tl-time">5 minutes ago</div></div></div><div class="tl-item"><div class="tl-dot"></div><div class="tl-body"><b>Price mismatch detected</b>A call requires your review.<div class="tl-time">18 minutes ago</div></div></div><div class="tl-item"><div class="tl-dot"></div><div class="tl-body"><b>Callback requested</b>Customer requested a callback after lunch.<div class="tl-time">32 minutes ago</div></div></div><div class="tl-item"><div class="tl-dot" style="border-color:var(--border-strong)"></div><div class="tl-body"><b>Catalog changes saved</b>Your changes have not yet been released.<div class="tl-time">Yesterday</div></div></div></div></div><div class="drawer__foot"><button class="btn btn--block" type="button" data-action="toast" data-msg="All notifications marked read (simulated)">Mark all as read</button></div></aside></div>`;
    if (state.overlay === 'filters') return `<div class="drawer-backdrop" data-action="close-overlay"><aside class="drawer drawer--narrow" role="dialog" aria-modal="true" aria-label="Filters" onclick="event.stopPropagation()"><div class="drawer__head"><div><h2 class="drawer__title">Filters</h2><div class="drawer__sub">Narrow the list without losing your place.</div></div><button class="icon-btn" type="button" data-action="close-overlay" aria-label="Close">${icon('x', 18)}</button></div><div class="drawer__body"><div class="field"><label>Date range</label><select class="select"><option>Last 7 days</option><option>Today</option><option>Last 30 days</option></select></div><div class="field mt-3"><label>Category</label><select class="select"><option>Any category</option><option>Switches</option><option>Wires</option></select></div><div class="field mt-3"><label>Flags</label><label class="checkbox mt-2"><input type="checkbox" id="filter-flagged"> Flagged for review only</label></div><div class="field mt-3"><label class="checkbox"><input type="checkbox" id="filter-switches"> Switches only</label></div></div><div class="drawer__foot"><button class="btn" type="button" data-action="clear-filters">Clear all</button><button class="btn btn--primary" type="button" data-action="apply-filters">Apply filters</button></div></aside></div>`;
    if (state.overlay === 'more') return `<div class="modal-backdrop" data-action="close-overlay"><div class="modal" role="dialog" aria-modal="true" aria-label="More sections" onclick="event.stopPropagation()"><div class="modal__head"><div><h2 class="modal__title">More sections</h2><div class="modal__sub">Every section of the workspace.</div></div><button class="icon-btn" type="button" data-action="close-overlay" aria-label="Close">${icon('x', 18)}</button></div><div class="modal__body"><div class="row" style="display:grid;grid-template-columns:1fr 1fr;gap:8px">${[['contacts', 'Contacts', 'users'], ['review', 'Review queue', 'list-checks'], ['reports', 'Reports', 'chart'], ['catalog', 'Product catalog', 'package'], ['branches', 'Branches', 'store'], ['agent', 'AI agent', 'audio-lines'], ['staff', 'Staff & hours', 'contact'], ['billing', 'Billing', 'wallet'], ['settings', 'Settings', 'settings'], ['setup', 'Setup checklist', 'list-checks']].map(([k, l, ico]) => `<a class="menu-item" href="#/${k}" data-action="close-overlay">${icon(ico, 16)} ${l}</a>`).join('')}</div></div></div></div>`;
    return '';
  }
  function modalHTML() { return resolveModalHTML() || branchModalHTML() || pauseModalHTML() || topupModalHTML(); }

  /* ---------- Render + routing ---------- */
  function parseHash() {
    const raw = (location.hash || '#/today').replace(/^#\/?/, '');
    const parts = raw.split('/');
    const route = parts[0] || 'today';
    return { route, id: parts[1] || null };
  }
  const VALID = ['login', 'today', 'calls', 'call', 'tickets', 'contacts', 'followups', 'review', 'catalog', 'publish', 'branches', 'agent', 'staff', 'billing', 'reports', 'settings', 'setup'];
  function currentView() {
    switch (state.route) {
      case 'login': return loginView();
      case 'today': return todayView();
      case 'calls': return callsView();
      case 'call': return callDetailView(state.id || 'C-1050');
      case 'tickets': return ticketsView();
      case 'contacts': return state.id ? contactProfileView(state.id) : contactsView();
      case 'followups': return followupsView();
      case 'review': return reviewView();
      case 'catalog': return catalogView();
      case 'publish': return publishView();
      case 'branches': return branchesView();
      case 'agent': return agentView();
      case 'staff': return staffView();
      case 'billing': return billingView();
      case 'reports': return reportsView();
      case 'settings': return settingsView();
      case 'setup': return setupView();
      default: return todayView();
    }
  }
  function render(opts = {}) {
    const app = $('#app');
    if (state.route === 'login') {
      app.innerHTML = currentView();
      $('#overlay-root').innerHTML = '';
      $('#toast-root').innerHTML = '';
      return;
    }
    const y = opts.resetScroll ? 0 : window.scrollY;
    app.className = `app ${state.collapsed ? 'is-collapsed' : ''}`;
    app.innerHTML = `${sidebarHTML()}<div class="main">${topbarHTML()}<main class="page" id="main" tabindex="-1">${currentView()}</main><footer class="page-foot"><span>All times India Standard Time (IST, UTC+5:30). Synthetic sample data.</span><span>CallDesk prototype · Quiet Intelligence v1.0</span></footer></div>${mobileNavHTML()}${userMenuHTML()}`;
    $('#overlay-root').innerHTML = overlayHTML();
    const m = modalHTML();
    if (m) $('#overlay-root').insertAdjacentHTML('beforeend', m);
    if (opts.resetScroll) window.scrollTo(0, 0); else window.scrollTo(0, y);
    const q = $('#global-search'); if (q) { q.focus(); q.setSelectionRange(q.value.length, q.value.length); }
  }
  function navigate(hash, opts = {}) { if (location.hash === hash) render({ resetScroll: true }); else location.hash = hash; if (opts.closeOverlay !== false) { state.overlay = null; state.overlayId = null; state.menu = null; } }
  function toast(msg) {
    const root = $('#toast-root');
    root.innerHTML = `<div class="toast">${icon('check', 16)}<span>${esc(msg)}</span></div>`;
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => { root.innerHTML = ''; }, 2600);
  }

  /* ---------- Events ---------- */
  document.addEventListener('click', (e) => {
    const actionEl = e.target.closest('[data-action]');
    const action = actionEl ? actionEl.dataset.action : null;
    if (action) {
      switch (action) {
        case 'toggle-sidebar': state.collapsed = !state.collapsed; render({ resetScroll: false }); return;
        case 'toggle-user-menu': state.menu = state.menu === 'user' ? null : 'user'; render({ resetScroll: false }); return;
        case 'set-role': state.role = actionEl.dataset.role; state.menu = null; render({ resetScroll: false }); toast(`Previewing as ${ROLES[state.role].label}`); return;
        case 'open-search': state.overlay = 'search'; state.searchQuery = ''; render({ resetScroll: false }); return;
        case 'open-notifications': state.overlay = 'notifications'; render({ resetScroll: false }); return;
        case 'open-filters': state.overlay = 'filters'; render({ resetScroll: false }); return;
        case 'open-more': state.overlay = 'more'; render({ resetScroll: false }); return;
        case 'close-overlay': state.overlay = null; state.overlayId = null; render({ resetScroll: false }); return;
        case 'close-modal': state.modal = null; state.modalId = null; render({ resetScroll: false }); return;
        case 'toast': e.preventDefault(); toast(actionEl.dataset.msg || 'Done'); return;
        case 'open-call': e.preventDefault(); navigate(`#/call/${actionEl.dataset.id}`); return;
        case 'open-ticket': e.preventDefault(); state.overlay = 'ticket'; state.overlayId = actionEl.dataset.id; state.menu = null; render({ resetScroll: false }); return;
        case 'open-contact': e.preventDefault(); navigate(`#/contacts/${actionEl.dataset.id}`); return;
        case 'open-product': e.preventDefault(); state.overlay = 'product'; state.overlayId = actionEl.dataset.id; render({ resetScroll: false }); return;
        case 'open-resolve': state.modal = 'resolve'; state.modalId = actionEl.dataset.id; render({ resetScroll: false }); return;
        case 'open-branch': state.modal = 'branch'; state.modalId = actionEl.dataset.id; render({ resetScroll: false }); return;
        case 'open-pause': state.modal = 'pause'; render({ resetScroll: false }); return;
        case 'open-topup': state.modal = 'topup'; render({ resetScroll: false }); return;
        case 'confirm-resolve': state.modal = null; state.overlay = null; toast('Ticket resolved (simulated)'); render({ resetScroll: false }); return;
        case 'save-branch': state.modal = null; toast('Branch details saved (simulated)'); render({ resetScroll: false }); return;
        case 'confirm-pause': state.modal = null; toast('Agent paused (simulated)'); render({ resetScroll: false }); return;
        case 'confirm-topup': state.modal = null; toast('Top-up recorded (simulated)'); render({ resetScroll: false }); return;
        case 'save-product': state.overlay = null; toast('Product changes saved. These changes are not live yet.'); render({ resetScroll: false }); return;
        case 'confirm-release': {
          const ack = $('#release-ack');
          if (ack && !ack.checked) { toast('Please confirm the temporary service interruption first'); return; }
          toast('Agent version 13 released (simulated)'); state.publishStep = 1; render({ resetScroll: false }); return;
        }
        case 'publish-next': state.publishStep = Math.min(4, state.publishStep + 1); render({ resetScroll: true }); return;
        case 'publish-prev': state.publishStep = Math.max(1, state.publishStep - 1); render({ resetScroll: true }); return;
        case 'call-tab': state.callTab = actionEl.dataset.tab; render({ resetScroll: false }); return;
        case 'ticket-tab': state.ticketTab = actionEl.dataset.tab; render({ resetScroll: false }); return;
        case 'ticket-view': state.ticketView = actionEl.dataset.view; render({ resetScroll: false }); return;
        case 'follow-tab': state.followTab = actionEl.dataset.tab; render({ resetScroll: false }); return;
        case 'select-review': state.reviewId = actionEl.dataset.id; render({ resetScroll: false }); return;
        case 'catalog-tab': state.catalogTab = actionEl.dataset.tab; render({ resetScroll: false }); return;
        case 'agent-tab': state.agentTab = actionEl.dataset.tab; render({ resetScroll: false }); return;
        case 'staff-tab': state.staffTab = actionEl.dataset.tab; render({ resetScroll: false }); return;
        case 'report-tab': state.reportTab = actionEl.dataset.tab; render({ resetScroll: false }); return;
        case 'settings-tab': state.settingsTab = actionEl.dataset.tab; render({ resetScroll: false }); return;
        case 'go-staff-hours': state.staffTab = 'hours'; return;
        case 'remove-filter': state.callFilters = state.callFilters.filter((f) => f !== actionEl.dataset.filter); render({ resetScroll: false }); return;
        case 'clear-filters': state.callFilters = []; if (state.overlay === 'filters') state.overlay = null; render({ resetScroll: false }); return;
        case 'apply-filters': {
          const list = [];
          if ($('#filter-flagged') && $('#filter-flagged').checked) list.push('Flagged');
          if ($('#filter-switches') && $('#filter-switches').checked) list.push('Switches');
          state.callFilters = list; state.overlay = null; render({ resetScroll: false }); return;
        }
        default: break;
      }
    }
    if (actionEl && actionEl.closest('.drawer-backdrop') && actionEl.classList.contains('drawer-backdrop')) { state.overlay = null; render({ resetScroll: false }); return; }
    if (actionEl && actionEl.classList.contains('modal-backdrop')) { state.modal = null; render({ resetScroll: false }); return; }
    if (!e.target.closest('.menu-popover') && !e.target.closest('[data-action="toggle-user-menu"]') && state.menu === 'user') { state.menu = null; render({ resetScroll: false }); }
  });
  document.addEventListener('change', (e) => {
    if (e.target && e.target.id === 'global-search') { state.searchQuery = e.target.value; }
  });
  document.addEventListener('input', (e) => {
    if (e.target && e.target.id === 'call-search') { state.callQuery = e.target.value; const rows = callRows(); const tbody = $('.table-card tbody'); if (tbody) { tbody.innerHTML = rows.map((c) => `<tr class="is-clickable" data-action="open-call" data-id="${c.id}"><td><div class="cell-main">${esc(c.customer)}</div><div class="cell-sub">${esc(state.role === 'viewer' ? '•••• ' + String(c.phone).slice(-4) : c.phone)}</div></td><td>${esc(c.intent)}</td><td>${badge(c.outcome, c.outcome === 'Ticket created' ? 'blue' : c.outcome === 'Visit planned' ? 'green' : c.outcome === 'Abandoned' ? 'red' : 'neutral')}</td><td class="numeric">${esc(c.duration)}</td><td><div>${esc(c.time)}</div><div class="cell-sub">${esc(c.id)} · ${esc(c.lang)}</div></td><td>${c.review ? badge(c.review, c.review === 'Price mismatch' ? 'amber' : c.review === 'Complaint' || c.review === 'Negative sentiment' ? 'red' : 'neutral') : '<span class="muted">—</span>'}</td><td class="right">${icon('chevron-right', 16, 'chevron')}</td></tr>`).join(''); } }
  });
  document.addEventListener('submit', (e) => {
    if (e.target.matches('[data-form="login"]')) { e.preventDefault(); state.route = 'today'; state.id = null; location.hash = '#/today'; }
  });
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); state.overlay = 'search'; state.searchQuery = ''; render({ resetScroll: false }); }
    if (e.key === 'Escape') {
      if (state.overlay) { state.overlay = null; state.overlayId = null; render({ resetScroll: false }); }
      else if (state.modal) { state.modal = null; state.modalId = null; render({ resetScroll: false }); }
      else if (state.menu) { state.menu = null; render({ resetScroll: false }); }
    }
  });
  window.addEventListener('hashchange', () => {
    const { route, id } = parseHash();
    state.route = VALID.includes(route) ? route : 'today';
    state.id = id;
    state.overlay = null; state.overlayId = null; state.modal = null; state.modalId = null; state.menu = null;
    if (state.route === 'login') { render(); return; }
    render({ resetScroll: true });
  });
  const parsed = parseHash();
  state.route = VALID.includes(parsed.route) ? parsed.route : 'today';
  state.id = parsed.id;
  if (!location.hash) location.hash = '#/today';
  render({ resetScroll: true });
})();
