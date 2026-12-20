// Sole browser environment reader for the dashboard.
// Reads only NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.
// Dependency-free pure ESM so zero-dependency Node tests can import it directly.

export function normaliseBrowserConfig(input) {
  const urlRaw = input && typeof input === 'object' ? input.url : undefined;
  const keyRaw = input && typeof input === 'object' ? input.key : undefined;
  if (typeof urlRaw !== 'string' || typeof keyRaw !== 'string') {
    return { ok: false, error: 'missing_config' };
  }
  const url = urlRaw.trim();
  const key = keyRaw.trim();
  if (!url || !key) {
    return { ok: false, error: 'missing_config' };
  }
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return { ok: false, error: 'missing_config' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: 'missing_config' };
  }
  return {
    ok: true,
    config: {
      url: url.replace(/\/+$/, ''),
      publishableKey: key,
    },
  };
}

export function getBrowserConfig() {
  // Safe guard for non-browser importers: `process` may be absent. Next inlines
  // the two direct NEXT_PUBLIC literals below at build time.
  const env = typeof process !== 'undefined' ? process.env : {};
  let url;
  let key;
  if (env) {
    try {
      url = process.env.NEXT_PUBLIC_SUPABASE_URL;
      key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    } catch {
      url = undefined;
      key = undefined;
    }
  }
  return normaliseBrowserConfig({ url, key });
}
