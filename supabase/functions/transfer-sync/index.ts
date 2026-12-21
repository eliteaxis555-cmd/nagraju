/**
 * Phase 7 transfer-sync Edge Function (FOLLOW-02, PIPE-03).
 *
 * Route: POST /functions/v1/transfer-sync
 *
 * Browser-facing analytics transfer enrichment with staff override preserved:
 * reads transferred calls in the requested 1..7 day window, fetches Sarvam
 * analytics interactions with forwarded calls and applies allowlisted transfer
 * statuses through the enrichment store (human_override is never overwritten;
 * re-applying identical values is unchanged). Responses carry
 * counts and dates only, never user_contact, transcripts or interaction ids.
 *
 * Deploy with Supabase JWT verification disabled (--no-verify-jwt). The
 * platform does not verify the caller token; authentication is handler-side:
 * the Authorization header must carry a Bearer user access token, verified
 * through Supabase Auth plus an active profile/role check inside the shared
 * auth helper before any database or analytics call. Only admin and manager
 * profiles are allowed; agent and viewer accounts are denied. The browser
 * sends the user access token plus the publishable apikey from
 * invokeDashboardFunction.
 *
 * Edge secret names used (values are read from the runtime environment and
 * never logged, echoed, interpolated or placed in responses):
 *   - SUPABASE_URL (required)
 *   - SUPABASE_SERVICE_ROLE_KEY (required)
 *   - SARVAM_API_KEY (optional; blank allowed, analytics reports unavailable
 *     and the handler returns an honest 409 provider_not_configured)
 *
 * Thin wiring only: request auth, validation, role gating, enrichment and
 * response shaping live in the tested ../_shared/transfer-sync-handler.ts
 * module and the store/analytics adapters.
 */

import { createClient } from 'npm:@supabase/supabase-js@2.120.1';
import { createSupabaseDashboardAuth } from '../_shared/dashboard-auth-supabase.ts';
import { createSupabaseTransferSyncStore } from '../_shared/transfer-sync-store-supabase.ts';
import { createTransferSyncHandler } from '../_shared/transfer-sync-handler.ts';
import { createSarvamAnalyticsPort } from '../_shared/transfer-analytics.ts';

const supabaseUrl = Deno.env.get('SUPABASE_URL');
const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
const sarvamApiKey = Deno.env.get('SARVAM_API_KEY') ?? '';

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
  const handler = createTransferSyncHandler({
    auth: createSupabaseDashboardAuth(client),
    store: createSupabaseTransferSyncStore(client),
    analytics: createSarvamAnalyticsPort({ apiKey: sarvamApiKey }),
    now: () => Date.now(),
  });
  Deno.serve((req) => handler(req));
}
