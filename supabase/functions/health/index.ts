/**
 * Phase 8 public health Edge Function (JOB-02, JOB-10, T-8-10).
 *
 * Route: GET/HEAD /functions/v1/health
 * Deployed with Supabase JWT verification disabled. This is a lightweight,
 * unauthenticated endpoint for an external free uptime monitor because a
 * paused or unreachable project cannot run jobs or alert on itself. No
 * Authorization header is read or required.
 *
 * Behaviour: env only SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY; any
 * misconfiguration returns constant JSON 500 { ok:false,
 * error:'server_misconfigured' } for every method; GET and HEAD call the
 * service-role RPC public.phase8_health_ping() and return 200
 * { ok:true, status:'healthy' } or 503 { ok:false, status:'unhealthy' }
 * with cache-control: no-store. Every other method including OPTIONS returns
 * 405 with Allow: GET, HEAD. No PII, secrets, DB error text or row counts
 * are ever returned or logged.
 *
 * Edge secret names used (values are read from the runtime environment and
 * never logged, echoed or placed in responses):
 *   - SUPABASE_URL
 *   - SUPABASE_SERVICE_ROLE_KEY
 *
 * Thin wiring only: response handling lives in the tested
 * ../_shared/heartbeat-handler.ts module.
 */

import { createClient } from 'npm:@supabase/supabase-js@2.120.1';
import { createHealthHandler } from '../_shared/heartbeat-handler.ts';

const supabaseUrl = Deno.env.get('SUPABASE_URL');
const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

function misconfiguredResponse(): Response {
  return new Response(JSON.stringify({ ok: false, error: 'server_misconfigured' }), {
    status: 500,
    headers: {
      'content-type': 'application/json',
      'cache-control': 'no-store',
    },
  });
}

if (
  typeof supabaseUrl !== 'string' ||
  supabaseUrl.trim().length === 0 ||
  typeof serviceRoleKey !== 'string' ||
  serviceRoleKey.trim().length === 0
) {
  Deno.serve(() => misconfiguredResponse());
} else {
  const client = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const handler = createHealthHandler({ client });
  Deno.serve((req) => handler(req));
}
