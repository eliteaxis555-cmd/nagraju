/**
 * Phase 8 reconcile rules (PIPE-13, PIPE-15, PRIV-04, T-8-21).
 *
 * Pure erasable TypeScript only: no enums, no namespaces, no Node/Deno
 * imports, no environment reads, no network calls, no logging and no table
 * access. Maps a confirmed Sarvam analytics interaction item to the minimal
 * webhook-shaped payload accepted by `normaliseInboundPayload`.
 *
 * Safety contract:
 *   - accepts an interaction id from `interaction_id` or `id` and requires a
 *     nonblank `channel_direction` equal to `inbound` (non-inbound items are
 *     skipped with reason `not_inbound`; missing/malformed fields return
 *     reason `malformed`);
 *   - maps only allowlisted fields: interaction/application/deployment ids,
 *     `user_contact` -> `user_phone_number`, `started_at`/`created_at` ->
 *     `start_datetime`, `ended_at` -> `end_datetime`, `duration`/
 *     `duration_seconds` -> `duration`, `transcript` ->
 *     `interaction_transcript`, `agent_variables` ->
 *     `output_agent_variables`, `ended_by` -> `metadata.end_reason`, and
 *     `language`/metadata language -> `language`, plus `agent_phone_number`
 *     from the caller's configured business number;
 *   - drops every other provider field, returns missing values as null/empty
 *     so the normaliser marks extraction missing instead of inventing data,
 *     and never places phone numbers, transcripts or `user_contact` in error
 *     values or logs (nothing is logged).
 */

export interface ReconcileMapContext {
  appId?: unknown;
  businessNumber?: unknown;
}

export interface ReconcileMappedPayload {
  interaction_id: string;
  app_id: string | null;
  app_version: unknown;
  deployment_id: string | null;
  user_phone_number: string | null;
  agent_phone_number: string | null;
  start_datetime: unknown;
  end_datetime: unknown;
  duration: unknown;
  interaction_transcript: unknown;
  output_agent_variables: unknown;
  language: string | null;
  metadata: Record<string, unknown>;
}

export type ReconcileMapResult =
  | { ok: true; payload: ReconcileMappedPayload }
  | { ok: false; reason: 'malformed' | 'not_inbound' };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function trimmedString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function firstNonBlankString(values: unknown[]): string | null {
  for (const value of values) {
    if (typeof value === 'string') {
      const trimmed = value.trim();
      if (trimmed.length > 0) return trimmed;
    }
  }
  return null;
}

function stringOrNull(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function scalarOrNull(value: unknown): string | number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  return null;
}

/**
 * Map one allowlisted Sarvam analytics interaction to a minimal inbound
 * webhook-shaped payload. Never throws and never echoes provider values in a
 * failure result.
 */
export function mapReconcileInteraction(
  raw: unknown,
  context?: ReconcileMapContext | null,
): ReconcileMapResult {
  if (!isPlainObject(raw)) return { ok: false, reason: 'malformed' };

  const interactionId = firstNonBlankString([raw.interaction_id, raw.id]);
  if (interactionId === null) return { ok: false, reason: 'malformed' };

  const directionRaw = raw.channel_direction;
  if (typeof directionRaw !== 'string' || directionRaw.trim().length === 0) {
    return { ok: false, reason: 'malformed' };
  }
  if (directionRaw.trim().toLowerCase() !== 'inbound') {
    return { ok: false, reason: 'not_inbound' };
  }

  const ctx = isPlainObject(context) ? (context as Record<string, unknown>) : {};

  const appId =
    firstNonBlankString([raw.app_id]) ?? firstNonBlankString([ctx.appId]);
  const deploymentId = stringOrNull(raw.deployment_id);
  const appVersion = scalarOrNull(raw.app_version);

  const userPhone =
    typeof raw.user_contact === 'string' && raw.user_contact.trim().length > 0
      ? raw.user_contact.trim()
      : null;
  const businessNumber = firstNonBlankString([ctx.businessNumber]);

  const startSource =
    raw.started_at !== undefined && raw.started_at !== null
      ? raw.started_at
      : raw.created_at;
  const startDatetime = scalarOrNull(startSource);
  const endDatetime = scalarOrNull(raw.ended_at);

  const durationSource =
    raw.duration !== undefined && raw.duration !== null
      ? raw.duration
      : raw.duration_seconds;
  const duration = scalarOrNull(durationSource);

  const transcript =
    raw.transcript !== undefined && raw.transcript !== null ? raw.transcript : null;
  const agentVariables = isPlainObject(raw.agent_variables)
    ? raw.agent_variables
    : null;
  const rawMetadata = isPlainObject(raw.metadata) ? raw.metadata : {};
  const endedBy = firstNonBlankString([
    raw.ended_by,
    rawMetadata.end_reason,
    rawMetadata.ended_by,
  ]);
  const language =
    firstNonBlankString([
      raw.language,
      raw.language_name,
      rawMetadata.language,
      rawMetadata.language_name,
    ])?.slice(0, 40) ?? null;
  const metadata = endedBy !== null ? { end_reason: endedBy } : {};

  return {
    ok: true,
    payload: {
      interaction_id: interactionId,
      app_id: appId,
      app_version: appVersion,
      deployment_id: deploymentId,
      user_phone_number: userPhone,
      agent_phone_number: businessNumber,
      start_datetime: startDatetime,
      end_datetime: endDatetime,
      duration,
      interaction_transcript: transcript,
      output_agent_variables: agentVariables,
      language,
      metadata,
    },
  };
}

/** Reconcile analytics interaction channel direction allowlist. */
export const RECONCILE_INBOUND_DIRECTION = 'inbound';

/** Fixed skip reason vocabulary (never PII/provider text). */
export const RECONCILE_SKIP_REASONS = Object.freeze([
  'malformed',
  'not_inbound',
]);

/** True when the raw interaction claims a nonblank inbound direction. */
export function isInboundInteraction(raw: unknown): boolean {
  if (!isPlainObject(raw)) return false;
  const direction = trimmedString(raw.channel_direction);
  return direction.length > 0 && direction.toLowerCase() === RECONCILE_INBOUND_DIRECTION;
}
