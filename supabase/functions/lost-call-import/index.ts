/**
 * Phase 8 lost-call-import Edge Function (PIPE-14, PRIV-04, SEC-03, UI-12).
 *
 * Route: POST /functions/v1/lost-call-import
 *
 * Browser-facing weekly CSV fallback upload for admin and manager profiles
 * only. Deploy with Supabase JWT verification disabled (--no-verify-jwt).
 * The platform does not verify the caller token; authentication is
 * handler-side: the Authorization header must carry a Bearer user access
 * token, verified through Supabase Auth plus an active profile and
 * admin/manager role check inside the shared auth helper before any body
 * read or database call. Agent and viewer profiles are denied with 403.
 *
 * The handler accepts a strict {csv_text} JSON body: raw JSON cap 32 MiB
 * (covering JSON escaping of a 5 MiB CSV), decoded UTF-8 csv_text cap 5 MiB,
 * max 5000 data rows. Rows are parsed in memory only, never previewed,
 * logged, echoed or stored in browser storage, and sent to the service-role
 * RPC phase8_lost_call_ingest('csv_upload', rows). Responses carry counts
 * only {ok:true, rows_received, matched_existing_calls,
 * missed_calls_created, followups_created, duplicates_skipped, invalid_rows}
 * - never CSV content, phone numbers, filenames or raw errors.
 *
 * Edge secret/env names used (values are read from the runtime environment
 * and never logged, echoed, interpolated or placed in responses):
 *   - SUPABASE_URL
 *   - SUPABASE_SERVICE_ROLE_KEY
 *
 * Thin wiring only: auth, body caps, CSV parse and count shaping live in the
 * tested ../_shared/lost-call-handler.ts and ../_shared/lost-call-rules.ts
 * modules.
 */

import { createClient } from 'npm:@supabase/supabase-js@2.120.1';
import { createSupabaseDashboardAuth } from '../_shared/dashboard-auth-supabase.ts';
import { createSupabaseLostCallStore } from '../_shared/lost-call-store-supabase.ts';
import { createLostCallImportHandler } from '../_shared/lost-call-handler.ts';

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
  const handler = createLostCallImportHandler({
    auth: createSupabaseDashboardAuth(client),
    store: createSupabaseLostCallStore(client),
  });
  Deno.serve((req) => handler(req));
}
