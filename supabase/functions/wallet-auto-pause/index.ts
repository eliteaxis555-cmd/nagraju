/**
 * wallet-auto-pause Edge Function (Phase 8 wallet guard extension, WALLET-03).
 *
 * Route: POST /functions/v1/wallet-auto-pause
 *
 * Cron-only endpoint authenticated by a constant-time compare of the
 * x-cron-secret header against the Edge secret CRON_SECRET. Deploy with
 * Supabase JWT verification disabled (--no-verify-jwt); no Supabase JWT is
 * read or checked here. Non-POST methods return 405 with Allow: POST.
 *
 * Behaviour (runs every minute from the phase8-wallet-auto-pause cron):
 *   1. Calls phase8_wallet_pause_decision(now):
 *        - action 'pause'  when wallet balance <= -negative_grace and the
 *          deployment is active
 *        - action 'resume' when the deployment was auto-paused and a top-up
 *          raised the balance above -negative_grace
 *        - action 'clear'  when the auto-pause flag is stale but the
 *          deployment is already active
 *        - action 'none'   otherwise
 *   2. For pause/resume, calls the Sarvam deployment status API
 *      (PUT .../deployments/{id}/status {action}) with the server-side
 *      SARVAM_API_KEY. Provider errors never fail the cron response; the
 *      failure is recorded by phase8_wallet_pause_apply for the admin alert.
 *   3. Calls phase8_wallet_pause_apply(now, action, applied, observed) to
 *      update settings.deployment_status / settings.wallet_auto_paused and
 *      write the audit + notification rows.
 *
 * A manual admin pause is never auto-resumed: the decision only resumes when
 * settings.wallet_auto_paused is true.
 *
 * Edge secret names used (values are read from the runtime environment and
 * never logged, echoed, interpolated or placed in responses):
 *   - SUPABASE_URL
 *   - SUPABASE_SERVICE_ROLE_KEY
 *   - CRON_SECRET
 *   - SARVAM_API_KEY (optional; blank -> honest provider_configured:false)
 */

import { createClient } from 'npm:@supabase/supabase-js@2.120.1';

const supabaseUrl = Deno.env.get('SUPABASE_URL');
const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
const cronSecret = Deno.env.get('CRON_SECRET');
const sarvamApiKey = Deno.env.get('SARVAM_API_KEY');

const SARVAM_BASE_URL = 'https://apps.sarvam.ai';

function json(status: number, body: Record<string, unknown>, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...extraHeaders },
  });
}

function misconfiguredResponse(): Response {
  return json(500, { ok: false, error: 'server_misconfigured' });
}

function constantTimeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  let diff = ab.length ^ bb.length;
  const n = Math.max(ab.length, bb.length);
  for (let i = 0; i < n; i++) {
    diff |= (ab[i] ?? 0) ^ (bb[i] ?? 0);
  }
  return diff === 0;
}

if (
  typeof supabaseUrl !== 'string' ||
  supabaseUrl.trim().length === 0 ||
  typeof serviceRoleKey !== 'string' ||
  serviceRoleKey.trim().length === 0 ||
  typeof cronSecret !== 'string' ||
  cronSecret.trim().length === 0
) {
  Deno.serve(() => misconfiguredResponse());
} else {
  const client = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  Deno.serve(async (req: Request): Promise<Response> => {
    try {
      if (req.method !== 'POST') {
        return json(405, { ok: false, error: 'method_not_allowed' }, { Allow: 'POST' });
      }
      const provided = req.headers.get('x-cron-secret');
      if (!provided || !constantTimeEqual(provided, cronSecret)) {
        return json(401, { ok: false, error: 'unauthorized' });
      }

      const nowIso = new Date().toISOString();
      const providerConfigured = typeof sarvamApiKey === 'string' && sarvamApiKey.trim().length > 0;

      const decisionRes = await client.rpc('phase8_wallet_pause_decision', { p_now: nowIso });
      if (decisionRes.error || !decisionRes.data || decisionRes.data.ok !== true) {
        return json(500, { ok: false, error: 'store_error' });
      }
      const decision = decisionRes.data as Record<string, unknown>;
      const action = typeof decision.action === 'string' ? decision.action : 'none';
      let applied = false;
      let observed: string | null = null;

      if (action === 'pause' || action === 'resume') {
        if (
          providerConfigured &&
          typeof decision.org === 'string' &&
          typeof decision.workspace === 'string' &&
          typeof decision.deployment_id === 'string'
        ) {
          try {
            const url =
              `${SARVAM_BASE_URL}/api/app-authoring/v1/orgs/${encodeURIComponent(decision.org)}` +
              `/workspaces/${encodeURIComponent(decision.workspace)}` +
              `/deployments/${encodeURIComponent(decision.deployment_id)}/status`;
            const res = await fetch(url, {
              method: 'PUT',
              headers: { 'X-API-Key': sarvamApiKey.trim(), 'content-type': 'application/json' },
              body: JSON.stringify({ action }),
              signal: AbortSignal.timeout(12000),
            });
            if (res.ok) {
              applied = true;
              try {
                const body = await res.json();
                const rawStatus = body?.status ?? body?.deployment?.status ?? body?.data?.status;
                if (typeof rawStatus === 'string' && rawStatus.trim().length > 0) {
                  observed = rawStatus.trim().toLowerCase();
                }
              } catch {
                observed = null;
              }
            }
          } catch {
            applied = false;
          }
        }
        const applyRes = await client.rpc('phase8_wallet_pause_apply', {
          p_now: nowIso,
          p_action: action,
          p_ok: applied,
          p_observed_status: observed,
        });
        if (applyRes.error) return json(500, { ok: false, error: 'store_error' });
      } else if (action === 'clear') {
        const applyRes = await client.rpc('phase8_wallet_pause_apply', {
          p_now: nowIso,
          p_action: 'clear',
          p_ok: true,
          p_observed_status: null,
        });
        if (applyRes.error) return json(500, { ok: false, error: 'store_error' });
        applied = true;
      }

      return json(200, {
        ok: true,
        action,
        applied,
        provider_configured: providerConfigured,
        balance: typeof decision.balance === 'number' ? decision.balance : null,
        threshold: typeof decision.threshold === 'number' ? decision.threshold : null,
      });
    } catch {
      return json(500, { ok: false, error: 'internal_error' });
    }
  });
}
