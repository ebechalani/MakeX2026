// The Season 2027 seed. It must equal section 8 of supabase/registration-2027.sql (seed.test.ts compares them).
import type { Settings } from './types';

export interface SeedCategory { code: string; name: string; min_age: number | null; max_age: number | null; sort_order: number }

export const SEED_CATEGORIES = [
  { code: 'fire-cadet-4-5', name: 'Fire Cadet', min_age: 4, max_age: 5, sort_order: 10 },
  { code: 'fire-cadet-6-7', name: 'Fire Cadet', min_age: 6, max_age: 7, sort_order: 20 },
  { code: 'fire-fighter-8-9', name: 'Fire Fighter', min_age: 8, max_age: 9, sort_order: 30 },
  { code: 'fire-rescue-10-12', name: 'Fire Rescue', min_age: 10, max_age: 12, sort_order: 40 },
  { code: 'fire-rescue-13-15', name: 'Fire Rescue', min_age: 13, max_age: 15, sort_order: 50 },
  { code: 'fire-chief-14-17', name: 'Fire Chief', min_age: 14, max_age: 17, sort_order: 60 },
  { code: 'inspire-code-courier', name: 'MakeX Inspire — Code Courier', min_age: 8, max_age: 12, sort_order: 70 },
  { code: 'starter-signal-rise', name: 'MakeX Starter — Signal Rise', min_age: 11, max_age: 13, sort_order: 80 },
  { code: 'capelli-soccer', name: 'Capelli Soccer', min_age: null, max_age: null, sort_order: 90 },
  { code: 'drone', name: 'Drone', min_age: null, max_age: null, sort_order: 100 },
] as const satisfies readonly SeedCategory[];

// Declared with the type of design 1.2 (not inferred), so that closing_date is `string | null` and currency a Currency.
export const DEFAULT_SETTINGS: Omit<Settings, 'updated_at'> = { registration_open: true, closing_date: null, reference_date: '2027-01-01',
  currency: 'USD', allow_multi_category: true, bank_details: '', omt_details: '', whish_details: '', contact_details: '' };
