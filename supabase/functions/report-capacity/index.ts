/**
 * Phase 8 report-capacity Edge Function (OPS-03, UI-12, PIPE-15).
 *
 * Route: POST /functions/v1/report-capacity
 *
 * Roles: admin, manager and viewer only. Agent profiles are denied with 403
 * forbidden before any body read or store call (role matrix enforced
 * handler-side, not only in the UI). Body is strictly {from, to} IST
 * calendar days; the response is an allowlisted capacity report: peak
 * simultaneous inbound calls, the nullable purchased concurrency limit, the
 * 70 percent threshold, daily peaks and the last 8 ISO weeks (Monday to
 * Sunday) ending with the week containing the selected To date, with status
 * unconfigured when the limit is null (never inventing a limit). No phone
 * numbers, transcripts, variables, raw payloads, secrets or provider cost
 * fields are returned. Inactive or unknown profiles are denied with 403.
 *
 * Deploy with Supabase JWT verification disabled (--no-verify-jwt). The
 * platform does not verify the caller token; authentication is handler-side:
 * the Authorization header must carry a Bearer user access token, verified
 * through Supabase Auth plus an active profile and role check inside the
 * shared auth helper before any data call. The browser sends the user access
 * token plus the publishable apikey from invokeDashboardFunction.
 *
 * Edge secret/env names used (values are read from the runtime environment
 * and never logged, echoed, interpolated or placed in responses):
 *   - SUPABASE_URL
 *   - SUPABASE_SERVICE_ROLE_KEY
 *
 * Thin wiring only: request auth, body validation, role gating and response
 * allowlisting live in the tested ../_shared/report-handlers.ts module.
 */

import { createClient } from 'npm:@supabase/supabase-js@2.120.1';
import { createSupabaseDashboardAuth } from '../_shared/dashboard-auth-supabase.ts';
import { createSupabaseReportStore } from '../_shared/report-store-supabase.ts';
import { createReportHandler } from '../_shared/report-handlers.ts';

const supabaseUrl = Deno.env.get('SUPABASE_URL');
const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

function misconfiguredResponse(req: Request): Response {
  const preflight = Boolean(req && req.method === 'OPTIONS');
  return new Response(
    preflight ? null : JSON.stringify({ ok: false, error: 'server_misconfigured' }),
    preflight
      ? {
          status: 204,
          headers: {
            'access-control-allow-origin': '*',
            'access-control-allow-methods': 'POST, OPTIONS',
            'access-control-allow-headers': 'authorization, apikey, content-type',
          },
        }
      : {
          status: 500,
          headers: {
            'content-type': 'application/json',
            'access-control-allow-origin': '*',
          },
        },
  );
}

if (
  typeof supabaseUrl !== 'string' ||
  supabaseUrl.trim().length === 0 ||
  typeof serviceRoleKey !== 'string' ||
  serviceRoleKey.trim().length === 0
) {
  Deno.serve((req) => misconfiguredResponse(req));
} else {
  const client = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const handler = createReportHandler({
    report: 'report-capacity',
    auth: createSupabaseDashboardAuth(client),
    store: createSupabaseReportStore(client),
  });
  Deno.serve((req) => handler(req));
}
