-- ============================================================================
-- 030_signup_email_otp.sql
--
-- One-time email verification codes for self-service sign up. Codes are
-- short-lived (10 minutes), attempt-limited and stored only as SHA-256 hashes.
-- Only the auth-otp Edge Function (service_role) reads or writes this table;
-- RLS is enabled with no policies and all browser roles are revoked.
-- ============================================================================

create table if not exists public.signup_email_otps (
  email text primary key,
  code_hash text not null,
  attempts integer not null default 0,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

alter table public.signup_email_otps enable row level security;

revoke all on table public.signup_email_otps from public, anon, authenticated;
grant all on table public.signup_email_otps to service_role;
