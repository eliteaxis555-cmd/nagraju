'use client';

import { useEffect, useRef } from 'react';
import { createLiveSubscription } from './realtime.mjs';

export function useLiveRefresh(client, tables, refresh, options = {}) {
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;

  const opts = options && typeof options === 'object' ? options : {};
  const channelName = opts.channelName ?? 'dashboard-live';
  const debounceMs = opts.debounceMs ?? 250;
  const tablesKey = Array.isArray(tables) ? [...tables].sort().join(',') : '__default__';

  useEffect(() => {
    if (!client) return undefined;
    const subscription = createLiveSubscription(client, {
      tables: Array.isArray(tables) ? tables : undefined,
      channelName,
      debounceMs,
      onChange: () => {
        if (typeof refreshRef.current === 'function') refreshRef.current();
      },
    });
    return () => {
      subscription.stop();
    };
  }, [client, tablesKey, channelName, debounceMs]);

  return undefined;
}
