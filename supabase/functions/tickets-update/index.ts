/**
 * Tickets-update Edge Function (Phase 5, UI-05, UI-14, TICKET-05, TICKET-08).
 *
 * Route: POST /functions/v1/tickets-update
 *
 * Deploy with Supabase JWT verification disabled (`--no-verify-jwt`):
 * browser dashboard calls carry the user's Supabase access token in an
 * `Authorization: Bearer <user access token>` header and are verified
 * handler-side through Supabase Auth `getUser` plus an active profile/role
 * check before any RPC runs (viewer is rejected with 403; the migration 013
 * RPC enforces that agents may only update tickets assigned to themselves).
 * The handler also enforces the POST-only method, JSON body cap and strict
 * patch key/value validation.
 *
 * Edge secret names used (values are read from the runtime environment and
 * never logged, echoed, interpolated or placed in responses):
 *   - SUPABASE_URL
 *   - SUPABASE_SERVICE_ROLE_KEY
 *
 * Alternative deployment: turn Verify JWT off for this function in the
 * Supabase Dashboard instead of using the CLI flag.
 *
 * Thin wiring only: authentication, role checks, request validation, RPC
 * dispatch and response shaping live in the tested ../_shared modules.
 */

import { createClient } from 'npm:@supabase/supabase-js@2.120.1';
import { createSupabaseDashboardAuth } from '../_shared/dashboard-auth-supabase.ts';
import { createSupabaseDashboardStore } from '../_shared/dashboard-store-supabase.ts';
import { createTicketsUpdateHandler } from '../_shared/tickets-handler.ts';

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
  const handler = createTicketsUpdateHandler({
    auth: createSupabaseDashboardAuth(client),
    store: createSupabaseDashboardStore(client),
  });
  Deno.serve((req) => handler(req));
}
