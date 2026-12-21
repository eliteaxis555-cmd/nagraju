/**
 * Phase 8 daily-maintenance Edge Function (JOB-03, PRIV-06, T-8-31, T-8-32,
 * T-8-35).
 *
 * Route: POST /functions/v1/daily-maintenance
 *
 * Cron-only endpoint authenticated by a constant-time compare of the
 * x-cron-secret header against the Edge secret CRON_SECRET. Deploy with
 * Supabase JWT verification disabled (--no-verify-jwt); no Supabase JWT is
 * read or checked here. Non-POST methods (including CORS preflight) return
 * 405 with Allow: POST and no CORS headers.
 *
 * On a valid POST the handler calls RPC phase8_daily_maintenance(p_now),
 * which clears raw payloads older than 7 days keeping idempotency metadata,
 * purges old job logs/alerts (including guarded cron.job_run_details rows),
 * raises a deduped storage_alert at 80% of free-plan DB/storage limits and
 * trims old transcripts only under a configured retention period when the
 * database nears its limit. The response carries only the allowlisted
 * count/percent keys. A blank/missing required env returns constant JSON 500
 * { ok:false, error:'server_misconfigured' }.
 *
 * Edge secret/env names used (values are read from the runtime environment
 * and never logged, echoed, interpolated or placed in responses):
 *   - SUPABASE_URL
 *   - SUPABASE_SERVICE_ROLE_KEY
 *   - CRON_SECRET
 *
 * Thin wiring only: auth, RPC call, allowlisted counts and safe errors live
 * in the tested ../_shared/retention-handlers.ts and
 * ../_shared/retention-store-supabase.ts modules.
 */

import { createClient } from 'npm:@supabase/supabase-js@2.120.1';
import { createSupabaseRetentionStore } from '../_shared/retention-store-supabase.ts';
import { createDailyMaintenanceHandler } from '../_shared/retention-handlers.ts';

const supabaseUrl = Deno.env.get('SUPABASE_URL');
const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
const cronSecret = Deno.env.get('CRON_SECRET');

function misconfiguredResponse(): Response {
  return new Response(JSON.stringify({ ok: false, error: 'server_misconfigured' }), {
    status: 500,
    headers: { 'content-type': 'application/json' },
  });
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
  const store = createSupabaseRetentionStore(client);
  const handler = createDailyMaintenanceHandler({
    auth: { cronSecret },
    store,
    now: () => new Date().toISOString(),
  });
  Deno.serve((req) => handler(req));
}
