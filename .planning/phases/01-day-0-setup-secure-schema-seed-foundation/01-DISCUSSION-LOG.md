# Phase 1: Day-0 Setup, Secure Schema & Seed Foundation - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-12-17
**Phase:** 1-day-0-setup-secure-schema-seed-foundation
**Areas discussed:** Schema handoff, Vendor setup status, Seed data, Dev environment

---

## Schema handoff

| Option | Description | Selected |
|--------|-------------|----------|
| I paste SQL in Supabase | Agent writes numbered SQL files under `supabase/migrations/`; user opens Supabase Dashboard → SQL Editor, pastes each file and runs. No CLI install or DB password needed. | ✓ |
| Supabase CLI push | User installs Supabase CLI + Docker and logs in; agent runs `supabase db push`. | |
| Give me the .sql + steps file | Same as SQL paste but also a step-by-step Supabase setup runbook. | |

**User's choice:** "I paste SQL in Supabase" — user had already said "if you want to create any schema say me okay I will create in supabase okay".
**Notes:** Runbook with paste order, expected results and verification queries is part of the delivery (D-02, D-03).

---

## Vendor setup status

| Option | Description | Selected |
|--------|-------------|----------|
| Nothing yet | No Supabase project, no Sarvam workspace, no Vobiz KYC. | |
| Supabase only | Supabase account/project exists (Mumbai to be confirmed). | |
| Supabase + Sarvam | Supabase project and Sarvam account/workspace exist; Vobiz KYC and Vercel not yet. | ✓ |
| All four ready | Supabase, Sarvam, Vobiz and Vercel all set up. | |

**User's choice:** "Supabase + Sarvam".
**Notes:** Vobiz KYC/number and Vercel hosting are Day-0 console checklist items for the user; existing Supabase project region must be confirmed `ap-south-1` (immutable) before schema work.

---

## Seed data

| Option | Description | Selected |
|--------|-------------|----------|
| Placeholder rows flagged | Seed rows from the script with `needs_confirmation=true`, no price unit. | ✓ (settled by PDF §5/§19, not asked as a question) |
| Client-confirmed rows only | Wait for client confirmation before seeding. | |
| Leave empty | No seed rows. | |

**User's choice:** Not asked — the PDF already settles it: "The branches and the switch and wire list from the script are loaded at setup with needs_confirmation true and no price unit." The script's values (branches, wire notes, switch series + ₹ prices as written) are the seed source.
**Notes:** Business hours, holidays, staff directory, rates stay empty until the client answers §21.

---

## Dev environment

| Option | Description | Selected |
|--------|-------------|----------|
| Hosted-only | Use the existing hosted Mumbai project for everything; no local stack. | ✓ (agent discretion — technical detail) |
| Local Supabase stack | Docker + Supabase CLI locally. | |

**User's choice:** Not asked — Docker daemon is not running and Supabase CLI is not installed in this environment; hosted-only is the simple path.
**Notes:** —

---

## the agent's Discretion

- SQL file granularity/naming, masked-caller view or RPC shape, `tool_requests` normalised-arguments digest representation, organisation of verification snippets, shared Sarvam client module structure.

## Deferred Ideas

- Local Supabase stack (Docker) and CLI-managed migrations — revisit if manual SQL pasting becomes tedious.
- Vercel deployment of the static export — later phase; Phase 1 only records the hosting decision.
- Sarvam webhook config creation/signing test — Day-0 checklist item now; verifying function is Phase 3.
