// Browser client factory.
// The only browser module that statically imports the Supabase client library;
// all environment reads live in browser-config.mjs.
import { createClient } from '@supabase/supabase-js';
import { getBrowserConfig } from './browser-config.mjs';

export { getBrowserConfig };

export function createDashboardClient(config) {
  return createClient(config.url, config.publishableKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
    },
  });
}
