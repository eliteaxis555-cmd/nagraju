/**
 * Retry reprocessor Edge Function (Phase 3, PIPE-02/11, T-3-16/T-3-18).
 *
 * Route: POST /functions/v1/retry-events
 * Operator/cron-only: authenticated by a constant-time compare of the
 * x-cron-secret header against the Edge secret CRON_SECRET. Deploy with
 * Supabase JWT verification disabled so the plain header auth works.
 * Scheduling, job-run bookkeeping and exhaustion alerting belong to Phase 8
 * and are intentionally not implemented here.
 *
 * Edge secret names used (values are read from the runtime environment and
 * never logged, echoed or placed in responses):
 *   - SUPABASE_URL
 *   - SUPABASE_SERVICE_ROLE_KEY
 *   - CRON_SECRET
 *
 * Thin wiring only: batch selection, reprocessing and counts-only responses
 * live in the tested ../_shared modules.
 */

import { createClient } from 'npm:@supabase/supabase-js@2.120.1';
import { createRetryHandler } from '../_shared/webhook-processor.ts';
import { createSupabaseWebhookStore } from '../_shared/webhook-store-supabase.ts';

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
  supabaseUrl.length === 0 ||
  typeof serviceRoleKey !== 'string' ||
  serviceRoleKey.length === 0 ||
  typeof cronSecret !== 'string' ||
  cronSecret.length === 0
) {
  Deno.serve(() => misconfiguredResponse());
} else {
  const client = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const handler = createRetryHandler({
    store: createSupabaseWebhookStore(client),
    cronSecret,
  });
  Deno.serve((req) => handler(req));
}
