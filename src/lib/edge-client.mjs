// Dependency-free authenticated Edge Function invoke helper.
// Imports only browser-config so zero-dependency Node tests load it directly.

import { getBrowserConfig } from './browser-config.mjs';

const FUNCTION_NAME_PATTERN = /^[a-z0-9][a-z0-9-]*$/;

export async function invokeDashboardFunction(client, name, body, options = {}) {
  if (typeof name !== 'string' || !FUNCTION_NAME_PATTERN.test(name)) {
    return { ok: false, status: 0, data: { ok: false, error: 'invalid_function' } };
  }

  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const getConfig = options.getConfig ?? getBrowserConfig;

  let configResult;
  try {
    configResult = getConfig();
  } catch {
    configResult = { ok: false, error: 'missing_config' };
  }
  if (!configResult || !configResult.ok) {
    return { ok: false, status: 0, data: { ok: false, error: 'missing_config' } };
  }

  let token = null;
  try {
    const { data } = await client.auth.getSession();
    token = data?.session?.access_token;
  } catch {
    token = null;
  }
  if (typeof token !== 'string' || token.trim().length === 0) {
    return { ok: false, status: 401, data: { ok: false, error: 'unauthorized' } };
  }

  let response;
  try {
    response = await fetchImpl(configResult.config.url + '/functions/v1/' + name, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        apikey: configResult.config.publishableKey,
        Authorization: 'Bearer ' + token,
      },
      body: JSON.stringify(body ?? {}),
    });
  } catch {
    return { ok: false, status: 0, data: { ok: false, error: 'network_error' } };
  }

  const status = typeof response?.status === 'number' ? response.status : 0;
  let data = {};
  try {
    const parsed = await response.json();
    data = parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    data = {};
  }

  return {
    ok: status >= 200 && status < 300 && data?.ok === true,
    status,
    data,
  };
}
