-- MakeX Lebanon · Registration 2027
-- Run once in Supabase: SQL Editor → New query → paste this file → Run. Safe to run again:
-- it only creates what is missing and never changes your categories, prices or settings.
-- Only the website's server (service role key) can read or write these tables: row level
-- security is ON with no policies, and the anon / authenticated roles have no rights on them.
-- Never add views, functions or policies on the reg_ tables, and never turn on Realtime for them.
BEGIN;

-- 1. School and club accounts
CREATE TABLE IF NOT EXISTS public.reg_accounts (
  id                uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  username          text        NOT NULL UNIQUE CHECK (username ~ '^[a-z0-9._-]{3,32}$'),
  password_hash     text        NOT NULL CHECK (password_hash LIKE 'scrypt$%'),
  org_name          text        NOT NULL CHECK (char_length(org_name) BETWEEN 2 AND 120 AND org_name = btrim(org_name)),
  org_type          text        NOT NULL CHECK (org_type IN ('school', 'club')),
  contact_name      text        NOT NULL CHECK (char_length(contact_name) BETWEEN 2 AND 80 AND contact_name = btrim(contact_name)),
  phone             text        NOT NULL CHECK (phone ~ '^\+?[0-9]{7,15}$'),
  email             text        NOT NULL CHECK (char_length(email) <= 254 AND email ~ '^[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$'),
  consent_at        timestamptz NOT NULL,
  status            text        NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'suspended')),
  status_changed_at timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);

-- 2. Sessions: only a SHA-256 hash of the cookie token is stored
CREATE TABLE IF NOT EXISTS public.reg_sessions (
  token_hash text        PRIMARY KEY CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  kind       text        NOT NULL CHECK (kind IN ('school', 'admin')),
  account_id uuid        REFERENCES public.reg_accounts (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  CONSTRAINT reg_sessions_kind_account CHECK ((kind = 'admin') = (account_id IS NULL))
);
CREATE INDEX IF NOT EXISTS reg_sessions_account ON public.reg_sessions (account_id);
CREATE INDEX IF NOT EXISTS reg_sessions_expires ON public.reg_sessions (expires_at);

-- 3. Log-in and sign-up attempts (rate limits); keys are keyed hashes, never usernames or IPs
CREATE TABLE IF NOT EXISTS public.reg_login_attempts (
  id         uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  scope      text        NOT NULL CHECK (scope IN ('account', 'ip', 'admin_ip', 'signup_ip', 'signup_all')),
  key_hash   text        NOT NULL CHECK (key_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS reg_login_attempts_key_time ON public.reg_login_attempts (key_hash, created_at);
CREATE INDEX IF NOT EXISTS reg_login_attempts_time     ON public.reg_login_attempts (created_at);

-- 4. Categories of the season (price NULL = not set yet; age NULL = no limit)
CREATE TABLE IF NOT EXISTS public.reg_categories (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  code        text        NOT NULL UNIQUE CHECK (code ~ '^[a-z0-9-]{2,40}$'),
  name        text        NOT NULL CHECK (char_length(name) BETWEEN 2 AND 80 AND name = btrim(name)),
  min_age     smallint    CHECK (min_age BETWEEN 0 AND 99),
  max_age     smallint    CHECK (max_age BETWEEN 0 AND 99),
  price_cents bigint      CHECK (price_cents BETWEEN 0 AND 10000000),
  active      boolean     NOT NULL DEFAULT true,
  sort_order  integer     NOT NULL DEFAULT 0 CHECK (sort_order BETWEEN 0 AND 999),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT reg_categories_age_order CHECK (min_age IS NULL OR max_age IS NULL OR min_age <= max_age)
);

-- 5. Students: one row per registration (a student in two categories = two rows)
CREATE TABLE IF NOT EXISTS public.reg_students (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id    uuid        NOT NULL REFERENCES public.reg_accounts (id) ON DELETE RESTRICT,
  category_id   uuid        NOT NULL REFERENCES public.reg_categories (id) ON DELETE RESTRICT,
  first_name    text        NOT NULL CHECK (char_length(first_name) BETWEEN 1 AND 60 AND first_name = btrim(first_name)),
  last_name     text        NOT NULL CHECK (char_length(last_name) BETWEEN 1 AND 60 AND last_name = btrim(last_name)),
  date_of_birth date        NOT NULL CHECK (date_of_birth >= DATE '1920-01-01'),
  team_name     text        CHECK (char_length(team_name) BETWEEN 1 AND 60),
  parent_phone  text        CHECK (parent_phone ~ '^\+?[0-9]{7,15}$'),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS reg_students_once_per_category
  ON public.reg_students (account_id, category_id, lower(first_name), lower(last_name), date_of_birth);
CREATE INDEX IF NOT EXISTS reg_students_category ON public.reg_students (category_id);

-- 6. Payments recorded by schools, checked by the organiser
CREATE TABLE IF NOT EXISTS public.reg_payments (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id   uuid        NOT NULL REFERENCES public.reg_accounts (id) ON DELETE RESTRICT,
  method       text        NOT NULL CHECK (method IN ('bank_transfer', 'omt', 'whish', 'cash', 'other')),
  amount_cents bigint      NOT NULL CHECK (amount_cents BETWEEN 1 AND 100000000),
  paid_on      date        NOT NULL CHECK (paid_on >= DATE '2026-01-01'),
  reference    text        NOT NULL DEFAULT '' CHECK (char_length(reference) <= 100),
  receipt_path text        NOT NULL UNIQUE CHECK (receipt_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp|pdf)$'),
  receipt_type text        NOT NULL CHECK (receipt_type IN ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
  status       text        NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'verified', 'rejected')),
  review_note  text        CHECK (char_length(review_note) <= 500),
  reviewed_at  timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT reg_payments_reviewed    CHECK ((status = 'pending') = (reviewed_at IS NULL)),
  CONSTRAINT reg_payments_reject_note CHECK (status <> 'rejected' OR char_length(btrim(coalesce(review_note, ''))) > 0)
);
CREATE INDEX IF NOT EXISTS reg_payments_account ON public.reg_payments (account_id);
CREATE INDEX IF NOT EXISTS reg_payments_pending ON public.reg_payments (created_at) WHERE status = 'pending';

-- 7. Settings: exactly one row (id = 1)
CREATE TABLE IF NOT EXISTS public.reg_settings (
  id                   smallint    PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  registration_open    boolean     NOT NULL DEFAULT true,
  closing_date         date,
  reference_date       date        NOT NULL DEFAULT DATE '2027-01-01',
  currency             text        NOT NULL DEFAULT 'USD' CHECK (currency IN ('USD', 'EUR')),
  allow_multi_category boolean     NOT NULL DEFAULT true,
  bank_details         text        NOT NULL DEFAULT '' CHECK (char_length(bank_details) <= 1000),
  omt_details          text        NOT NULL DEFAULT '' CHECK (char_length(omt_details) <= 1000),
  whish_details        text        NOT NULL DEFAULT '' CHECK (char_length(whish_details) <= 1000),
  contact_details      text        NOT NULL DEFAULT '' CHECK (char_length(contact_details) <= 300),
  updated_at           timestamptz NOT NULL DEFAULT now()
);

-- 8. Seed: the ten Season 2027 categories (prices not set yet) and the settings row
INSERT INTO public.reg_categories (code, name, min_age, max_age, sort_order) VALUES
  ('fire-cadet-4-5', 'Fire Cadet', 4, 5, 10),
  ('fire-cadet-6-7', 'Fire Cadet', 6, 7, 20),
  ('fire-fighter-8-9', 'Fire Fighter', 8, 9, 30),
  ('fire-rescue-10-12', 'Fire Rescue', 10, 12, 40),
  ('fire-rescue-13-15', 'Fire Rescue', 13, 15, 50),
  ('fire-chief-14-17', 'Fire Chief', 14, 17, 60),
  ('inspire-code-courier', 'MakeX Inspire — Code Courier', 8, 12, 70),
  ('starter-signal-rise', 'MakeX Starter — Signal Rise', 11, 13, 80),
  ('capelli-soccer', 'Capelli Soccer', NULL, NULL, 90),
  ('drone', 'Drone', NULL, NULL, 100)
ON CONFLICT (code) DO NOTHING;
INSERT INTO public.reg_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- 9. Lock the tables: RLS on, no policies, no rights for anon/authenticated, explicit rights for the server
ALTER TABLE public.reg_accounts       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reg_sessions       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reg_login_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reg_categories     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reg_students       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reg_payments       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reg_settings       ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.reg_accounts, public.reg_sessions, public.reg_login_attempts, public.reg_categories,
  public.reg_students, public.reg_payments, public.reg_settings FROM anon, authenticated;
-- BYPASSRLS does not bypass table privileges, so service_role is granted explicitly (no-op where Supabase already did).
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.reg_accounts, public.reg_sessions, public.reg_login_attempts,
  public.reg_categories, public.reg_students, public.reg_payments, public.reg_settings TO service_role;

-- 10. Private bucket for receipts (re-running puts back public = false)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('registration-receipts', 'registration-receipts', false, 4194304,
        ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
ON CONFLICT (id) DO UPDATE
  SET public = false, file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;

-- 11. Guard: the anon and authenticated roles never see or write receipt files, whatever other storage
-- policies exist. It grants nothing; the server (service role) and the 2-minute signed links are not affected.
DO $guard$
BEGIN
  DROP POLICY IF EXISTS reg_receipts_server_only ON storage.objects;
  CREATE POLICY reg_receipts_server_only ON storage.objects AS RESTRICTIVE FOR ALL TO anon, authenticated
    USING (bucket_id IS DISTINCT FROM 'registration-receipts')
    WITH CHECK (bucket_id IS DISTINCT FROM 'registration-receipts');
EXCEPTION WHEN insufficient_privilege THEN
  RAISE WARNING 'The receipts guard policy could not be created (%). See the README, section Registration 2027.', SQLERRM;
END
$guard$;

COMMIT;

SELECT 'Registration 2027 is ready' AS result,
       (SELECT count(*) FROM public.reg_categories) AS categories,
       (SELECT public FROM storage.buckets WHERE id = 'registration-receipts') AS bucket_is_public,
       (SELECT count(*) FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects'
          AND policyname = 'reg_receipts_server_only' AND permissive = 'RESTRICTIVE') AS receipts_guard,
       (SELECT count(*) FROM pg_publication_tables WHERE schemaname = 'public' AND tablename LIKE 'reg\_%') AS realtime_tables;
