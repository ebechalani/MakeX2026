import 'server-only';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { supabaseEnv } from './env';
import { NotSetUpError } from './errors';

let cached: { url: string; serviceKey: string; client: SupabaseClient } | undefined;

/**
 * The service-role client (it bypasses row level security). Created lazily on first use and kept for the process;
 * the environment is checked on every call, and a changed URL or key makes a new client. Never call auth.signIn* on it.
 */
export function serviceDb(): SupabaseClient {
  const env = supabaseEnv();
  if (!env) throw new NotSetUpError('NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is missing or unsafe');
  if (cached && cached.url === env.url && cached.serviceKey === env.serviceKey) return cached.client;
  const client = createClient(env.url, env.serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    db: { timeout: 10_000 },
  });
  cached = { url: env.url, serviceKey: env.serviceKey, client };
  return client;
}
