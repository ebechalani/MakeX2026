-- MakeX Lebanon · Class codes: checks for supabase/simulator-class-code.sql on a local Postgres.
-- Order (see the README, "For developers"): supabase-stub.sql, registration-2027.sql, simulator-signup.sql twice,
-- simulator-signup.checks.sql (it describes the state before this file), then simulator-class-code.sql twice, then this
-- file. Run it with psql -v ON_ERROR_STOP=1: every check raises 'FAIL: ...' when it does not hold, and the last line
-- prints 'all class code checks passed'. The data checks (2) run inside BEGIN ... ROLLBACK and leave nothing behind.

-- 1. Objects: the class code column with its form check and unique index; the guard function (fixed search path, nobody
--    may call it) and its two triggers; the use table with a nullable student, two unique indexes and no primary key; RLS
--    on, no policy, the same rights as before; every approved account has a class code; no code is both kinds.
DO $$
DECLARE
  n int;
  c record;
BEGIN
  SELECT * INTO c FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'reg_accounts' AND column_name = 'sim_class_code';
  IF NOT FOUND THEN RAISE EXCEPTION 'FAIL: reg_accounts.sim_class_code is missing'; END IF;
  IF c.data_type <> 'text' OR c.is_nullable <> 'YES' OR c.column_default IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL: reg_accounts.sim_class_code: % nullable=% default=%', c.data_type, c.is_nullable, c.column_default;
  END IF;
  IF (SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'reg_accounts_sim_class_code_form'
       AND conrelid = 'public.reg_accounts'::regclass AND contype = 'c')
     IS DISTINCT FROM (SELECT replace(pg_get_constraintdef(oid), 'sim_code', 'sim_class_code') FROM pg_constraint
       WHERE conname = 'reg_students_sim_code_form' AND conrelid = 'public.reg_students'::regclass) THEN
    RAISE EXCEPTION 'FAIL: the form check of sim_class_code is missing or not the one of reg_students.sim_code';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'reg_accounts'
                    AND indexname = 'reg_accounts_sim_class_code' AND indexdef LIKE 'CREATE UNIQUE INDEX%(sim_class_code)') THEN
    RAISE EXCEPTION 'FAIL: the unique index reg_accounts_sim_class_code is missing';
  END IF;
  RAISE NOTICE 'ok: reg_accounts.sim_class_code is text, empty by default, with the form check of student codes and a unique index';

  SELECT count(*) INTO n FROM pg_proc f JOIN pg_namespace s ON s.oid = f.pronamespace
   WHERE s.nspname = 'public' AND (f.proname LIKE 'reg\_%' OR f.proname LIKE '%sim%');
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL: % functions named reg_%% or %%sim%% in public (expected only the guard)', n; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid = 'public.reg_sim_code_not_shared()'::regprocedure
                    AND prorettype = 'trigger'::regtype AND NOT prosecdef AND proconfig = ARRAY['search_path=""']) THEN
    RAISE EXCEPTION 'FAIL: the guard is not a trigger function with an empty search path and the rights of its caller';
  END IF;
  IF has_function_privilege('anon', 'public.reg_sim_code_not_shared()', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.reg_sim_code_not_shared()', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL: anon or authenticated may call the guard';
  END IF;
  SELECT count(*) INTO n FROM pg_trigger WHERE NOT tgisinternal
     AND tgrelid IN ('public.reg_sim_use'::regclass, 'public.reg_students'::regclass, 'public.reg_accounts'::regclass);
  IF n <> 2 THEN RAISE EXCEPTION 'FAIL: % triggers on reg_sim_use, reg_students or reg_accounts (expected the 2 guards)', n; END IF;
  SELECT count(*) INTO n FROM pg_trigger t
   WHERE NOT t.tgisinternal AND t.tgfoid = 'public.reg_sim_code_not_shared()'::regprocedure
     AND ((t.tgname = 'reg_students_sim_code_not_shared' AND t.tgrelid = 'public.reg_students'::regclass
           AND pg_get_triggerdef(t.oid) LIKE '%BEFORE INSERT OR UPDATE OF sim_code ON public.reg_students FOR EACH ROW%')
       OR (t.tgname = 'reg_accounts_sim_class_code_not_shared' AND t.tgrelid = 'public.reg_accounts'::regclass
           AND pg_get_triggerdef(t.oid) LIKE '%BEFORE INSERT OR UPDATE OF sim_class_code ON public.reg_accounts FOR EACH ROW%'));
  IF n <> 2 THEN RAISE EXCEPTION 'FAIL: % of the 2 guards are as expected', n; END IF;
  RAISE NOTICE 'ok: one guard function (trigger, empty search path, not callable by anon or authenticated) and its 2 triggers';

  IF (SELECT string_agg(column_name::text || ':' || is_nullable, ',' ORDER BY ordinal_position) FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'reg_sim_use') <> 'student_id:YES,account_id:NO,game:NO,used_on:NO' THEN
    RAISE EXCEPTION 'FAIL: reg_sim_use columns are not student_id (may be empty), account_id, game, used_on';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.reg_sim_use'::regclass AND contype = 'p') THEN
    RAISE EXCEPTION 'FAIL: reg_sim_use still has a primary key';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'reg_sim_use' AND indexname = 'reg_sim_use_student_day'
                    AND indexdef LIKE 'CREATE UNIQUE INDEX%(student_id, game, used_on)') THEN
    RAISE EXCEPTION 'FAIL: the unique index reg_sim_use_student_day is missing';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'reg_sim_use' AND indexname = 'reg_sim_use_once_a_day'
                    AND indexdef LIKE 'CREATE UNIQUE INDEX%(student_id, account_id, game, used_on) NULLS NOT DISTINCT') THEN
    RAISE EXCEPTION 'FAIL: the unique index reg_sim_use_once_a_day (NULLS NOT DISTINCT) is missing';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'reg_sim_use' AND indexname = 'reg_sim_use_class_day') THEN
    RAISE EXCEPTION 'FAIL: the partial index reg_sim_use_class_day is still there (ON CONFLICT of the portal cannot name it)';
  END IF;
  SELECT count(*) INTO n FROM pg_constraint
   WHERE conrelid = 'public.reg_sim_use'::regclass AND contype = 'f' AND confdeltype = 'c';
  IF n <> 2 THEN RAISE EXCEPTION 'FAIL: % foreign keys of reg_sim_use delete in cascade (expected 2)', n; END IF;
  RAISE NOTICE 'ok: reg_sim_use: student_id may be empty (class rows); one row per student or per class, game and day; 2 cascades';

  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.reg_sim_use'::regclass) THEN
    RAISE EXCEPTION 'FAIL: row level security is off on reg_sim_use';
  END IF;
  SELECT count(*) INTO n FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('reg_sim_use', 'reg_accounts', 'reg_students');
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL: % policies on reg_sim_use, reg_accounts or reg_students (expected 0)', n; END IF;
  IF has_table_privilege('anon', 'public.reg_sim_use', 'SELECT') OR has_table_privilege('anon', 'public.reg_sim_use', 'INSERT')
     OR has_table_privilege('authenticated', 'public.reg_sim_use', 'SELECT')
     OR has_table_privilege('authenticated', 'public.reg_sim_use', 'INSERT') THEN
    RAISE EXCEPTION 'FAIL: anon or authenticated has a right on reg_sim_use';
  END IF;
  SELECT count(*) INTO n FROM pg_publication_tables WHERE schemaname = 'public' AND tablename LIKE 'reg\_%';
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL: % reg_ tables are in a publication (realtime)', n; END IF;
  RAISE NOTICE 'ok: reg_sim_use: RLS on, 0 policies, no rights for anon or authenticated; no reg_ table in a publication';

  SELECT count(*) INTO n FROM public.reg_accounts WHERE status = 'approved' AND sim_class_code IS NULL;
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL: % approved accounts have no class code', n; END IF;
  SELECT count(*) INTO n FROM public.reg_accounts a JOIN public.reg_students s ON s.sim_code = a.sim_class_code;
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL: % class codes are also student codes', n; END IF;
  RAISE NOTICE 'ok: every approved account has a class code, and no class code is a student code';
END $$;

-- 2. Data checks: nothing is kept.
BEGIN;
DO $$
DECLARE
  a1 uuid;
  a2 uuid;
  cat uuid := (SELECT id FROM public.reg_categories ORDER BY sort_order LIMIT 1);
  s1 uuid;
  s2 uuid;
  student_code text;
  class_code text := 'TESTC2AS';
  n int;
  plan text;
BEGIN
  INSERT INTO public.reg_accounts (username, password_hash, org_name, org_type, contact_name, phone, email, consent_at, status)
  VALUES ('class-check-one', 'scrypt$32768$8$3$c2FsdA$aGFzaA', 'Class Check One', 'club', 'Check Person', '+9613123456',
          'classone@example.org', now(), 'approved'),
         ('class-check-two', 'scrypt$32768$8$3$c2FsdA$aGFzaA', 'Class Check Two', 'club', 'Check Person', '+9613123457',
          'classtwo@example.org', now(), 'approved');
  SELECT id INTO a1 FROM public.reg_accounts WHERE username = 'class-check-one';
  SELECT id INTO a2 FROM public.reg_accounts WHERE username = 'class-check-two';
  IF (SELECT sim_class_code FROM public.reg_accounts WHERE id = a1) IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL: a new account starts with a class code (the portal makes it at approval)';
  END IF;
  RAISE NOTICE 'ok: a new account starts with no class code';

  UPDATE public.reg_accounts SET sim_class_code = class_code WHERE id = a1;
  BEGIN
    UPDATE public.reg_accounts SET sim_class_code = 'abc' WHERE id = a2;
    RAISE EXCEPTION 'FAIL: the class code abc was accepted';
  EXCEPTION WHEN check_violation THEN RAISE NOTICE 'ok: the class code abc is refused (check_violation)';
  END;
  BEGIN
    UPDATE public.reg_accounts SET sim_class_code = 'IL0O1234' WHERE id = a2;
    RAISE EXCEPTION 'FAIL: a class code with I, L, 0, O or 1 was accepted';
  EXCEPTION WHEN check_violation THEN RAISE NOTICE 'ok: a class code with I, L, 0, O or 1 is refused (check_violation)';
  END;
  BEGIN
    UPDATE public.reg_accounts SET sim_class_code = class_code WHERE id = a2;
    RAISE EXCEPTION 'FAIL: two accounts were allowed the same class code';
  EXCEPTION WHEN unique_violation THEN
    IF SQLERRM NOT LIKE '%reg_accounts_sim_class_code%' OR SQLERRM LIKE '%' || class_code || '%' THEN
      RAISE EXCEPTION 'FAIL: the message of a copied class code does not name the index, or holds the code: %', SQLERRM;
    END IF;
    RAISE NOTICE 'ok: two accounts with the same class code: refused (unique_violation), the message names the index, not the code';
  END;

  -- A student code can never become a class code, and the other way round: refused like a clash of the own column.
  INSERT INTO public.reg_students (account_id, category_id, first_name, last_name, date_of_birth)
  VALUES (a1, cat, 'Check', 'One', '2015-01-01') RETURNING id, sim_code INTO s1, student_code;
  IF student_code = class_code THEN RAISE EXCEPTION 'FAIL: the default drew the class code (run the checks again)'; END IF;
  BEGIN
    UPDATE public.reg_accounts SET sim_class_code = student_code WHERE id = a2;
    RAISE EXCEPTION 'FAIL: a student code was accepted as a class code';
  EXCEPTION WHEN unique_violation THEN
    IF SQLERRM NOT LIKE '%reg_accounts_sim_class_code%' OR SQLERRM LIKE '%' || student_code || '%' THEN
      RAISE EXCEPTION 'FAIL: the message does not name reg_accounts_sim_class_code, or holds the code: %', SQLERRM;
    END IF;
    RAISE NOTICE 'ok: a student code as a class code: refused (unique_violation, names reg_accounts_sim_class_code, not the code)';
  END;
  BEGIN
    UPDATE public.reg_students SET sim_code = class_code WHERE id = s1;
    RAISE EXCEPTION 'FAIL: a class code was accepted as a student code (update)';
  EXCEPTION WHEN unique_violation THEN
    IF SQLERRM NOT LIKE '%reg_students_sim_code%' OR SQLERRM LIKE '%' || class_code || '%' THEN
      RAISE EXCEPTION 'FAIL: the message does not name reg_students_sim_code, or holds the code: %', SQLERRM;
    END IF;
    RAISE NOTICE 'ok: a class code as a student code (update): refused (unique_violation, names reg_students_sim_code, not the code)';
  END;
  BEGIN
    INSERT INTO public.reg_students (account_id, category_id, first_name, last_name, date_of_birth, sim_code)
    VALUES (a2, cat, 'Check', 'Two', '2015-01-01', class_code);
    RAISE EXCEPTION 'FAIL: a class code was accepted as a student code (insert)';
  EXCEPTION WHEN unique_violation THEN
    IF SQLERRM NOT LIKE '%reg_students_sim_code%' THEN RAISE EXCEPTION 'FAIL: the message does not name reg_students_sim_code: %', SQLERRM; END IF;
    RAISE NOTICE 'ok: a class code as a student code (insert): refused (unique_violation, names reg_students_sim_code)';
  END;
  -- The guard does not stop ordinary writes: a student edit without a new code, an account edit without a new class code.
  UPDATE public.reg_students SET first_name = 'Checked' WHERE id = s1;
  UPDATE public.reg_accounts SET org_name = 'Class Check One B' WHERE id = a1;
  -- A new class code for a club: the old one is free at once (it answers "unknown"); clearing it is allowed.
  UPDATE public.reg_accounts SET sim_class_code = 'TESTC3AS' WHERE id = a1;
  SELECT count(*) INTO n FROM public.reg_accounts WHERE sim_class_code = class_code;
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL: the old class code is still found'; END IF;
  UPDATE public.reg_accounts SET sim_class_code = class_code WHERE id = a2;
  UPDATE public.reg_accounts SET sim_class_code = NULL WHERE id = a2;
  RAISE NOTICE 'ok: ordinary edits pass the guard; a replaced class code is no longer found and may be used again';

  -- The server role writes through the guard (no EXECUTE right is needed to fire a trigger).
  SET LOCAL ROLE service_role;
  UPDATE public.reg_accounts SET sim_class_code = 'TESTC4AS' WHERE id = a2;
  INSERT INTO public.reg_students (account_id, category_id, first_name, last_name, date_of_birth)
  VALUES (a2, cat, 'Check', 'Three', '2015-01-01') RETURNING id INTO s2;
  RESET ROLE;
  RAISE NOTICE 'ok: service_role writes class codes and students through the guard';

  -- The use record: class rows (no student) once per account, game and day; student rows as before; both on one day.
  -- The portal's upsert (on_conflict=student_id,account_id,game,used_on): a second class row is skipped, with no error.
  INSERT INTO public.reg_sim_use (student_id, account_id, game, used_on) VALUES (NULL, a1, 'fire-chief', DATE '2026-12-12')
    ON CONFLICT (student_id, account_id, game, used_on) DO NOTHING;
  INSERT INTO public.reg_sim_use (student_id, account_id, game, used_on) VALUES (NULL, a1, 'fire-chief', DATE '2026-12-12')
    ON CONFLICT (student_id, account_id, game, used_on) DO NOTHING;
  INSERT INTO public.reg_sim_use (student_id, account_id, game, used_on) VALUES (NULL, a1, 'drone', DATE '2026-12-12');
  INSERT INTO public.reg_sim_use (student_id, account_id, game, used_on) VALUES (NULL, a2, 'fire-chief', DATE '2026-12-12');
  INSERT INTO public.reg_sim_use (student_id, account_id, game, used_on) VALUES (s1, a1, 'fire-chief', DATE '2026-12-12')
    ON CONFLICT (student_id, game, used_on) DO NOTHING;
  INSERT INTO public.reg_sim_use (student_id, account_id, game, used_on) VALUES (s1, a1, 'fire-chief', DATE '2026-12-12')
    ON CONFLICT (student_id, game, used_on) DO NOTHING;
  SELECT count(*) INTO n FROM public.reg_sim_use WHERE account_id IN (a1, a2);
  IF n <> 4 THEN RAISE EXCEPTION 'FAIL: % use rows (expected 4: 3 class rows and 1 student row)', n; END IF;
  BEGIN
    INSERT INTO public.reg_sim_use (student_id, account_id, game, used_on) VALUES (NULL, a1, 'drone', DATE '2026-12-12');
    RAISE EXCEPTION 'FAIL: the same class row was kept twice';
  EXCEPTION WHEN unique_violation THEN
    IF SQLERRM NOT LIKE '%reg_sim_use_once_a_day%' THEN RAISE EXCEPTION 'FAIL: the message does not name reg_sim_use_once_a_day: %', SQLERRM; END IF;
  END;
  BEGIN
    INSERT INTO public.reg_sim_use (student_id, account_id, game, used_on) VALUES (s1, a1, 'fire-chief', DATE '2026-12-12');
    RAISE EXCEPTION 'FAIL: the same student row was kept twice';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  RAISE NOTICE 'ok: one class row per account, game and day; one student row per student, game and day (ON CONFLICT works for both)';
  BEGIN
    INSERT INTO public.reg_sim_use (student_id, account_id, game, used_on) VALUES (NULL, a1, 'Fire Chief', DATE '2026-12-12');
    RAISE EXCEPTION 'FAIL: the game "Fire Chief" was accepted';
  EXCEPTION WHEN check_violation THEN RAISE NOTICE 'ok: a class row with a game that is not a name is refused (check_violation)';
  END;
  DELETE FROM public.reg_students WHERE id = s1;
  SELECT count(*) INTO n FROM public.reg_sim_use WHERE account_id = a1;
  IF n <> 2 THEN RAISE EXCEPTION 'FAIL: removing a student removed % class rows or kept its own', 3 - n; END IF;
  DELETE FROM public.reg_accounts WHERE id = a1;
  SELECT count(*) INTO n FROM public.reg_sim_use WHERE account_id = a1;
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL: the class rows of a removed account survived'; END IF;
  RAISE NOTICE 'ok: removing a student keeps the class rows; removing the account removes them (CASCADE)';

  -- The class code lookup of the check route uses the index.
  SET LOCAL enable_seqscan = off;
  EXECUTE 'EXPLAIN (COSTS OFF) SELECT id FROM public.reg_accounts WHERE sim_class_code = ''7K2M9QXD''' INTO plan;
  IF plan NOT LIKE '%reg_accounts_sim_class_code%' THEN RAISE EXCEPTION 'FAIL: the class code lookup does not use the index: %', plan; END IF;
  RAISE NOTICE 'ok: the class code lookup uses the index reg_accounts_sim_class_code';
END $$;
ROLLBACK;

SELECT 'all class code checks passed';
