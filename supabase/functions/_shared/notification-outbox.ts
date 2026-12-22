/**
 * Notification outbox drain shared by Phase 8 alert/heartbeat jobs
 * (TICKET-04, PIPE-12, JOB-02, T-8-09, T-8-10).
 *
 * Erasable TypeScript only: no enums, no namespaces, no Node/Deno imports,
 * no environment reads, no network calls and no logging. All store and email
 * behaviour arrives through injected ports.
 *
 * Flow: claim pending notifications (RPC phase8_claim_notifications), read
 * the allowlisted settings.alert_email, then for each claimed row:
 *   - if reading alert_email fails (throws or returns a failed/malformed
 *     result), leave rows in the sending state for the stale-reset retry path
 *     and count them as failed (never permanently not_configured);
 *   - if the recipient is blank or the email sender is unavailable, record
 *     not_configured with sent=false and make ZERO provider calls;
 *   - otherwise send one email with a fixed subject derived from the
 *     notification kind and the row body text, recording provider_accepted
 *     (sent=true), not_configured (sent=false) or failed (sent=false);
 *   - per-row errors are caught and recorded as failed; nothing throws.
 *
 * Only counts { sent, not_configured, failed } are returned; bodies, kinds,
 * recipients and provider details are never echoed or logged.
 */

export type NotificationDeliveryStatus =
  | 'provider_accepted'
  | 'not_configured'
  | 'failed';

export interface ClaimedNotification {
  id: number;
  kind: string;
  ref_id: string | null;
  body: string;
}

export interface NotificationOutboxStore {
  claimPendingNotifications(limit: number): Promise<unknown>;
  getAlertEmail(): Promise<unknown>;
  finishNotification(
    id: number,
    status: NotificationDeliveryStatus,
    sent: boolean,
  ): Promise<unknown>;
}

export interface OutboxEmailSender {
  available?: boolean;
  send(input: {
    to: string;
    subject: string;
    text: string;
  }): Promise<unknown>;
}

export interface OutboxDrainCounts {
  sent: number;
  not_configured: number;
  failed: number;
}

export const NOTIFICATION_SUBJECT_LABELS = Object.freeze({
  job: 'Scheduled job alert',
  retry: 'Call result retry alert',
  request: 'Request alert',
  credit: 'Credit alert',
  storage: 'Storage alert',
  digest: 'Daily summary',
  callback: 'Callback alert',
  generic: 'Dashboard alert',
});

export function clampOutboxBatchLimit(limit: unknown): number {
  let value = 50;
  if (typeof limit === 'number' && Number.isFinite(limit)) {
    value = Math.trunc(limit);
  }
  return Math.min(Math.max(value, 1), 50);
}

export function notificationSubjectForKind(kind: unknown): string {
  const value =
    typeof kind === 'string' ? kind.trim().toLowerCase() : '';
  if (value.length === 0) return NOTIFICATION_SUBJECT_LABELS.generic;

  if (
    value === 'job_failed' ||
    value === 'job_missed' ||
    value === 'capacity_alert' ||
    value.includes('job')
  ) {
    return NOTIFICATION_SUBJECT_LABELS.job;
  }
  if (
    value === 'retry_exhausted' ||
    value.includes('retry') ||
    value.includes('exhaust')
  ) {
    return NOTIFICATION_SUBJECT_LABELS.retry;
  }
  if (
    value === 'daily_digest' ||
    value.includes('digest')
  ) {
    return NOTIFICATION_SUBJECT_LABELS.digest;
  }
  if (value.includes('callback')) {
    return NOTIFICATION_SUBJECT_LABELS.callback;
  }
  if (
    value.includes('wallet') ||
    value.includes('credit') ||
    value.includes('balance')
  ) {
    return NOTIFICATION_SUBJECT_LABELS.credit;
  }
  if (
    value === 'storage_alert' ||
    value.includes('storage') ||
    value.includes('archive') ||
    value.includes('maintenance')
  ) {
    return NOTIFICATION_SUBJECT_LABELS.storage;
  }
  if (
    value.includes('ticket') ||
    value.includes('request') ||
    value === 'assignee_deactivated'
  ) {
    return NOTIFICATION_SUBJECT_LABELS.request;
  }
  return NOTIFICATION_SUBJECT_LABELS.generic;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function toFiniteId(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.trunc(value);
  if (typeof value === 'string' && /^[0-9]+$/.test(value.trim())) {
    const parsed = Number(value.trim());
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return null;
}

function extractClaimedRows(result: unknown): Record<string, unknown>[] {
  if (Array.isArray(result)) {
    return result.filter(isPlainObject);
  }
  if (!isPlainObject(result)) return [];
  if (result.ok === false) return [];
  const candidates = [result.rows, result.notifications, result.claimed, result.data];
  for (const candidate of candidates) {
    if (Array.isArray(candidate)) return candidate.filter(isPlainObject);
  }
  return [];
}

function normaliseClaimedRow(row: Record<string, unknown>): ClaimedNotification | null {
  const id = toFiniteId(row.id);
  if (id === null) return null;
  const kind =
    typeof row.kind === 'string' && row.kind.trim().length > 0
      ? row.kind.trim()
      : 'unknown';
  const refId =
    typeof row.ref_id === 'string'
      ? row.ref_id
      : row.ref_id === null || row.ref_id === undefined
        ? null
        : String(row.ref_id);
  const body = typeof row.body === 'string' ? row.body : '';
  return { id, kind, ref_id: refId, body };
}

type AlertEmailRead =
  | { ok: true; email: string | null }
  | { ok: false };

function parseAlertEmailResult(result: unknown): AlertEmailRead {
  if (typeof result === 'string') {
    const trimmed = result.trim();
    return { ok: true, email: trimmed.length > 0 ? trimmed : null };
  }
  if (!isPlainObject(result)) return { ok: false };
  if (result.ok === false) return { ok: false };
  const raw =
    typeof result.email === 'string'
      ? result.email
      : typeof result.alert_email === 'string'
        ? result.alert_email
        : result.email === null || result.alert_email === null
          ? ''
          : null;
  if (raw === null) {
    // Missing email keys on a successful response is a valid unconfigured
    // settings row only when the object explicitly carries ok: true.
    return result.ok === true ? { ok: true, email: null } : { ok: false };
  }
  const trimmed = raw.trim();
  return { ok: true, email: trimmed.length > 0 ? trimmed : null };
}

function isSenderUsable(sender: unknown): sender is OutboxEmailSender {
  if (sender === null || typeof sender !== 'object') return false;
  const candidate = sender as OutboxEmailSender;
  if (typeof candidate.send !== 'function') return false;
  if (candidate.available === false) return false;
  return true;
}

export async function drainNotificationOutbox(deps: {
  store: NotificationOutboxStore;
  emailSender?: OutboxEmailSender | null;
  batchLimit?: number;
}): Promise<OutboxDrainCounts> {
  const counts: OutboxDrainCounts = { sent: 0, not_configured: 0, failed: 0 };
  try {
    if (!deps || !deps.store || typeof deps.store.claimPendingNotifications !== 'function') {
      return counts;
    }
    const limit = clampOutboxBatchLimit(deps.batchLimit);

    let claimResult: unknown;
    try {
      claimResult = await deps.store.claimPendingNotifications(limit);
    } catch {
      return counts;
    }

    const rows: ClaimedNotification[] = [];
    for (const raw of extractClaimedRows(claimResult)) {
      const row = normaliseClaimedRow(raw);
      if (row !== null) rows.push(row);
    }
    if (rows.length === 0) return counts;

    let recipient: string | null = null;
    let recipientReadOk = true;
    if (typeof deps.store.getAlertEmail === 'function') {
      try {
        const parsedEmail = parseAlertEmailResult(await deps.store.getAlertEmail());
        if (parsedEmail.ok) {
          recipient = parsedEmail.email;
        } else {
          recipientReadOk = false;
        }
      } catch {
        recipientReadOk = false;
      }
    }

    if (!recipientReadOk) {
      // Transient settings read failure: do not finalize claimed rows as
      // not_configured. Leave them in 'sending' so phase8_claim_notifications
      // resets stale sending rows back to pending for retry.
      for (const row of rows) {
        counts.failed += 1;
      }
      return counts;
    }

    const senderUsable = isSenderUsable(deps.emailSender);
    const emailSender = senderUsable ? (deps.emailSender as OutboxEmailSender) : null;

    for (const row of rows) {
      let status: NotificationDeliveryStatus = 'failed';
      let sent = false;

      if (recipient === null || emailSender === null) {
        status = 'not_configured';
        sent = false;
      } else {
        try {
          const result = await emailSender.send({
            to: recipient,
            subject: notificationSubjectForKind(row.kind),
            text: row.body,
          });
          if (
            isPlainObject(result) &&
            result.ok === true &&
            result.status === 'provider_accepted'
          ) {
            status = 'provider_accepted';
            sent = true;
          } else if (isPlainObject(result) && result.status === 'not_configured') {
            status = 'not_configured';
            sent = false;
          } else {
            status = 'failed';
            sent = false;
          }
        } catch {
          status = 'failed';
          sent = false;
        }
      }

      try {
        if (deps.store && typeof deps.store.finishNotification === 'function') {
          await deps.store.finishNotification(row.id, status, sent);
        }
      } catch {
        // Delivery outcome counts remain safe even if bookkeeping fails.
      }

      if (status === 'provider_accepted') {
        counts.sent += 1;
      } else if (status === 'not_configured') {
        counts.not_configured += 1;
      } else {
        counts.failed += 1;
      }
    }
  } catch {
    return counts;
  }
  return counts;
}
