// Pure, injectable session, role and active-profile helpers.
// No Node, React or framework imports; all I/O goes through the injected client.

export const ROLES = ['admin', 'manager', 'agent', 'viewer'];

export const CAPABILITIES = Object.freeze({
  writeContacts: ['admin', 'manager'],
  addNotes: ['admin', 'manager', 'agent'],
  blockContact: ['admin', 'manager'],
  lockScore: ['admin', 'manager'],
  eraseContact: ['admin', 'manager'],
  reviewCalls: ['admin', 'manager', 'agent'],
  streamAudio: ['admin', 'manager', 'agent'],
  updateAnyTicket: ['admin', 'manager'],
  updateAssignedTicket: ['agent'],
  readManagerAlerts: ['admin', 'manager'],
});

export function isValidRole(role) {
  return typeof role === 'string' && ROLES.includes(role);
}

export function can(role, capability) {
  if (!isValidRole(role)) return false;
  const allowed = CAPABILITIES[capability];
  return Array.isArray(allowed) && allowed.includes(role);
}

export async function signInWithPassword(client, email, password) {
  const trimmed = typeof email === 'string' ? email.trim() : '';
  if (!trimmed || typeof password !== 'string' || password.length === 0) {
    return { ok: false, error: 'invalid_credentials' };
  }
  try {
    const result = await client.auth.signInWithPassword({ email: trimmed, password });
    if (result && result.error) {
      return { ok: false, error: 'invalid_credentials' };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'auth_unavailable' };
  }
}

export async function loadOwnProfile(client, userId) {
  if (typeof userId !== 'string' || !userId) {
    return { ok: false, reason: 'missing' };
  }
  try {
    const { data, error } = await client
      .from('profiles')
      .select('id, role, active, full_name')
      .eq('id', userId)
      .maybeSingle();
    if (error) return { ok: false, reason: 'error' };
    if (!data) return { ok: false, reason: 'missing' };
    if (data.id !== userId) return { ok: false, reason: 'missing' };
    if (!isValidRole(data.role)) return { ok: false, reason: 'missing' };
    if (data.active !== true) return { ok: false, reason: 'inactive' };
    return {
      ok: true,
      profile: {
        id: data.id,
        role: data.role,
        active: true,
        full_name: data.full_name ?? null,
      },
    };
  } catch {
    return { ok: false, reason: 'error' };
  }
}

export async function checkSession(client) {
  try {
    const sessionRes = await client.auth.getSession();
    const session = sessionRes?.data?.session ?? null;
    if (!session) return { status: 'signed_out' };

    let user = null;
    try {
      const userRes = await client.auth.getUser();
      user = userRes?.data?.user ?? null;
    } catch {
      user = null;
    }
    const userId = user?.id ?? session.user?.id ?? null;
    if (!userId) return { status: 'inactive' };

    const profileRes = await loadOwnProfile(client, userId);
    if (!profileRes.ok) return { status: 'inactive' };
    return { status: 'active', profile: profileRes.profile, user };
  } catch {
    return { status: 'signed_out' };
  }
}

export async function signOut(client) {
  try {
    await client.auth.signOut();
    return { ok: true };
  } catch {
    return { ok: false };
  }
}

export function createSessionGuard(client, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const {
    onChange,
    onDeactivated,
    setIntervalImpl = setInterval,
    clearIntervalImpl = clearInterval,
    setTimeoutImpl = setTimeout,
    clearTimeoutImpl = clearTimeout,
    addEventListenerImpl =
      typeof window !== 'undefined' && typeof window.addEventListener === 'function'
        ? window.addEventListener.bind(window)
        : null,
    removeEventListenerImpl =
      typeof window !== 'undefined' && typeof window.removeEventListener === 'function'
        ? window.removeEventListener.bind(window)
        : null,
    intervalMs = 30000,
  } = opts;

  let stopped = false;
  let inFlight = null;
  let authTimer = null;

  function emit(payload) {
    if (typeof onChange !== 'function') return;
    try {
      onChange(payload);
    } catch {
      // Callbacks must never break the guard.
    }
  }

  function scheduleCheck() {
    const pending = runCheck();
    if (pending && typeof pending.catch === 'function') {
      pending.catch(() => {});
    }
  }

  function runCheck() {
    if (stopped) return Promise.resolve(null);
    if (inFlight) return inFlight;
    const p = (async () => {
      try {
        let result;
        try {
          result = await checkSession(client);
        } catch {
          result = { status: 'signed_out' };
        }
        if (stopped) return result;
        if (result && result.status === 'active') {
          emit({ status: 'active', profile: result.profile });
          return result;
        }
        if (result && result.status === 'inactive') {
          try {
            await signOut(client);
          } catch {
            // Still deactivate the UI if sign-out fails.
          }
          if (!stopped) {
            try {
              if (typeof onDeactivated === 'function') onDeactivated();
            } catch {
              // Ignore callback errors.
            }
            emit({ status: 'inactive' });
          }
          return result;
        }
        emit({ status: 'signed_out' });
        return result;
      } finally {
        if (inFlight === p) inFlight = null;
      }
    })();
    inFlight = p;
    return p;
  }

  const onFocus = () => {
    if (stopped) return;
    scheduleCheck();
  };

  const onVisibility = () => {
    if (stopped) return;
    if (typeof document !== 'undefined' && document.visibilityState && document.visibilityState !== 'visible') {
      return;
    }
    scheduleCheck();
  };

  if (addEventListenerImpl) {
    try {
      addEventListenerImpl('focus', onFocus);
      addEventListenerImpl('visibilitychange', onVisibility);
    } catch {
      // Ignore listener registration failures.
    }
  }

  let authSub = null;
  if (client && client.auth && typeof client.auth.onAuthStateChange === 'function') {
    try {
      authSub = client.auth.onAuthStateChange(() => {
        if (stopped) return;
        if (authTimer != null) clearTimeoutImpl(authTimer);
        authTimer = setTimeoutImpl(() => {
          authTimer = null;
          if (!stopped) scheduleCheck();
        }, 0);
      });
    } catch {
      authSub = null;
    }
  }

  const intervalId = setIntervalImpl(() => {
    if (!stopped) scheduleCheck();
  }, intervalMs);

  function unsubscribeAuth() {
    try {
      if (typeof authSub === 'function') {
        const maybe = authSub();
        if (maybe && typeof maybe.unsubscribe === 'function') maybe.unsubscribe();
      } else if (
        authSub &&
        authSub.data &&
        authSub.data.subscription &&
        typeof authSub.data.subscription.unsubscribe === 'function'
      ) {
        authSub.data.subscription.unsubscribe();
      } else if (authSub && typeof authSub.unsubscribe === 'function') {
        authSub.unsubscribe();
      }
    } catch {
      // Ignore unsubscribe failures.
    }
  }

  function stop() {
    if (stopped) return;
    stopped = true;
    try {
      clearIntervalImpl(intervalId);
    } catch {
      // Ignore clear failures.
    }
    if (addEventListenerImpl && removeEventListenerImpl) {
      try {
        removeEventListenerImpl('focus', onFocus);
      } catch {
        // Ignore
      }
      try {
        removeEventListenerImpl('visibilitychange', onVisibility);
      } catch {
        // Ignore
      }
    }
    if (authTimer != null) {
      try {
        clearTimeoutImpl(authTimer);
      } catch {
        // Ignore
      }
      authTimer = null;
    }
    unsubscribeAuth();
  }

  scheduleCheck();

  return { stop, tick: runCheck };
}
