/**
 * Supabase client adapter for the Phase 6 admin-only users-admin Edge handler
 * (UI-13, T-6-21..T-6-25).
 *
 * Pure injected-client wrapper: the caller supplies a supabase-js client
 * (service-role in the Edge entry, a fake client in local tests). No
 * environment reads, no direct network calls, no logging, no Node imports and
 * no direct table writes live here. The adapter only calls Supabase Auth admin
 * listUsers/createUser/deleteUser through the injected client and a read-only
 * select of the allowlisted profiles columns id, full_name, role, active and
 * created_at.
 *
 * listUsers combines auth.admin.listUsers({ page: 1, perPage: 200 }) with the
 * profiles select: only auth users on that page with a matching profile row are
 * returned, sorted by lowercased email (null/absent treated as empty string)
 * then id, capped at 200 rows, exposing only id/email/full_name/role/active/
 * created_at (never password, hash, metadata or phone). createAuthUser maps
 * duplicate/existing-email auth errors to email_exists and everything else to
 * auth_error without returning or logging raw auth text. deleteAuthUser is a
 * best-effort cleanup call returning ok or auth_error. Every throw is caught
 * and sanitised; email, password, ids and raw error text are never logged.
 */

interface SupabaseAuthAdminLike {
  listUsers(params?: { page?: number; perPage?: number }): Promise<unknown>;
  createUser(attributes: Record<string, unknown>): Promise<unknown>;
  deleteUser(userId: string): Promise<unknown>;
}

interface SupabaseProfilesQueryLike {
  select(columns: string): PromiseLike<unknown>;
}

interface SupabaseUsersClientLike {
  auth: {
    admin: SupabaseAuthAdminLike;
  };
  from(table: string): SupabaseProfilesQueryLike;
}

export interface UsersListUser {
  id: string;
  email: string;
  full_name: string | null;
  role: string;
  active: boolean;
  created_at: string | null;
}

export type UsersListResult =
  | { ok: true; users: UsersListUser[] }
  | { ok: false; error: string };

export type CreateAuthUserResult =
  | { ok: true; user: { id: string; email: string } }
  | { ok: false; error: string };

export type DeleteAuthUserResult = { ok: true } | { ok: false; error: string };

const PROFILE_COLUMNS = 'id,full_name,role,active,created_at';
const AUTH_PAGE = 1;
const AUTH_PER_PAGE = 200;
const MAX_USERS = 200;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function hasError(value: Record<string, unknown>): boolean {
  const error = value.error;
  return error !== null && error !== undefined && error !== false;
}

function authErrorText(error: unknown): string {
  try {
    if (typeof error === 'string') return error;
    if (error !== null && typeof error === 'object') {
      const message = (error as { message?: unknown }).message;
      if (typeof message === 'string') return message;
    }
  } catch {
    return '';
  }
  return '';
}

function mapAuthError(error: unknown): 'email_exists' | 'auth_error' {
  const text = authErrorText(error).toLowerCase();
  if (text.includes('already') || text.includes('exists') || text.includes('duplicate')) {
    return 'email_exists';
  }
  return 'auth_error';
}

export function createSupabaseUsersStore(client: SupabaseUsersClientLike) {
  return {
    async listUsers(): Promise<UsersListResult> {
      try {
        let authRes: unknown;
        try {
          authRes = await client.auth.admin.listUsers({
            page: AUTH_PAGE,
            perPage: AUTH_PER_PAGE,
          });
        } catch {
          return { ok: false, error: 'auth_error' };
        }
        if (!isPlainObject(authRes) || hasError(authRes)) {
          return { ok: false, error: 'auth_error' };
        }
        const authData = authRes.data;
        const authUsers = isPlainObject(authData) ? authData.users : undefined;
        if (!Array.isArray(authUsers)) {
          return { ok: false, error: 'auth_error' };
        }

        let profilesRes: unknown;
        try {
          profilesRes = await client.from('profiles').select(PROFILE_COLUMNS);
        } catch {
          return { ok: false, error: 'store_error' };
        }
        if (!isPlainObject(profilesRes) || hasError(profilesRes)) {
          return { ok: false, error: 'store_error' };
        }
        const profileRows = profilesRes.data;
        if (!Array.isArray(profileRows)) {
          return { ok: false, error: 'store_error' };
        }

        const profilesById = new Map<string, Record<string, unknown>>();
        for (const row of profileRows) {
          if (!isPlainObject(row)) continue;
          const id = row.id;
          if (typeof id !== 'string' || id.trim().length === 0) continue;
          if (!profilesById.has(id)) profilesById.set(id, row);
        }

        const users: UsersListUser[] = [];
        for (const authUser of authUsers) {
          if (!isPlainObject(authUser)) continue;
          const id = authUser.id;
          if (typeof id !== 'string' || id.trim().length === 0) continue;
          const profile = profilesById.get(id);
          if (profile === undefined) continue;
          const rawEmail = authUser.email;
          const email = typeof rawEmail === 'string' ? rawEmail : '';
          const fullName = typeof profile.full_name === 'string' ? profile.full_name : null;
          const role = typeof profile.role === 'string' ? profile.role : '';
          const active = profile.active === true;
          const createdAt = typeof profile.created_at === 'string' ? profile.created_at : null;
          users.push({ id, email, full_name: fullName, role, active, created_at: createdAt });
        }

        users.sort((a, b) => {
          const aEmail = a.email.toLowerCase();
          const bEmail = b.email.toLowerCase();
          if (aEmail < bEmail) return -1;
          if (aEmail > bEmail) return 1;
          if (a.id < b.id) return -1;
          if (a.id > b.id) return 1;
          return 0;
        });

        return { ok: true, users: users.slice(0, MAX_USERS) };
      } catch {
        return { ok: false, error: 'store_error' };
      }
    },

    async createAuthUser(input: {
      email: string;
      password: string;
    }): Promise<CreateAuthUserResult> {
      try {
        const safeInput: Record<string, unknown> = isPlainObject(input) ? input : {};
        const email = typeof safeInput.email === 'string' ? safeInput.email : '';
        const password = typeof safeInput.password === 'string' ? safeInput.password : '';
        if (email.trim().length === 0 || password.length === 0) {
          return { ok: false, error: 'auth_error' };
        }

        let res: unknown;
        try {
          res = await client.auth.admin.createUser({
            email,
            password,
            email_confirm: true,
          });
        } catch {
          return { ok: false, error: 'auth_error' };
        }
        if (!isPlainObject(res)) return { ok: false, error: 'auth_error' };
        if (hasError(res)) {
          return { ok: false, error: mapAuthError(res.error) };
        }
        const data = res.data;
        const createdUser = isPlainObject(data) ? data.user : undefined;
        if (!isPlainObject(createdUser)) return { ok: false, error: 'auth_error' };
        const id = createdUser.id;
        if (typeof id !== 'string' || id.trim().length === 0) {
          return { ok: false, error: 'auth_error' };
        }
        const createdEmail =
          typeof createdUser.email === 'string' ? createdUser.email : email;
        return { ok: true, user: { id, email: createdEmail } };
      } catch {
        return { ok: false, error: 'auth_error' };
      }
    },

    async deleteAuthUser(userId: string): Promise<DeleteAuthUserResult> {
      try {
        if (typeof userId !== 'string' || userId.trim().length === 0) {
          return { ok: false, error: 'auth_error' };
        }
        let res: unknown;
        try {
          res = await client.auth.admin.deleteUser(userId);
        } catch {
          return { ok: false, error: 'auth_error' };
        }
        if (!isPlainObject(res)) return { ok: false, error: 'auth_error' };
        if (hasError(res)) return { ok: false, error: 'auth_error' };
        return { ok: true };
      } catch {
        return { ok: false, error: 'auth_error' };
      }
    },
  };
}
