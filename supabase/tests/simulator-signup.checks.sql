-- MakeX Lebanon · Simulator sign-up: checks for supabase/simulator-signup.sql on a local Postgres.
-- Order (see the README, "For developers"): supabase-stub.sql, then registration-2027.sql, then simulator-signup.sql
-- twice, then this file. Run it with psql -v ON_ERROR_STOP=1: every check raises 'FAIL: ...' when it does not hold, and
-- the last line prints 'all simulator checks passed'. The data checks (2) run inside BEGIN ... ROLLBACK and leave
-- nothing behind.

-- 1. Objects: the code column with its default, form check and unique index; the three account columns; the use table
--    with exactly four columns (no time of day), its keys, indexes and rights; RLS on, no policy, no trigger, no function,
--    not in a publication.
DO $$
DECLARE
  n int;
  c record;
BEGIN
  SELECT * INTO c FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'reg_students' AND column_name = 'sim_code';
  IF NOT FOUND THEN RAISE EXCEPTION 'FAIL: reg_students.sim_code is missing'; END IF;
  IF c.data_type <> 'text' OR c.is_nullable <> 'NO' OR c.column_default IS NULL
     OR c.column_default NOT LIKE '%gen_random_uuid()%' THEN
    RAISE EXCEPTION 'FAIL: reg_students.sim_code: % nullable=% default=%', c.data_type, c.is_nullable, c.column_default;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'reg_students_sim_code_form'
                    AND conrelid = 'public.reg_students'::regclass AND contype = 'c') THEN
    RAISE EXCEPTION 'FAIL: the check constraint reg_students_sim_code_form is missing';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'reg_students'
                    AND indexname = 'reg_students_sim_code' AND indexdef LIKE 'CREATE UNIQUE INDEX%(sim_code)') THEN
    RAISE EXCEPTION 'FAIL: the unique index reg_students_sim_code is missing';
  END IF;
  RAISE NOTICE 'ok: reg_students.sim_code is text NOT NULL with a random default, a form check and a unique index';

  SELECT count(*) INTO n FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'reg_accounts'
     AND ((column_name = 'sim_fee_stop_on' AND data_type = 'date' AND is_nullable = 'YES')
       OR (column_name = 'sim_fee_waived' AND data_type = 'boolean' AND is_nullable = 'NO' AND column_default = 'false')
       OR (column_name = 'sim_consent_at' AND data_type = 'timestamp with time zone' AND is_nullable = 'YES'));
  IF n <> 3 THEN RAISE EXCEPTION 'FAIL: only % of the 3 account columns are as expected', n; END IF;
  RAISE NOTICE 'ok: reg_accounts has sim_fee_stop_on (date), sim_fee_waived (boolean, false) and sim_consent_at (timestamptz)';

  IF to_regclass('public.reg_sim_use') IS NULL THEN RAISE EXCEPTION 'FAIL: table public.reg_sim_use is missing'; END IF;
  IF (SELECT string_agg(column_name::text, ',' ORDER BY ordinal_position) FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'reg_sim_use') <> 'student_id,account_id,game,used_on' THEN
    RAISE EXCEPTION 'FAIL: reg_sim_use columns are not exactly student_id, account_id, game, used_on';
  END IF;
  -- simulator-class-code.sql turns this key into the unique index reg_sim_use_student_day (a class row has no student).
  IF (SELECT pg_get_constraintdef(oid) FROM pg_constraint
       WHERE conrelid = 'public.reg_sim_use'::regclass AND contype = 'p') IS DISTINCT FROM 'PRIMARY KEY (student_id, game, used_on)'
     AND NOT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'reg_sim_use'
                        AND indexname = 'reg_sim_use_student_day' AND indexdef LIKE 'CREATE UNIQUE INDEX%(student_id, game, used_on)') THEN
    RAISE EXCEPTION 'FAIL: the primary key of reg_sim_use is not (student_id, game, used_on)';
  END IF;
  SELECT count(*) INTO n FROM pg_constraint
   WHERE conrelid = 'public.reg_sim_use'::regclass AND contype = 'f' AND confdeltype = 'c';
  IF n <> 2 THEN RAISE EXCEPTION 'FAIL: % foreign keys of reg_sim_use delete in cascade (expected 2)', n; END IF;
  SELECT count(*) INTO n FROM pg_indexes
   WHERE schemaname = 'public' AND tablename = 'reg_sim_use' AND indexname IN ('reg_sim_use_account', 'reg_sim_use_day');
  IF n <> 2 THEN RAISE EXCEPTION 'FAIL: % of the 2 indexes of reg_sim_use exist', n; END IF;
  RAISE NOTICE 'ok: reg_sim_use has exactly student_id, account_id, game, used_on; key (student_id, game, used_on); 2 cascades; 2 indexes';

  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.reg_sim_use'::regclass) THEN
    RAISE EXCEPTION 'FAIL: row level security is off on reg_sim_use';
  END IF;
  SELECT count(*) INTO n FROM pg_policies WHERE schemaname = 'public' AND tablename = 'reg_sim_use';
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL: % policies on reg_sim_use (expected 0)', n; END IF;
  IF has_table_privilege('anon', 'public.reg_sim_use', 'SELECT') OR has_table_privilege('anon', 'public.reg_sim_use', 'INSERT')
     OR has_table_privilege('authenticated', 'public.reg_sim_use', 'SELECT')
     OR has_table_privilege('authenticated', 'public.reg_sim_use', 'INSERT')
     OR has_table_privilege('authenticated', 'public.reg_sim_use', 'DELETE') THEN
    RAISE EXCEPTION 'FAIL: anon or authenticated has a right on reg_sim_use';
  END IF;
  IF NOT (has_table_privilege('service_role', 'public.reg_sim_use', 'SELECT')
      AND has_table_privilege('service_role', 'public.reg_sim_use', 'INSERT')
      AND has_table_privilege('service_role', 'public.reg_sim_use', 'UPDATE')
      AND has_table_privilege('service_role', 'public.reg_sim_use', 'DELETE')) THEN
    RAISE EXCEPTION 'FAIL: service_role lacks a right on reg_sim_use';
  END IF;
  SELECT count(*) INTO n FROM pg_trigger WHERE NOT tgisinternal
     AND tgrelid IN ('public.reg_sim_use'::regclass, 'public.reg_students'::regclass, 'public.reg_accounts'::regclass)
     AND tgname NOT IN ('reg_students_sim_code_not_shared', 'reg_accounts_sim_class_code_not_shared'); -- class code guard
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL: % triggers on reg_sim_use, reg_students or reg_accounts', n; END IF;
  SELECT count(*) INTO n FROM pg_proc f JOIN pg_namespace s ON s.oid = f.pronamespace
   WHERE s.nspname = 'public' AND (f.proname LIKE 'reg\_%' OR f.proname LIKE '%sim%')
     AND f.proname <> 'reg_sim_code_not_shared'; -- the class code guard, checked by simulator-class-code.checks.sql
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL: % functions named reg_%% or %%sim%% in public', n; END IF;
  SELECT count(*) INTO n FROM pg_publication_tables WHERE schemaname = 'public' AND tablename LIKE 'reg\_%';
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL: % reg_ tables are in a publication (realtime)', n; END IF;
  RAISE NOTICE 'ok: reg_sim_use: RLS on, 0 policies, no rights for anon or authenticated, all four for service_role';
  RAISE NOTICE 'ok: no trigger, no function, no table in a publication';

  SELECT count(*) INTO n FROM public.reg_accounts WHERE status IN ('approved', 'suspended') AND sim_fee_stop_on IS NULL;
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL: % approved or suspended accounts have no simulator fee date', n; END IF;
  SELECT count(*) INTO n FROM public.reg_accounts WHERE sim_fee_stop_on < DATE '2026-12-19';
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL: % accounts have a simulator fee date before 19 December 2026', n; END IF;
  SELECT count(*) INTO n FROM public.reg_students;
  IF n <> (SELECT count(DISTINCT sim_code) FROM public.reg_students) THEN RAISE EXCEPTION 'FAIL: two students share a code'; END IF;
  RAISE NOTICE 'ok: every approved or suspended account has a date (19 December 2026 or later); % students, % different codes', n, n;
END $$;

-- 2. Data checks: nothing is kept.
BEGIN;
DO $$
DECLARE
  acc uuid;
  cat uuid := (SELECT id FROM public.reg_categories ORDER BY sort_order LIMIT 1);
  s1 uuid;
  s2 uuid;
  code1 text;
  code2 text;
  n int;
  plan text;
BEGIN
  INSERT INTO public.reg_accounts (username, password_hash, org_name, org_type, contact_name, phone, email, consent_at)
  VALUES ('sim-check-club', 'scrypt$32768$8$3$c2FsdA$aGFzaA', 'Sim Check Club', 'club', 'Check Person', '+9613123456',
          'simcheck@example.org', now())
  RETURNING id INTO acc;
  IF (SELECT sim_fee_stop_on IS NULL AND sim_fee_waived = false AND sim_consent_at IS NULL FROM public.reg_accounts WHERE id = acc) IS NOT TRUE THEN
    RAISE EXCEPTION 'FAIL: a new account does not start with no date, no waiver and no agreement';
  END IF;
  RAISE NOTICE 'ok: a new account starts with sim_fee_stop_on empty, sim_fee_waived false, sim_consent_at empty';

  -- A student inserted without naming the column gets a code of the right form.
  INSERT INTO public.reg_students (account_id, category_id, first_name, last_name, date_of_birth)
  VALUES (acc, cat, 'Check', 'One', '2015-01-01') RETURNING id, sim_code INTO s1, code1;
  INSERT INTO public.reg_students (account_id, category_id, first_name, last_name, date_of_birth)
  VALUES (acc, cat, 'Check', 'Two', '2015-01-01') RETURNING id, sim_code INTO s2, code2;
  IF code1 !~ '^[2-9A-HJKMNP-Z]{8}$' OR code2 !~ '^[2-9A-HJKMNP-Z]{8}$' THEN
    RAISE EXCEPTION 'FAIL: a new student got a code of the wrong form';
  END IF;
  IF code1 = code2 THEN RAISE EXCEPTION 'FAIL: two new students got the same code'; END IF;
  RAISE NOTICE 'ok: new students get two different codes of 8 characters from the 31 allowed';

  -- A copied code: refused by the unique index, whose name is in the message (the portal retries on it).
  BEGIN
    UPDATE public.reg_students SET sim_code = code1 WHERE id = s2;
    RAISE EXCEPTION 'FAIL: two students were allowed the same code';
  EXCEPTION WHEN unique_violation THEN
    IF SQLERRM NOT LIKE '%reg_students_sim_code%' OR SQLERRM LIKE '%' || code1 || '%' THEN
      RAISE EXCEPTION 'FAIL: the message of a copied code does not name the index, or holds the code: %', SQLERRM;
    END IF;
    RAISE NOTICE 'ok: a copied code is refused (unique_violation); the message names reg_students_sim_code, not the code';
  END;
  BEGIN
    UPDATE public.reg_students SET sim_code = 'abc' WHERE id = s2;
    RAISE EXCEPTION 'FAIL: the code abc was accepted';
  EXCEPTION WHEN check_violation THEN RAISE NOTICE 'ok: the code abc is refused (check_violation)';
  END;
  BEGIN
    UPDATE public.reg_students SET sim_code = 'IL0O1234' WHERE id = s2;
    RAISE EXCEPTION 'FAIL: a code with I, L, 0, O or 1 was accepted';
  EXCEPTION WHEN check_violation THEN RAISE NOTICE 'ok: a code with I, L, 0, O or 1 is refused (check_violation)';
  END;

  -- The use record: one row per student, game and day; checks on game and day; removed with the student.
  INSERT INTO public.reg_sim_use (student_id, account_id, game, used_on) VALUES (s1, acc, 'fire-chief', DATE '2026-12-12')
    ON CONFLICT DO NOTHING;
  INSERT INTO public.reg_sim_use (student_id, account_id, game, used_on) VALUES (s1, acc, 'fire-chief', DATE '2026-12-12')
    ON CONFLICT DO NOTHING;
  INSERT INTO public.reg_sim_use (student_id, account_id, game, used_on) VALUES (s1, acc, 'drone', DATE '2026-12-12');
  INSERT INTO public.reg_sim_use (student_id, account_id, game, used_on) VALUES (s2, acc, 'drone', DATE '2026-12-13');
  SELECT count(*) INTO n FROM public.reg_sim_use WHERE account_id = acc;
  IF n <> 3 THEN RAISE EXCEPTION 'FAIL: % use rows (expected 3: the same row twice is kept once)', n; END IF;
  RAISE NOTICE 'ok: the same use row twice with ON CONFLICT DO NOTHING is kept once';
  BEGIN
    INSERT INTO public.reg_sim_use (student_id, account_id, game, used_on) VALUES (s1, acc, 'Fire Chief', DATE '2026-12-12');
    RAISE EXCEPTION 'FAIL: the game "Fire Chief" was accepted';
  EXCEPTION WHEN check_violation THEN RAISE NOTICE 'ok: a game that is not a name is refused (check_violation)';
  END;
  BEGIN
    INSERT INTO public.reg_sim_use (student_id, account_id, game, used_on) VALUES (s1, acc, 'drone', DATE '2026-11-30');
    RAISE EXCEPTION 'FAIL: a use day before 1 December 2026 was accepted';
  EXCEPTION WHEN check_violation THEN RAISE NOTICE 'ok: a use day before 1 December 2026 is refused (check_violation)';
  END;
  DELETE FROM public.reg_students WHERE id = s1;
  SELECT count(*) INTO n FROM public.reg_sim_use WHERE student_id = s1;
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL: the use rows of a removed student survived'; END IF;
  RAISE NOTICE 'ok: removing a student removes its use rows (CASCADE)';

  -- The code lookup of the check route uses the index.
  SET LOCAL enable_seqscan = off;
  EXECUTE 'EXPLAIN (COSTS OFF) SELECT id FROM public.reg_students WHERE sim_code = ''7K2M9QXD''' INTO plan;
  IF plan NOT LIKE '%reg_students_sim_code%' THEN RAISE EXCEPTION 'FAIL: the code lookup does not use the index: %', plan; END IF;
  RAISE NOTICE 'ok: the code lookup uses the index reg_students_sim_code';
END $$;
ROLLBACK;

SELECT 'all simulator checks passed';
