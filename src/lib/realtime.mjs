// Pure single-channel Realtime subscription factory. Emits ids/status signals only.

export const LIVE_TABLES = ['calls', 'tickets', 'followups', 'wallet_entries'];

export function createLiveSubscription(client, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const {
    tables: requestedTables,
    onChange,
    channelName = 'dashboard-live',
    debounceMs = 250,
    setTimer = (fn, ms) => setTimeout(fn, ms),
    clearTimer = (id) => clearTimeout(id),
  } = opts;

  const allowed = new Set(LIVE_TABLES);
  let tables = [...LIVE_TABLES];
  if (Array.isArray(requestedTables)) {
    const requested = new Set(
      requestedTables.filter((table) => typeof table === 'string' && allowed.has(table)),
    );
    tables = LIVE_TABLES.filter((table) => requested.has(table));
  }

  let stopped = false;
  let timerId = null;
  let pending = [];
  let removed = false;

  const flush = () => {
    timerId = null;
    if (stopped) return;
    const batch = pending;
    pending = [];
    if (typeof onChange === 'function') {
      try {
        onChange(batch);
      } catch {
        // Callbacks must never break the subscription.
      }
    }
  };

  const enqueue = (signal) => {
    if (stopped) return;
    pending.push(signal);
    if (timerId === null) {
      timerId = setTimer(flush, debounceMs);
    }
  };

  let channel = null;
  if (client && typeof client.channel === 'function') {
    try {
      channel = client.channel(channelName);
    } catch {
      channel = null;
    }
  }

  if (channel && typeof channel.on === 'function') {
    for (const table of tables) {
      channel.on(
        'postgres_changes',
        { event: '*', schema: 'public', table },
        (payload) => {
          if (stopped) return;
          const id = payload?.new?.id ?? payload?.old?.id ?? null;
          enqueue({
            table,
            eventType: payload?.eventType ?? 'UNKNOWN',
            id: id ?? null,
          });
        },
      );
    }
  }

  if (channel && typeof channel.subscribe === 'function') {
    try {
      channel.subscribe();
    } catch {
      // Ignore subscribe failures.
    }
  }

  function stop() {
    if (stopped) return;
    stopped = true;
    if (timerId !== null) {
      try {
        clearTimer(timerId);
      } catch {
        // Ignore clear failures.
      }
      timerId = null;
    }
    pending = [];
    if (!removed && channel && client && typeof client.removeChannel === 'function') {
      removed = true;
      try {
        client.removeChannel(channel);
      } catch {
        // Ignore removal failures.
      }
    }
  }

  return { channelName, tables: [...tables], stop };
}
