/**
 * Keep-warm Edge Function (Phase 4, JOB-01, OPS-05, T-4-07/T-4-10).
 *
 * Route: POST /functions/v1/keep-warm
 * Deployed with Supabase JWT verification disabled. Authenticated by a
 * constant-time compare of the x-cron-secret header against the Edge secret
 * CRON_SECRET. When called it pings the live-call function's auth-free /warm
 * route so there is no 401 and the ping actually warms the live route; the
 * response carries only live_ok, live_status and latency_ms.
 *
 * Recurring every-5-minute pg_cron scheduling, job_runs bookkeeping and
 * missed-run alerting belong to Phase 8 JOB-10 and are intentionally not
 * implemented in Phase 4 - no schedule is created here.
 *
 * Edge secret names used (values are read from the runtime environment and
 * never logged, echoed or placed in responses):
 *   - SUPABASE_URL
 *   - CRON_SECRET
 *
 * Thin wiring only: auth, timeout, the single GET to the live warm URL and
 * the latency summary live in the tested ../_shared module.
 */

import { createKeepWarmHandler } from '../_shared/keep-warm.ts';

const supabaseUrl = Deno.env.get('SUPABASE_URL');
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
  !supabaseUrl.startsWith('https://') ||
  typeof cronSecret !== 'string' ||
  cronSecret.trim().length === 0
) {
  Deno.serve(() => misconfiguredResponse());
} else {
  const liveWarmUrl = supabaseUrl.replace(/\/+$/, '') + '/functions/v1/live-call/warm';
  const handler = createKeepWarmHandler({ cronSecret, liveWarmUrl });
  Deno.serve((req) => handler(req));
}
