'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { createDashboardClient, getBrowserConfig } from './supabase-client.mjs';
import {
  checkSession,
  createSessionGuard,
  signInWithPassword,
  signOut as signOutRequest,
} from './session.mjs';

const CONFIG_ERROR_MESSAGE = 'Dashboard configuration is unavailable. Contact an administrator.';

const DashboardSessionContext = createContext(null);

export function DashboardSessionProvider({ children }) {
  const router = useRouter();
  const pathname = usePathname();
  const [state, setState] = useState({ status: 'loading', profile: null });

  const { client, configError } = useMemo(() => {
    const result = getBrowserConfig();
    if (!result.ok) {
      return { client: null, configError: CONFIG_ERROR_MESSAGE };
    }
    try {
      return { client: createDashboardClient(result.config), configError: null };
    } catch {
      return { client: null, configError: CONFIG_ERROR_MESSAGE };
    }
  }, []);

  const onLoginRoute =
    typeof pathname === 'string' &&
    (pathname === '/login' || pathname === '/login/' || pathname.startsWith('/login/'));

  useEffect(() => {
    if (!client) {
      setState({ status: 'config_error', profile: null });
      return undefined;
    }
    let cancelled = false;
    setState({ status: 'loading', profile: null });
    let guard = null;
    try {
      guard = createSessionGuard(client, {
        onChange: (next) => {
          if (cancelled) return;
          if (next.status === 'active') {
            setState({ status: 'active', profile: next.profile });
          } else if (next.status === 'inactive') {
            setState({ status: 'inactive', profile: null });
          } else {
            setState({ status: 'signed_out', profile: null });
          }
        },
        onDeactivated: () => {
          try {
            client.removeAllChannels?.();
          } catch {
            // Ignore channel cleanup errors.
          }
          if (!cancelled) setState({ status: 'inactive', profile: null });
        },
      });
    } catch {
      if (!cancelled) setState({ status: 'signed_out', profile: null });
    }
    return () => {
      cancelled = true;
      try {
        guard?.stop();
      } catch {
        // Ignore guard stop errors.
      }
    };
  }, [client]);

  useEffect(() => {
    if (state.status === 'signed_out' || state.status === 'inactive') {
      if (!onLoginRoute) {
        try {
          router.replace('/login');
        } catch {
          // Ignore navigation errors.
        }
      }
    }
  }, [state.status, onLoginRoute, router]);

  const signIn = useCallback(
    async (email, password) => {
      if (!client) return { ok: false, error: 'auth_unavailable' };
      const attempt = await signInWithPassword(client, email, password);
      if (!attempt.ok) return { ok: false, error: attempt.error };
      const sessionResult = await checkSession(client);
      if (sessionResult.status === 'active') {
        setState({ status: 'active', profile: sessionResult.profile });
        return { ok: true };
      }
      if (sessionResult.status === 'inactive') {
        await signOutRequest(client);
        try {
          client.removeAllChannels?.();
        } catch {
          // Ignore channel cleanup errors.
        }
        setState({ status: 'signed_out', profile: null });
        return { ok: false, error: 'inactive' };
      }
      setState({ status: 'signed_out', profile: null });
      return { ok: false, error: 'auth_unavailable' };
    },
    [client],
  );

  const signOut = useCallback(async () => {
    if (client) {
      try {
        client.removeAllChannels?.();
      } catch {
        // Ignore channel cleanup errors.
      }
      await signOutRequest(client);
    }
    setState({ status: 'signed_out', profile: null });
  }, [client]);

  const value = useMemo(
    () => ({
      client,
      profile: state.profile,
      status: state.status,
      configError,
      signIn,
      signOut,
    }),
    [client, state.profile, state.status, configError, signIn, signOut],
  );

  return <DashboardSessionContext.Provider value={value}>{children}</DashboardSessionContext.Provider>;
}

export function useDashboardSession() {
  const context = useContext(DashboardSessionContext);
  if (!context) {
    throw new Error('useDashboardSession must be used inside DashboardSessionProvider');
  }
  return context;
}
