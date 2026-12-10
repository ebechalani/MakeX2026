import 'server-only';

// Every variable is read inside a function, never at module top level: `next build` loads the route modules to collect
// their configuration, and a module that reads or checks variables at import fails it. The server-only variables are
// read on every call. The two NEXT_PUBLIC_ ones are not: `next build` writes their build-time values into the server
// code too, so a change needs a new build (Vercel: Redeploy). The anon-key check below therefore sees the value that
// the browsers also receive, which is the one that must not hold a secret.

/** True when the public anon key variable holds a secret: an sb_secret_ key, the service key itself, or a service_role JWT. */
function anonKeyHoldsSecret(anonKey: string | undefined, serviceKey: string | undefined): boolean {
  if (!anonKey) return false;
  if (anonKey.startsWith('sb_secret_')) return true;
  if (serviceKey && anonKey === serviceKey) return true;
  const parts = anonKey.split('.');
  if (parts.length === 3) {
    try {
      const payload: unknown = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
      if (payload !== null && typeof payload === 'object' && (payload as { role?: unknown }).role === 'service_role') return true;
    } catch {
      // a middle part that does not parse is ignored
    }
  }
  return false;
}

/**
 * The project URL (the existing public variable, reused on the server) and the service-role key (server only).
 * null when either is missing, or when NEXT_PUBLIC_SUPABASE_ANON_KEY holds a secret key: that value is inlined
 * into every page of the portal, so the section refuses to work (routes answer 503) until it is fixed.
 */
export function supabaseEnv(): { url: string; serviceKey: string } | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (anonKeyHoldsSecret(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, serviceKey)) {
    console.error('[registration] a secret key is in NEXT_PUBLIC_SUPABASE_ANON_KEY');
    return null;
  }
  return url && serviceKey ? { url, serviceKey } : null;
}

/**
 * The organiser password of this section (REGISTRATION_ADMIN_PASSWORD). No fallback: null when it is missing, has fewer
 * than 16 characters (code points) or fewer than 10 different ones, is only digits, or contains "makex" in any letter
 * case; organiser log-in is then refused. Design D4 and 4.7 count on it being long and random, because the only limit
 * on organiser guesses is per IP address (security review, finding 1). The legacy ADMIN_PASSWORD of /admin is never read.
 */
export function adminPassword(): string | null {
  const value = process.env.REGISTRATION_ADMIN_PASSWORD;
  if (typeof value !== 'string') return null;
  const chars = Array.from(value);
  if (chars.length < 16 || new Set(chars).size < 10 || /^\d+$/.test(value) || value.toLowerCase().includes('makex')) return null;
  return value;
}

/**
 * REGISTRATION_DEMO_STORE=memory switches to the in-memory store (tests and browser checks on a private copy).
 * It throws (the route answers 500) when it is set on Vercel or next to a real service key.
 */
export function demoStoreEnabled(): boolean {
  if (process.env.REGISTRATION_DEMO_STORE !== 'memory') return false;
  if (process.env.VERCEL !== undefined || process.env.VERCEL_ENV !== undefined || process.env.SUPABASE_SERVICE_ROLE_KEY !== undefined) {
    throw new Error('REGISTRATION_DEMO_STORE=memory is refused on Vercel and next to SUPABASE_SERVICE_ROLE_KEY');
  }
  return true;
}

/** The strength rule of a simulator check secret, the same on both sites (design 8). */
function strongSimulatorSecret(value: string | undefined): value is string {
  if (typeof value !== 'string') return false;
  const chars = Array.from(value);
  return chars.length >= 32 && new Set(chars).size >= 12 && !value.toLowerCase().includes('makex');
}

let simulatorSecretMissingLogged = false;

/**
 * The secrets that www.makexlebanon.com may send to the simulator check (route 25): SIMULATOR_CHECK_SECRET when it has
 * at least 32 characters, at least 12 different ones, and no "makex" in any letter case; a weaker value counts as
 * missing. None: the check answers 401 to every call, as for a wrong secret, and this server copy logs it once.
 */
export function simulatorCheckSecrets(): string[] {
  const value = process.env.SIMULATOR_CHECK_SECRET;
  const secrets = strongSimulatorSecret(value) ? [value] : [];
  if (secrets.length === 0 && !simulatorSecretMissingLogged) {
    simulatorSecretMissingLogged = true;
    console.error('[registration] simulator check secret is not set');
  }
  return secrets;
}
