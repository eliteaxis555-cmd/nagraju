/**
 * Supabase client adapter implementing the DashboardAuthAdapter port used by
 * Phase 5 user-facing Edge Functions (UI-01, UI-14, T-5-06).
 *
 * Pure injected-client wrapper: the caller supplies a supabase-js client
 * (service-role in the Edge entry, a fake client in local tests). No
 * environment reads, no direct network calls, no logging and no Node imports
 * live here.
 *
 * verifyAccessToken delegates to Supabase Auth getUser(token) so an invalid,
 * expired or revoked token fails closed to null. loadProfile selects only the
 * allowlisted profile columns id, role, active and full_name; active/role
 * validation is performed by dashboard-auth.ts.
 */

import type { DashboardAuthAdapter, DashboardProfile } from './dashboard-auth.ts';

interface SupabaseAuthResponseLike {
  data?: { user?: { id?: unknown } | null } | null;
  error?: unknown;
}

interface SupabaseProfileQueryLike {
  select(columns: string): {
    eq(column: string, value: unknown): {
      maybeSingle(): Promise<{ data?: unknown; error?: unknown } | null>;
    };
  };
}

interface SupabaseDashboardAuthClientLike {
  auth: {
    getUser(token: string): Promise<SupabaseAuthResponseLike>;
  };
  from(table: string): SupabaseProfileQueryLike;
}

export function createSupabaseDashboardAuth(
  client: SupabaseDashboardAuthClientLike,
): DashboardAuthAdapter {
  return {
    async verifyAccessToken(token: string): Promise<{ id: string } | null> {
      if (typeof token !== 'string' || token.trim().length === 0) return null;
      try {
        const res = await client.auth.getUser(token);
        const user = res && res.data ? res.data.user : null;
        const id = user && typeof user === 'object' ? (user as { id?: unknown }).id : undefined;
        if (typeof id === 'string' && id.trim().length > 0) {
          return { id };
        }
        return null;
      } catch {
        return null;
      }
    },

    async loadProfile(userId: string): Promise<DashboardProfile | null> {
      if (typeof userId !== 'string' || userId.trim().length === 0) return null;
      try {
        const res = await client
          .from('profiles')
          .select('id, role, active, full_name')
          .eq('id', userId)
          .maybeSingle();
        if (!res || res.error) return null;
        const row = res.data;
        if (
          !row ||
          typeof row !== 'object' ||
          typeof (row as { id?: unknown }).id !== 'string' ||
          (row as { id: string }).id.trim().length === 0
        ) {
          return null;
        }
        const record = row as Record<string, unknown>;
        return {
          id: record.id as string,
          role: typeof record.role === 'string' ? record.role : '',
          active: record.active === true,
          full_name: typeof record.full_name === 'string' ? record.full_name : null,
        };
      } catch {
        return null;
      }
    },
  };
}
