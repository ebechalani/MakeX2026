-- MakeX Lebanon · Registration 2027: checks for supabase/registration-2027.sql on a local Postgres.
-- Order (see the README, "For developers"): supabase-stub.sql, then registration-2027.sql twice, then
--   UPDATE public.reg_categories SET price_cents = 5000 WHERE code = 'drone';
--   UPDATE storage.buckets SET public = true WHERE id = 'registration-receipts';
-- then registration-2027.sql a third time, then simulator-signup.sql (it adds the eighth table, reg_sim_use), then
-- this file (after simulator-class-code.sql and payments-recorded.sql, as the README says, it holds as well: the ninth
-- table, reg_removed_payments, is checked by payments-recorded.checks.sql). Run it with psql -v ON_ERROR_STOP=1:
-- every check raises 'FAIL: ...' when it does not hold, and the last line prints 'all checks passed'.
-- The data checks (4 and 5) run inside BEGIN ... ROLLBACK and leave nothing behind.

-- 1. Objects: 8 tables (the 7 of this file and reg_sim_use of simulator-signup.sql), RLS on, no policies, no rights for
--    anon/authenticated, all four for service_role, no functions, views or triggers, one guard policy on
--    storage.objects, no table in a publication.
DO $$
DECLARE
  tables text[] := ARRAY['reg_accounts', 'reg_sessions', 'reg_login_attempts', 'reg_categories',
                         'reg_students', 'reg_payments', 'reg_settings', 'reg_sim_use'];
  t text;
  r text;
  p text;
  n int;
  pol record;
BEGIN
  FOREACH t IN ARRAY tables LOOP
    IF to_regclass('public.' || t) IS NULL THEN RAISE EXCEPTION 'FAIL: table public.% is missing', t; END IF;
    IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = to_regclass('public.' || t)) THEN
      RAISE EXCEPTION 'FAIL: row level security is off on %', t;
    END IF;
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
      FOREACH p IN ARRAY ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE'] LOOP
        IF has_table_privilege(r, 'public.' || t, p) THEN RAISE EXCEPTION 'FAIL: % has % on %', r, p, t; END IF;
      END LOOP;
    END LOOP;
    FOREACH p IN ARRAY ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE'] LOOP
      IF NOT has_table_privilege('service_role', 'public.' || t, p) THEN
        RAISE EXCEPTION 'FAIL: service_role lacks % on %', p, t;
      END IF;
    END LOOP;
  END LOOP;
  SELECT count(*) INTO n FROM pg_class c JOIN pg_namespace s ON s.oid = c.relnamespace
   WHERE s.nspname = 'public' AND c.relkind = 'r' AND c.relname LIKE 'reg\_%'
     AND c.relname <> 'reg_removed_payments'; -- the table of payments-recorded.sql, checked by its own checks file
  IF n <> 8 THEN RAISE EXCEPTION 'FAIL: % reg_ tables in public (expected 8, besides reg_removed_payments)', n; END IF;
  RAISE NOTICE 'ok: the 8 tables exist with row level security on';
  RAISE NOTICE 'ok: anon and authenticated have no rights on them; service_role has SELECT, INSERT, UPDATE and DELETE';

  SELECT count(*) INTO n FROM pg_policies WHERE schemaname = 'public' AND tablename = ANY (tables);
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL: % policies on the reg_ tables (expected 0)', n; END IF;
  RAISE NOTICE 'ok: 0 policies on the reg_ tables';

  SELECT count(*) INTO n FROM pg_proc f JOIN pg_namespace s ON s.oid = f.pronamespace
   WHERE s.nspname = 'public' AND f.proname LIKE 'reg\_%'
     AND f.proname <> 'reg_sim_code_not_shared'; -- the one guard of simulator-class-code.sql, checked by its own checks file
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL: % functions named reg_%% in public', n; END IF;
  SELECT count(*) INTO n FROM pg_views WHERE schemaname = 'public' AND viewname LIKE 'reg\_%';
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL: % views named reg_%% in public', n; END IF;
  SELECT count(*) INTO n FROM pg_trigger WHERE NOT tgisinternal
     AND tgrelid IN (SELECT to_regclass('public.' || x) FROM unnest(tables) AS x)
     AND tgname NOT IN ('reg_students_sim_code_not_shared', 'reg_accounts_sim_class_code_not_shared'); -- the guard's triggers
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL: % triggers on the reg_ tables', n; END IF;
  RAISE NOTICE 'ok: no reg_ function or view in public, no trigger on the reg_ tables (apart from the class code guard)';

  SELECT count(*) INTO n FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects';
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL: % policies on storage.objects (expected exactly 1)', n; END IF;
  SELECT * INTO pol FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects';
  IF pol.policyname <> 'reg_receipts_server_only' OR pol.permissive <> 'RESTRICTIVE' OR pol.cmd <> 'ALL'
     OR NOT (pol.roles @> ARRAY['anon', 'authenticated']::name[] AND pol.roles <@ ARRAY['anon', 'authenticated']::name[])
     OR pol.qual NOT LIKE '%registration-receipts%' OR pol.with_check NOT LIKE '%registration-receipts%' THEN
    RAISE EXCEPTION 'FAIL: unexpected storage.objects policy: % % % % % / %',
      pol.policyname, pol.permissive, pol.cmd, pol.roles, pol.qual, pol.with_check;
  END IF;
  RAISE NOTICE 'ok: storage.objects has exactly one policy: reg_receipts_server_only, RESTRICTIVE, FOR ALL TO %', pol.roles;

  SELECT count(*) INTO n FROM pg_publication_tables WHERE schemaname = 'public' AND tablename LIKE 'reg\_%';
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL: % reg_ tables are in a publication (realtime)', n; END IF;
  RAISE NOTICE 'ok: no reg_ table is in a publication';
END $$;

-- 2. Bucket: private, 4194304 bytes, the four receipt types (also after the third run re-asserted it).
DO $$
DECLARE b record;
BEGIN
  SELECT * INTO b FROM storage.buckets WHERE id = 'registration-receipts';
  IF NOT FOUND THEN RAISE EXCEPTION 'FAIL: bucket registration-receipts is missing'; END IF;
  IF b.public IS DISTINCT FROM false THEN RAISE EXCEPTION 'FAIL: bucket public = %', b.public; END IF;
  IF b.name <> 'registration-receipts' OR b.file_size_limit IS DISTINCT FROM 4194304 THEN
    RAISE EXCEPTION 'FAIL: bucket name or size limit: % %', b.name, b.file_size_limit;
  END IF;
  IF b.allowed_mime_types IS DISTINCT FROM ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf'] THEN
    RAISE EXCEPTION 'FAIL: bucket types %', b.allowed_mime_types;
  END IF;
  RAISE NOTICE 'ok: bucket registration-receipts is private, % bytes, types %', b.file_size_limit, b.allowed_mime_types;
END $$;

-- 3. Seed: the ten categories of design 2.2, drone priced 5000 by the idempotence step (kept by the third run),
--    every other price NULL, all active; one settings row with the defaults.
DO $$
DECLARE n int; s record;
BEGIN
  SELECT count(*) INTO n FROM public.reg_categories;
  IF n <> 10 THEN RAISE EXCEPTION 'FAIL: % categories (expected 10)', n; END IF;
  SELECT count(*) INTO n
    FROM (VALUES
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
    ) AS e(code, name, min_age, max_age, sort_order)
    JOIN public.reg_categories c
      ON c.code = e.code AND c.name = e.name AND c.sort_order = e.sort_order
     AND c.min_age IS NOT DISTINCT FROM e.min_age::smallint AND c.max_age IS NOT DISTINCT FROM e.max_age::smallint;
  IF n <> 10 THEN RAISE EXCEPTION 'FAIL: only % of the 10 seeded categories match design 2.2', n; END IF;
  SELECT count(*) INTO n FROM public.reg_categories WHERE NOT active;
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL: % inactive categories', n; END IF;
  SELECT count(*) INTO n FROM public.reg_categories WHERE code <> 'drone' AND price_cents IS NOT NULL;
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL: % categories other than drone have a price', n; END IF;
  IF (SELECT price_cents FROM public.reg_categories WHERE code = 'drone') IS DISTINCT FROM 5000 THEN
    RAISE EXCEPTION 'FAIL: the drone price was not kept by the third run (expected 5000)';
  END IF;
  RAISE NOTICE 'ok: 10 categories as seeded, all active, prices NULL except drone = 5000 (kept by the re-run)';

  SELECT count(*) INTO n FROM public.reg_settings;
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL: % settings rows (expected 1)', n; END IF;
  SELECT * INTO s FROM public.reg_settings;
  IF s.id <> 1 OR s.registration_open IS DISTINCT FROM true OR s.closing_date IS NOT NULL
     OR s.reference_date IS DISTINCT FROM DATE '2027-01-01' OR s.currency IS DISTINCT FROM 'USD'
     OR s.allow_multi_category IS DISTINCT FROM true OR s.contact_details IS DISTINCT FROM ''
     OR s.bank_details <> '' OR s.omt_details <> '' OR s.whish_details <> '' THEN
    RAISE EXCEPTION 'FAIL: settings defaults: %', s;
  END IF;
  RAISE NOTICE 'ok: settings row id 1: open, no closing date, reference 2027-01-01, USD, multi-category on, empty texts';
END $$;

-- 4. and 5. Data checks: nothing is kept.
BEGIN;

-- 4. Constraints: each probe must fail with the named error.
DO $$
DECLARE
  acc uuid;
  acc2 uuid;
  cat uuid := (SELECT id FROM public.reg_categories WHERE code = 'fire-fighter-8-9');
  pay uuid := gen_random_uuid();
  n int;
BEGIN
  INSERT INTO public.reg_accounts (username, password_hash, org_name, org_type, contact_name, phone, email, consent_at)
  VALUES ('check-school', 'scrypt$32768$8$3$c2FsdA$aGFzaA', 'Check School', 'school', 'Check Person', '+9613123456',
          'check@example.org', now())
  RETURNING id INTO acc;
  RAISE NOTICE 'ok: a valid account is accepted';

  BEGIN
    INSERT INTO public.reg_accounts (username, password_hash, org_name, org_type, contact_name, phone, email, consent_at)
    VALUES ('Check-School', 'scrypt$x', 'Other', 'club', 'Other Person', '03123456', 'other@example.org', now());
    RAISE EXCEPTION 'FAIL: a mixed-case username was accepted';
  EXCEPTION WHEN check_violation THEN RAISE NOTICE 'ok: mixed-case username refused (check_violation)';
  END;
  BEGIN
    INSERT INTO public.reg_accounts (username, password_hash, org_name, org_type, contact_name, phone, email, consent_at)
    VALUES ('ab', 'scrypt$x', 'Other', 'club', 'Other Person', '03123456', 'other@example.org', now());
    RAISE EXCEPTION 'FAIL: the username ab was accepted';
  EXCEPTION WHEN check_violation THEN RAISE NOTICE 'ok: username ab refused (check_violation)';
  END;
  BEGIN
    INSERT INTO public.reg_accounts (username, password_hash, org_name, org_type, contact_name, phone, email, consent_at)
    VALUES ('other-school', 'bcrypt$2b$10$x', 'Other', 'club', 'Other Person', '03123456', 'other@example.org', now());
    RAISE EXCEPTION 'FAIL: a hash not starting with scrypt$ was accepted';
  EXCEPTION WHEN check_violation THEN RAISE NOTICE 'ok: hash not starting with scrypt$ refused (check_violation)';
  END;
  BEGIN
    INSERT INTO public.reg_accounts (username, password_hash, org_name, org_type, contact_name, phone, email, consent_at)
    VALUES ('other-school', 'scrypt$x', 'Other', 'club', 'Other Person', '03123456', 'Other@Example.org', now());
    RAISE EXCEPTION 'FAIL: an e-mail with capitals was accepted';
  EXCEPTION WHEN check_violation THEN RAISE NOTICE 'ok: e-mail with capitals refused (check_violation)';
  END;
  BEGIN
    INSERT INTO public.reg_accounts (username, password_hash, org_name, org_type, contact_name, phone, email, consent_at)
    VALUES ('other-school', 'scrypt$x', 'Other', 'club', 'Other Person', '03123456', 'a@b.co?bcc=x@evil.example', now());
    RAISE EXCEPTION 'FAIL: the e-mail a@b.co?bcc=x@evil.example was accepted';
  EXCEPTION WHEN check_violation THEN RAISE NOTICE 'ok: e-mail a@b.co?bcc=x@evil.example refused (check_violation)';
  END;
  BEGIN
    INSERT INTO public.reg_accounts (username, password_hash, org_name, org_type, contact_name, phone, email, consent_at)
    VALUES ('other-school', 'scrypt$x', 'Other', 'club', 'Other Person', '12-34', 'other@example.org', now());
    RAISE EXCEPTION 'FAIL: the phone 12-34 was accepted';
  EXCEPTION WHEN check_violation THEN RAISE NOTICE 'ok: phone 12-34 refused (check_violation)';
  END;

  INSERT INTO public.reg_students (account_id, category_id, first_name, last_name, date_of_birth)
  VALUES (acc, cat, 'Ali', 'Haddad', '2018-03-05');
  RAISE NOTICE 'ok: a valid student is accepted';
  BEGIN
    INSERT INTO public.reg_students (account_id, category_id, first_name, last_name, date_of_birth)
    VALUES (acc, cat, 'ALI', 'haddad', '2018-03-05');
    RAISE EXCEPTION 'FAIL: the same student in the same category (other case) was accepted';
  EXCEPTION WHEN unique_violation THEN RAISE NOTICE 'ok: same student, same category, other case refused (unique_violation)';
  END;
  BEGIN
    DELETE FROM public.reg_accounts WHERE id = acc;
    RAISE EXCEPTION 'FAIL: an account with students was deleted';
  EXCEPTION WHEN foreign_key_violation THEN RAISE NOTICE 'ok: deleting an account that has students (and nothing else) refused (RESTRICT)';
  END;


  BEGIN
    UPDATE public.reg_categories SET min_age = 9, max_age = 8 WHERE code = 'fire-fighter-8-9';
    RAISE EXCEPTION 'FAIL: min_age > max_age was accepted';
  EXCEPTION WHEN check_violation THEN RAISE NOTICE 'ok: min_age > max_age refused (check_violation)';
  END;

  INSERT INTO public.reg_payments (id, account_id, method, amount_cents, paid_on, reference, receipt_path, receipt_type)
  VALUES (pay, acc, 'omt', 12050, '2026-12-01', 'OMT-1', acc || '/' || pay || '/' || gen_random_uuid() || '.pdf',
          'application/pdf');
  RAISE NOTICE 'ok: a payment with a server-made receipt path is accepted';
  BEGIN
    UPDATE public.reg_payments SET status = 'verified' WHERE id = pay;
    RAISE EXCEPTION 'FAIL: verified without reviewed_at was accepted';
  EXCEPTION WHEN check_violation THEN RAISE NOTICE 'ok: verified with reviewed_at NULL refused (check_violation)';
  END;
  BEGIN
    UPDATE public.reg_payments SET status = 'rejected', reviewed_at = now(), review_note = NULL WHERE id = pay;
    RAISE EXCEPTION 'FAIL: rejected without a note was accepted';
  EXCEPTION WHEN check_violation THEN RAISE NOTICE 'ok: rejected without a note refused (check_violation)';
  END;
  BEGIN
    UPDATE public.reg_payments SET status = 'rejected', reviewed_at = now(), review_note = '   ' WHERE id = pay;
    RAISE EXCEPTION 'FAIL: rejected with a blank note was accepted';
  EXCEPTION WHEN check_violation THEN RAISE NOTICE 'ok: rejected with a blank note refused (check_violation)';
  END;
  BEGIN
    INSERT INTO public.reg_payments (account_id, method, amount_cents, paid_on, receipt_path, receipt_type)
    VALUES (acc, 'omt', 100, '2026-12-01', '../../etc/passwd', 'application/pdf');
    RAISE EXCEPTION 'FAIL: a free-form receipt_path was accepted';
  EXCEPTION WHEN check_violation THEN RAISE NOTICE 'ok: free-form receipt_path refused (check_violation)';
  END;

  INSERT INTO public.reg_sessions (token_hash, kind, account_id, expires_at)
  VALUES (repeat('a', 64), 'school', acc, now() + interval '7 days'),
         (repeat('b', 64), 'admin', NULL, now() + interval '12 hours');
  RAISE NOTICE 'ok: a school session with an account and an admin session without one are accepted';
  BEGIN
    INSERT INTO public.reg_sessions (token_hash, kind, account_id, expires_at) VALUES (repeat('c', 64), 'admin', acc, now());
    RAISE EXCEPTION 'FAIL: an admin session with an account was accepted';
  EXCEPTION WHEN check_violation THEN RAISE NOTICE 'ok: admin session with an account_id refused (check_violation)';
  END;
  BEGIN
    INSERT INTO public.reg_sessions (token_hash, kind, account_id, expires_at) VALUES (repeat('d', 64), 'school', NULL, now());
    RAISE EXCEPTION 'FAIL: a school session without an account was accepted';
  EXCEPTION WHEN check_violation THEN RAISE NOTICE 'ok: school session without an account_id refused (check_violation)';
  END;

  BEGIN
    INSERT INTO public.reg_login_attempts (scope, key_hash) VALUES ('admin', repeat('e', 64));
    RAISE EXCEPTION 'FAIL: an attempt with the scope admin was accepted';
  EXCEPTION WHEN check_violation THEN RAISE NOTICE 'ok: attempt scope admin refused (check_violation)';
  END;

  BEGIN
    UPDATE public.reg_settings SET currency = 'LBP' WHERE id = 1;
    RAISE EXCEPTION 'FAIL: the currency LBP was accepted';
  EXCEPTION WHEN check_violation THEN RAISE NOTICE 'ok: settings currency LBP refused (check_violation)';
  END;
  UPDATE public.reg_settings SET contact_details = repeat('x', 300) WHERE id = 1;
  BEGIN
    UPDATE public.reg_settings SET contact_details = repeat('x', 301) WHERE id = 1;
    RAISE EXCEPTION 'FAIL: contact_details of 301 characters was accepted';
  EXCEPTION WHEN check_violation THEN RAISE NOTICE 'ok: contact_details of 300 characters accepted, 301 refused (check_violation)';
  END;

  INSERT INTO public.reg_accounts (username, password_hash, org_name, org_type, contact_name, phone, email, consent_at)
  VALUES ('check-club', 'scrypt$32768$8$3$c2FsdA$aGFzaA', 'Check Club', 'club', 'Club Person', '03123456',
          'club@example.org', now())
  RETURNING id INTO acc2;
  INSERT INTO public.reg_sessions (token_hash, kind, account_id, expires_at)
  VALUES (repeat('f', 64), 'school', acc2, now() + interval '7 days');
  DELETE FROM public.reg_accounts WHERE id = acc2;
  SELECT count(*) INTO n FROM public.reg_sessions WHERE token_hash = repeat('f', 64);
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL: the sessions of a deleted account survived'; END IF;
  RAISE NOTICE 'ok: deleting an account deletes its sessions (CASCADE)';
END $$;

-- 5. Storage guard: even with a broad permissive policy for anon, receipts stay hidden and cannot be written.
INSERT INTO storage.buckets (id, name, public) VALUES ('other-bucket', 'other-bucket', false);
INSERT INTO storage.objects (bucket_id, name) VALUES ('other-bucket', 'a/b.txt'), ('registration-receipts', 'x/y/z.pdf');
CREATE POLICY reg_test_open ON storage.objects FOR ALL TO anon USING (true) WITH CHECK (true);
SET LOCAL ROLE anon;
DO $$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM storage.objects WHERE bucket_id = 'registration-receipts';
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL: anon sees % objects of registration-receipts', n; END IF;
  SELECT count(*) INTO n FROM storage.objects WHERE bucket_id = 'other-bucket';
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL: anon sees % objects of other-bucket (expected 1)', n; END IF;
  RAISE NOTICE 'ok: anon sees 0 objects of registration-receipts and 1 of other-bucket';
  BEGIN
    INSERT INTO storage.objects (bucket_id, name) VALUES ('registration-receipts', 'a/b/evil.pdf');
    RAISE EXCEPTION 'FAIL: anon inserted into registration-receipts';
  EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'ok: anon insert into registration-receipts refused (%)', SQLERRM;
  END;
  BEGIN
    UPDATE storage.objects SET bucket_id = 'registration-receipts' WHERE bucket_id = 'other-bucket';
    RAISE EXCEPTION 'FAIL: anon moved an object into registration-receipts';
  EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'ok: anon cannot move an object into registration-receipts';
  END;
  UPDATE storage.objects SET name = 'renamed' WHERE bucket_id = 'registration-receipts';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL: anon renamed % receipt objects', n; END IF;
  DELETE FROM storage.objects WHERE bucket_id = 'registration-receipts';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL: anon deleted % receipt objects', n; END IF;
  INSERT INTO storage.objects (bucket_id, name) VALUES ('other-bucket', 'c/d.txt');
  RAISE NOTICE 'ok: anon updates and deletes no receipt object; the open policy still works for other-bucket';
END $$;
RESET ROLE;
DO $$
BEGIN
  IF (SELECT count(*) FROM storage.objects WHERE bucket_id = 'registration-receipts') <> 1 THEN
    RAISE EXCEPTION 'FAIL: the receipt object changed under anon';
  END IF;
END $$;

ROLLBACK;

-- 6. Idempotence (the third run came after the price edit and the bucket flip): checked above in 1 to 3
--    (drone = 5000 kept, bucket private again, 10 categories, the guard policy exists once).
SELECT 'all checks passed';
