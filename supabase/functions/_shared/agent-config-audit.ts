/**
 * Pure LIVE-03 agent live-config auditor (Phase 4, Plan 04-03).
 *
 * Validates an exported or expected agent configuration snapshot against the
 * only live behaviour allowed by LIVE-03, LIVE-01 and LIVE-07:
 *   - exactly one enabled custom API tool named create_ticket, POST to a valid
 *     placeholder-aware https live route, x-tool-secret auth header, Max wait
 *     1..3000 ms, calm failure sentence and ticket_number reply variable;
 *   - no branch/price lookup, callback or other custom tool;
 *   - built-in tools locked to end_interaction, handle_voicemail and
 *     change_output_language (query_knowledge_base and call_transfer off and
 *     unknown built-ins rejected);
 *   - no on-end hook and no live transfer;
 *   - exact 26 output variables from agent-variables.ts;
 *   - start hook null for launch_hook_off, or a complete on_start nine-variable
 *     hook for hook_probe;
 *   - no inline secret value key anywhere in the config.
 *
 * Faithful hosted config aliases are accepted with canonical keys taking
 * precedence. Erasable TypeScript only: no Node imports, no environment
 * reads, no I/O and no logging. Never throws; violations are deterministic
 * reason codes and the summary contains safe names only - never config
 * values, URLs or secrets.
 */

import { CALM_FAILURE_REPLY } from './tool-request.ts';
import { OUTPUT_VARIABLE_NAMES } from './agent-variables.ts';

export interface AuditSummary {
  custom_tools: string[];
  start_hook_attached: boolean;
  on_end_hook_present: boolean;
  builtin_enabled: string[];
}

export interface AuditResult {
  ok: boolean;
  violations: string[];
  summary: AuditSummary;
}

const EXPECTED_CREATE_TOOL_URL_SUFFIX = '/functions/v1/live-call/tool-create-ticket';
const EXPECTED_HOOK_URL_SUFFIX = '/functions/v1/live-call/caller-context';
const EXPECTED_HOOK_VARIABLES: string[] = [
  'caller_name',
  'caller_known',
  'language',
  'previous_summary',
  'open_ticket',
  'business_status',
  'transfer_available',
  'transfer_number',
  'is_blocked',
];
const ALLOWED_BUILTINS: string[] = [
  'end_interaction',
  'handle_voicemail',
  'change_output_language',
];
const FORBIDDEN_BUILTINS: string[] = ['query_knowledge_base', 'call_transfer'];
const SAFE_NAME_RE = /^[a-z0-9_]{1,40}$/i;
// Broad key-name match for inline-secret detection, paired with an explicit
// metadata allowlist so documented non-secret config keys stay accepted.
const INLINE_SECRET_KEY_RE =
  /(secret|api[_-]?key|token|passwd|password|bearer|authorization|cookie|credential)/i;
const INLINE_SECRET_METADATA_KEYS = new Set<string>([
  'secret_env',
  'secret_name',
  'secret_ref',
  'secret_key_env',
  'header_name',
  'header_names',
  'type',
  'auth_type',
  'token_type',
  'authorization_type',
  'location',
  'variable_names',
  'output_variables',
  'username',
]);
// Any non-empty string inside an auth/headers container (other than allowed
// metadata) is treated as an inline secret value.
const SENSITIVE_CONTAINER_KEYS = new Set<string>([
  'auth',
  'headers',
  'header',
  'webhook_headers',
  'request_headers',
]);
const CONCRETE_SUPABASE_HOST_RE = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?\.supabase\.co$/;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function emptySummary(): AuditSummary {
  return {
    custom_tools: [],
    start_hook_attached: false,
    on_end_hook_present: false,
    builtin_enabled: [],
  };
}

function pickAlias(
  config: Record<string, unknown>,
  canonical: string,
  aliases: string[],
): unknown {
  if (Object.prototype.hasOwnProperty.call(config, canonical)) return config[canonical];
  for (const alias of aliases) {
    if (Object.prototype.hasOwnProperty.call(config, alias)) return config[alias];
  }
  return undefined;
}

function toolEntryName(entry: Record<string, unknown>): string {
  const canonical = entry.name;
  if (typeof canonical === 'string' && canonical.trim() !== '') return canonical.trim();
  const alias = entry.tool_name;
  if (typeof alias === 'string' && alias.trim() !== '') return alias.trim();
  return '';
}

function isValidHttpsRouteUrl(raw: unknown, suffix: string): boolean {
  if (typeof raw !== 'string') return false;
  const value = raw.trim();
  if (!value.startsWith('https://')) return false;
  const rest = value.slice('https://'.length);
  if (rest.length === 0) return false;
  if (/\s/.test(rest)) return false;
  if (rest.includes('@') || rest.includes('?') || rest.includes('#')) return false;
  const slashIndex = rest.indexOf('/');
  const host = (slashIndex === -1 ? rest : rest.slice(0, slashIndex)).toLowerCase();
  const pathAfterHost = slashIndex === -1 ? '' : rest.slice(slashIndex);
  if (host.length === 0 || host.includes(':')) return false;
  if (host === '<project-ref>.supabase.co') {
    return pathAfterHost.endsWith(suffix);
  }
  if (!CONCRETE_SUPABASE_HOST_RE.test(host)) return false;
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:') return false;
  if (parsed.hostname.toLowerCase() !== host) return false;
  if (parsed.username !== '' || parsed.password !== '') return false;
  if (parsed.port !== '') return false;
  if (parsed.search !== '' || parsed.hash !== '') return false;
  return parsed.pathname.endsWith(suffix);
}

function isValidSecretAuth(auth: unknown): boolean {
  if (!isPlainObject(auth)) return false;
  const type = typeof auth.type === 'string' ? auth.type.trim().toLowerCase() : '';
  const headerName =
    typeof auth.header_name === 'string' ? auth.header_name.trim().toLowerCase() : '';
  const typeOk = type === 'api_key' || type === 'custom_header';
  return typeOk && headerName === 'x-tool-secret';
}

function extractObjectNameArray(values: unknown[]): string[] | null {
  const names: string[] = [];
  for (const item of values) {
    if (!isPlainObject(item)) return null;
    if (typeof item.name !== 'string' || item.name.trim() === '') return null;
    names.push(item.name.trim());
  }
  return names;
}

function hasExactNameSet(names: string[]): boolean {
  if (names.length !== OUTPUT_VARIABLE_NAMES.length) return false;
  const expected = new Set(OUTPUT_VARIABLE_NAMES);
  const seen = new Set<string>();
  for (const name of names) {
    if (!expected.has(name) || seen.has(name)) return false;
    seen.add(name);
  }
  return seen.size === expected.size;
}

function isValidOutputVariables(value: unknown): boolean {
  if (Array.isArray(value)) {
    if (value.length === 0) return false;
    if (value.every((item) => typeof item === 'string')) {
      if (value.length !== OUTPUT_VARIABLE_NAMES.length) return false;
      for (let i = 0; i < OUTPUT_VARIABLE_NAMES.length; i += 1) {
        if (value[i] !== OUTPUT_VARIABLE_NAMES[i]) return false;
      }
      return true;
    }
    if (value.every((item) => isPlainObject(item))) {
      const names = extractObjectNameArray(value);
      if (names === null) return false;
      return hasExactNameSet(names);
    }
    return false;
  }
  if (isPlainObject(value)) {
    return hasExactNameSet(Object.keys(value));
  }
  return false;
}

function containsInlineSecret(
  value: unknown,
  seen: WeakSet<object>,
  sensitiveParent = false,
): boolean {
  if (value === null || typeof value !== 'object') return false;
  if (seen.has(value)) return false;
  seen.add(value);
  try {
    if (Array.isArray(value)) {
      for (const item of value) {
        if (typeof item === 'string') {
          if (sensitiveParent && item.trim() !== '') return true;
          continue;
        }
        if (containsInlineSecret(item, seen, sensitiveParent)) return true;
      }
      return false;
    }
    const record = value as Record<string, unknown>;
    for (const key of Object.keys(record)) {
      const entry = record[key];
      const normalizedKey = key.trim().toLowerCase();
      const isMetadata = INLINE_SECRET_METADATA_KEYS.has(normalizedKey);
      if (typeof entry === 'string') {
        if (entry.trim() === '' || isMetadata) continue;
        if (INLINE_SECRET_KEY_RE.test(key) || sensitiveParent) return true;
        continue;
      }
      if (entry !== null && typeof entry === 'object') {
        const childSensitive =
          !isMetadata &&
          (sensitiveParent || SENSITIVE_CONTAINER_KEYS.has(normalizedKey));
        if (containsInlineSecret(entry, seen, childSensitive)) return true;
      }
    }
    return false;
  } finally {
    seen.delete(value);
  }
}

function isTransferSafe(value: unknown): boolean {
  if (value === null || value === undefined || value === false) return true;
  if (isPlainObject(value) && value.enabled === false) return true;
  return false;
}

/**
 * Audit one agent live-config snapshot for a profile. Returns
 * `{ ok, violations, summary }`; `ok` is true only when no violations exist.
 */
export function auditAgentLiveConfig(
  config: unknown,
  profile: 'launch_hook_off' | 'hook_probe',
): AuditResult {
  const summary = emptySummary();
  try {
    if (
      !isPlainObject(config) ||
      (profile !== 'launch_hook_off' && profile !== 'hook_probe')
    ) {
      return { ok: false, violations: ['invalid_config'], summary };
    }

    const violations: string[] = [];
    const add = (code: string): void => {
      if (!violations.includes(code)) violations.push(code);
    };

    if (containsInlineSecret(config, new WeakSet<object>())) {
      add('inline_secret_present');
    }

    // Custom / API tools: create_ticket is the only allowed live tool.
    const customToolsValue = pickAlias(config, 'custom_tools', ['tools', 'api_tools']);
    const declaredToolNames = new Set<string>();
    const createTicketEntries: Record<string, unknown>[] = [];
    if (Array.isArray(customToolsValue)) {
      for (const entry of customToolsValue) {
        if (!isPlainObject(entry)) {
          add('unexpected_tool:invalid');
          continue;
        }
        const rawName = toolEntryName(entry);
        const safe = rawName !== '' && SAFE_NAME_RE.test(rawName);
        const displayName = safe ? rawName : 'invalid';
        if (safe) declaredToolNames.add(rawName);
        if (rawName === 'create_ticket' && safe) {
          createTicketEntries.push(entry);
        }
        if (entry.enabled !== false) {
          if (!(rawName === 'create_ticket' && safe)) {
            add(`unexpected_tool:${displayName}`);
          }
        }
      }
    }
    summary.custom_tools = [...declaredToolNames].sort();

    if (createTicketEntries.length !== 1) {
      add('missing_create_ticket');
    } else {
      const tool = createTicketEntries[0];
      if (tool.enabled !== true) {
        add('missing_create_ticket');
      } else {
        if (!(typeof tool.method === 'string' && tool.method.trim().toUpperCase() === 'POST')) {
          add('create_ticket_method_invalid');
        }
        if (!isValidHttpsRouteUrl(tool.url, EXPECTED_CREATE_TOOL_URL_SUFFIX)) {
          add('create_ticket_url_invalid');
        }
        if (!isValidSecretAuth(tool.auth)) add('create_ticket_auth_invalid');
        if (
          !(
            typeof tool.max_wait_ms === 'number' &&
            Number.isFinite(tool.max_wait_ms) &&
            tool.max_wait_ms >= 1 &&
            tool.max_wait_ms <= 3000
          )
        ) {
          add('create_ticket_max_wait_invalid');
        }
        if (
          !(
            typeof tool.if_it_fails === 'string' &&
            tool.if_it_fails.trim() === CALM_FAILURE_REPLY
          )
        ) {
          add('create_ticket_failure_wording_invalid');
        }
        if (
          !(
            typeof tool.save_reply_into_variable === 'string' &&
            tool.save_reply_into_variable.trim() === 'ticket_number'
          )
        ) {
          add('create_ticket_reply_variable_invalid');
        }
      }
    }

    // Built-in tools: only the three allowed built-ins may be enabled.
    const builtinsValue = pickAlias(config, 'built_in_tools', ['builtin_tools']);
    const enabledBuiltins = new Set<string>();
    if (isPlainObject(builtinsValue)) {
      for (const key of Object.keys(builtinsValue)) {
        if (builtinsValue[key] !== true) continue;
        if (SAFE_NAME_RE.test(key)) {
          enabledBuiltins.add(key);
          if (FORBIDDEN_BUILTINS.includes(key) || !ALLOWED_BUILTINS.includes(key)) {
            add(`unexpected_builtin:${key}`);
          }
        } else {
          add('unexpected_builtin:invalid');
        }
      }
    }
    summary.builtin_enabled = [...enabledBuiltins].sort();

    // No on-end hook under any hosted alias.
    let onEndPresent = false;
    for (const key of ['on_end_hook', 'on_end_config', 'on_end']) {
      if (Object.prototype.hasOwnProperty.call(config, key)) {
        const value = config[key];
        if (value !== null && value !== undefined) onEndPresent = true;
      }
    }
    summary.on_end_hook_present = onEndPresent;
    if (onEndPresent) add('on_end_hook_present');

    // Transfer must be null/absent or explicitly disabled.
    const transferValue = pickAlias(config, 'transfer', ['call_transfer_config']);
    if (!isTransferSafe(transferValue)) add('transfer_live_unexpected');

    // Exact 26-variable output contract.
    if (
      !Object.prototype.hasOwnProperty.call(config, 'output_variables') ||
      !isValidOutputVariables(config.output_variables)
    ) {
      add('output_variable_contract_mismatch');
    }

    // Start hook: null on launch, complete nine-variable on_start hook on probe.
    const startHookValue = pickAlias(config, 'start_hook', ['on_start_config']);
    summary.start_hook_attached =
      isPlainObject(startHookValue) && startHookValue.attached !== false;
    if (profile === 'launch_hook_off') {
      if (startHookValue !== null && startHookValue !== undefined) {
        add('start_hook_attached_on_launch');
      }
    } else if (!isPlainObject(startHookValue) || startHookValue.attached === false) {
      add('start_hook_missing');
    } else {
      const hook = startHookValue;
      if (!(typeof hook.timing === 'string' && hook.timing.trim().toLowerCase() === 'on_start')) {
        add('start_hook_timing_invalid');
      }
      if (!(typeof hook.method === 'string' && hook.method.trim().toUpperCase() === 'POST')) {
        add('start_hook_method_invalid');
      }
      if (!isValidHttpsRouteUrl(hook.url, EXPECTED_HOOK_URL_SUFFIX)) {
        add('start_hook_url_invalid');
      }
      if (!isValidSecretAuth(hook.auth)) add('start_hook_auth_invalid');
      const vars = hook.variables;
      const varsOk =
        Array.isArray(vars) &&
        vars.length === EXPECTED_HOOK_VARIABLES.length &&
        EXPECTED_HOOK_VARIABLES.every((name, index) => vars[index] === name);
      if (!varsOk) add('start_hook_variables_invalid');
    }

    return { ok: violations.length === 0, violations, summary };
  } catch {
    return { ok: false, violations: ['invalid_config'], summary: emptySummary() };
  }
}
