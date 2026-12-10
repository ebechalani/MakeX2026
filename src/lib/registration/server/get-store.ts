import 'server-only';
import { serviceDb } from './db';
import { demoStoreEnabled } from './env';
import { memoryStore, type MemoryStore, type MemoryStoreOptions } from './memory-store';
import type { Store } from './store';
import { supabaseStore } from './supabase-store';

// The demo instance lives on globalThis: Next may load this module more than once in one server process.
const holder = globalThis as unknown as { __makexRegistrationMemoryStore?: MemoryStore };

/** Decided on every request, so that `next build` never needs the secrets: memory in demo mode, else Supabase. */
export function getStore(): Store {
  return demoStoreEnabled() ? (holder.__makexRegistrationMemoryStore ??= memoryStore()) : supabaseStore(serviceDb());
}

/** The demo memory store (demo-receipt route, tests that write rows directly), or null when demo mode is off. */
export function getDemoStore(): MemoryStore | null {
  return demoStoreEnabled() ? (holder.__makexRegistrationMemoryStore ??= memoryStore()) : null;
}

/**
 * Tests only: forget the demo instance, so that the next getStore() starts from the seed. With options, the next instance is
 * made with them now (for example `{ classCodes: false }`: a database where simulator-class-code.sql was not run).
 */
export function resetDemoStore(options?: MemoryStoreOptions): void {
  delete holder.__makexRegistrationMemoryStore;
  if (options) holder.__makexRegistrationMemoryStore = memoryStore(options);
}
