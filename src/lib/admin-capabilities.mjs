// Phase 6 capability matrix for editor, publish, settings and release controls.
// Pure ESM with no imports, no environment reads and no I/O. This module is
// separate from the frozen Phase 5 session.mjs CAPABILITIES object; server
// handlers and SQL remain the authoritative role check.

const ROLES = Object.freeze(['admin', 'manager', 'agent', 'viewer']);

export const PHASE6_CAPABILITIES = Object.freeze({
  manageCatalog: Object.freeze(['admin', 'manager']),
  manageBranches: Object.freeze(['admin', 'manager']),
  manageStaffHours: Object.freeze(['admin', 'manager']),
  manageSettings: Object.freeze(['admin', 'manager']),
  manageUsers: Object.freeze(['admin']),
  manageAgentModes: Object.freeze(['admin', 'manager']),
  manageRelease: Object.freeze(['admin', 'manager']),
  publishKnowledge: Object.freeze(['admin', 'manager']),
  viewPublish: Object.freeze(['admin', 'manager']),
  viewSettings: Object.freeze(['admin', 'manager']),
});

function isValidRole(role) {
  return typeof role === 'string' && ROLES.includes(role);
}

export function canManage(role, capability) {
  if (!isValidRole(role)) return false;
  if (typeof capability !== 'string') return false;
  if (!Object.prototype.hasOwnProperty.call(PHASE6_CAPABILITIES, capability)) return false;
  const allowed = PHASE6_CAPABILITIES[capability];
  return Array.isArray(allowed) && allowed.includes(role);
}

export function isManagerOrAdmin(role) {
  return role === 'admin' || role === 'manager';
}

export function isAdmin(role) {
  return role === 'admin';
}
