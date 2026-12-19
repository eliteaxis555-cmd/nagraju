/**
 * Public signed Sarvam webhook Edge Function (Phase 3, PIPE-01/02/11, T-3-13).
 *
 * Route: POST /functions/v1/webhook-sarvam
 * Deploy with Supabase JWT verification disabled (e.g. --no-verify-jwt):
 * Sarvam sends no Supabase JWT, so authentication is the raw-body HMAC
 * Sarvam-Signature + five-minute Sarvam-Timestamp check performed inside the
 * shared handler before any database access.
 *
 * Edge secret names used (values are read from the runtime environment and
 * never logged, echoed or placed in responses):
 *   - SUPABASE_URL
 *   - SUPABASE_SERVICE_ROLE_KEY
 *   - SARVAM_WEBHOOK_SIGNING_SECRET
 *
 * Thin wiring only: all request handling, payload normalisation, failure
 * bookkeeping and response shaping live in the tested ../_shared modules.
 */

import { createClient } from 'npm:@supabase/supabase-js@2.120.1';
import { createWebhookHandler } from '../_shared/webhook-processor.ts';
import { createSupabaseWebhookStore } from '../_shared/webhook-store-supabase.ts';

const supabaseUrl = Deno.env.get('SUPABASE_URL');
const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
const signingSecret = Deno.env.get('SARVAM_WEBHOOK_SIGNING_SECRET');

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
  serviceRoleKey.length === 0
) {
  Deno.serve(() => misconfiguredResponse());
} else {
  const client = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const handler = createWebhookHandler({
    store: createSupabaseWebhookStore(client),
    secret: signingSecret ?? '',
  });
  Deno.serve((req) => handler(req));
}
