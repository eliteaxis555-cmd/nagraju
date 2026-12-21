/**
 * Phase 8 audio-archive Edge Function (JOB-08, PRIV-03, T-8-31..T-8-34).
 *
 * Route: POST /functions/v1/audio-archive
 *
 * Cron-only endpoint authenticated by a constant-time compare of the
 * x-cron-secret header against the Edge secret CRON_SECRET. Deploy with
 * Supabase JWT verification disabled (--no-verify-jwt); no Supabase JWT is
 * read or checked here. Non-POST methods (including CORS preflight) return
 * 405 with Allow: POST and no CORS headers.
 *
 * On a valid POST the handler reads settings audio mode from RPC
 * phase8_audio_archive_state: on_demand returns idle zero counts with zero
 * provider/storage calls. In flagged_only/all modes it downloads Sarvam call
 * recordings with a 25 MiB per-file cap, evicts oldest unstarred archived
 * audio first under the cap, removes evicted objects and uploads the new WAV
 * to the private phase8-call-audio Storage bucket before marking the call
 * archived. The response carries only { ok, archived_count, archive_bytes,
 * cap_mb, evicted_count, pending_count }. A blank/missing required env
 * returns constant JSON 500 { ok:false, error:'server_misconfigured' }.
 * SARVAM_API_KEY is optional: when blank, on_demand stays idle and archive
 * modes return 502 provider_not_configured.
 *
 * Edge secret/env names used (values are read from the runtime environment
 * and never logged, echoed, interpolated or placed in responses):
 *   - SUPABASE_URL
 *   - SUPABASE_SERVICE_ROLE_KEY
 *   - CRON_SECRET
 *   - SARVAM_API_KEY (optional; blank means provider not configured)
 *
 * Thin wiring only: auth, archive loop, eviction/upload ordering and safe
 * errors live in the tested ../_shared/audio-archive-handler.ts,
 * ../_shared/audio-archive-store-supabase.ts,
 * ../_shared/audio-archive-rules.ts and
 * ../_shared/sarvam-recording-bytes.ts modules.
 */

import { createClient } from 'npm:@supabase/supabase-js@2.120.1';
import { createSupabaseAudioArchiveStore } from '../_shared/audio-archive-store-supabase.ts';
import { createAudioArchiveHandler } from '../_shared/audio-archive-handler.ts';
import { createSarvamRecordingBytesPort } from '../_shared/sarvam-recording-bytes.ts';

const supabaseUrl = Deno.env.get('SUPABASE_URL');
const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
const cronSecret = Deno.env.get('CRON_SECRET');
const sarvamApiKey = Deno.env.get('SARVAM_API_KEY');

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
  const store = createSupabaseAudioArchiveStore(client);
  const recordingPort = createSarvamRecordingBytesPort({
    apiKey: typeof sarvamApiKey === 'string' ? sarvamApiKey : '',
  });
  const handler = createAudioArchiveHandler({
    auth: { cronSecret },
    store,
    recordingPort,
    now: () => new Date().toISOString(),
  });
  Deno.serve((req) => handler(req));
}
