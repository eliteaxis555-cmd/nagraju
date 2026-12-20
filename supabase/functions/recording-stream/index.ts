/**
 * On-demand call recording stream Edge Function (Phase 5, PRIV-02, UI-03,
 * UI-14).
 *
 * Route: GET /functions/v1/recording-stream?call_id=<uuid>
 *
 * Deploy with Supabase JWT verification disabled (--no-verify-jwt): the
 * platform does not verify a JWT for this route, so the shared handler
 * verifies the Authorization: Bearer <user access token> header itself via
 * Supabase Auth getUser plus an active profile and staff role check (admin,
 * manager or agent). Viewers are denied because call audio is unmasked while
 * viewers only see masked phone numbers, and unauthenticated or inactive
 * users are rejected before any lookup.
 *
 * On-demand streaming only: the handler validates the call id, loads the
 * call's interaction_id, agent app id and Sarvam org/workspace through a
 * read-only lookup, requests the WAV from Sarvam by URL-encoded
 * interaction_id (slashes become %2F) and streams the response body straight
 * through; nothing stored by the dashboard, nothing buffered and no public
 * signed URL is issued.
 *
 * Edge secret names used (values are read from the runtime environment and
 * never logged, echoed, placed in URLs or placed in responses):
 *   - SUPABASE_URL
 *   - SUPABASE_SERVICE_ROLE_KEY
 *   - SARVAM_API_KEY
 * The Sarvam API key stays server-side only in this function and the Sarvam
 * workspace public signed URLs setting remains OFF.
 *
 * Thin wiring only: auth, role checks, call lookup, path encoding, streaming
 * and response shaping live in the tested ../_shared modules.
 */

import { createClient } from 'npm:@supabase/supabase-js@2.120.1';
import { createSupabaseDashboardAuth } from '../_shared/dashboard-auth-supabase.ts';
import { createSupabaseRecordingStore } from '../_shared/recording-store-supabase.ts';
import { createRecordingStreamHandler } from '../_shared/recording-stream-handler.ts';

const supabaseUrl = Deno.env.get('SUPABASE_URL');
const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
const sarvamApiKey = Deno.env.get('SARVAM_API_KEY');

function misconfiguredResponse(req: Request): Response {
  const preflight = Boolean(req && req.method === 'OPTIONS');
  return new Response(
    preflight ? null : JSON.stringify({ ok: false, error: 'server_misconfigured' }),
    preflight
      ? {
          status: 204,
          headers: {
            'access-control-allow-origin': '*',
            'access-control-allow-methods': 'GET, OPTIONS',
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
  serviceRoleKey.trim().length === 0 ||
  typeof sarvamApiKey !== 'string' ||
  sarvamApiKey.trim().length === 0
) {
  Deno.serve((req) => misconfiguredResponse(req));
} else {
  const client = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const handler = createRecordingStreamHandler({
    auth: createSupabaseDashboardAuth(client),
    store: createSupabaseRecordingStore(client),
    sarvamApiKey,
  });
  Deno.serve((req) => handler(req));
}
