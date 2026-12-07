-- Demo clubs (PR 2): a demo club is deleted, with every row that depends on
-- it or on its sample people, by one server-side call:
--
--   SELECT duna_delete_demo_organization('<organization id>');
--
-- The walk reads the foreign keys from the catalogue at run time, so a table
-- added later is covered without touching this function. It deletes the
-- restricting dependents of the club (and of its demo people) first, lets
-- ON DELETE CASCADE remove the rest, and refuses to touch any person who is
-- not one of this club's demo people or any other organization: a row like
-- that blocks the delete and the whole call fails instead.
--
-- Append-only guards (ledgers, inventory movements, consents, delivery
-- events) allow a DELETE only inside this call, for rows of the club being
-- deleted, through the transaction-local setting `duna.demo_teardown`.

CREATE OR REPLACE FUNCTION duna_demo_teardown_allows(row_organization_id text)
RETURNS boolean
LANGUAGE sql
STABLE
AS $$
  SELECT coalesce(current_setting('duna.demo_teardown', true), '') <> ''
    AND (
      row_organization_id IS NULL
      OR row_organization_id = current_setting('duna.demo_teardown', true)
    );
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION duna_demo_teardown_clear(
  target_table regclass,
  condition text,
  depth integer
)
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
  edge record;
  child_condition text;
  found_rows boolean;
  club text := current_setting('duna.demo_teardown', true);
BEGIN
  IF depth > 16 THEN
    RAISE EXCEPTION 'demo teardown: dependency chain too deep at %', target_table;
  END IF;
  FOR edge IN
    SELECT
      con.conrelid::regclass AS child,
      con.confdeltype AS rule,
      (
        SELECT string_agg(quote_ident(attribute.attname), ', ' ORDER BY key.position)
        FROM unnest(con.conkey) WITH ORDINALITY AS key(attnum, position)
        JOIN pg_attribute attribute
          ON attribute.attrelid = con.conrelid AND attribute.attnum = key.attnum
      ) AS child_columns,
      (
        SELECT string_agg(quote_ident(attribute.attname), ', ' ORDER BY key.position)
        FROM unnest(con.confkey) WITH ORDINALITY AS key(attnum, position)
        JOIN pg_attribute attribute
          ON attribute.attrelid = con.confrelid AND attribute.attnum = key.attnum
      ) AS parent_columns
    FROM pg_constraint con
    WHERE con.contype = 'f'
      AND con.confrelid = target_table
      AND con.confdeltype IN ('a', 'r', 'c')
  LOOP
    child_condition := format(
      '(%s) IN (SELECT %s FROM %s WHERE %s)',
      edge.child_columns,
      edge.parent_columns,
      target_table,
      condition
    );
    -- Never reach a real person or another organization.
    IF edge.child = 'people'::regclass THEN
      child_condition := child_condition
        || format(' AND demo_organization_id = %L::uuid', club);
    ELSIF edge.child = 'organizations'::regclass THEN
      child_condition := child_condition || format(' AND id = %L::uuid', club);
    END IF;
    EXECUTE format('SELECT EXISTS (SELECT 1 FROM %s WHERE %s)', edge.child, child_condition)
      INTO found_rows;
    IF found_rows THEN
      IF edge.rule = 'c' THEN
        -- Postgres deletes these with their parent; clear what would block it.
        PERFORM duna_demo_teardown_clear(edge.child, child_condition, depth + 1);
      ELSE
        PERFORM duna_demo_teardown_delete(edge.child, child_condition, depth + 1);
      END IF;
    END IF;
  END LOOP;
END;
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION duna_demo_teardown_delete(
  target_table regclass,
  condition text,
  depth integer
)
RETURNS void
LANGUAGE plpgsql
AS $$
BEGIN
  PERFORM duna_demo_teardown_clear(target_table, condition, depth);
  EXECUTE format('DELETE FROM %s WHERE %s', target_table, condition);
END;
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION duna_delete_demo_organization(target uuid)
RETURNS boolean
LANGUAGE plpgsql
AS $$
DECLARE
  loose record;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM organizations WHERE id = target) THEN
    RETURN false;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM organizations WHERE id = target AND demo_kind IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'organization % is not a demo club', target;
  END IF;
  PERFORM set_config('duna.demo_teardown', target::text, true);
  -- Tables that name their club without a foreign key.
  FOR loose IN
    SELECT columns.table_name
    FROM information_schema.columns columns
    WHERE columns.table_schema = 'public'
      AND columns.column_name = 'organization_id'
      AND columns.data_type = 'uuid'
      AND NOT EXISTS (
        SELECT 1
        FROM pg_constraint con
        JOIN pg_attribute attribute
          ON attribute.attrelid = con.conrelid AND attribute.attnum = ANY (con.conkey)
        WHERE con.contype = 'f'
          AND con.conrelid = format('public.%I', columns.table_name)::regclass
          AND attribute.attname = 'organization_id'
      )
  LOOP
    PERFORM duna_demo_teardown_delete(
      format('public.%I', loose.table_name)::regclass,
      format('organization_id = %L::uuid', target),
      0
    );
  END LOOP;
  PERFORM duna_demo_teardown_delete(
    'organizations'::regclass,
    format('id = %L::uuid', target),
    0
  );
  PERFORM set_config('duna.demo_teardown', '', true);
  RETURN true;
END;
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION duna_guard_ledger_entry()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  journal_row "ledger_journals"%ROWTYPE;
  account_row "ledger_accounts"%ROWTYPE;
BEGIN
  IF TG_OP = 'DELETE' AND duna_demo_teardown_allows(OLD."organization_id"::text) THEN
    RETURN OLD;
  END IF;
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'ledger entries are append-only; post a reversal journal';
  END IF;

  SELECT * INTO journal_row
  FROM "ledger_journals"
  WHERE "id" = NEW."journal_id"
  FOR UPDATE;

  IF journal_row."status" <> 'draft' THEN
    RAISE EXCEPTION 'cannot add entries to a posted journal';
  END IF;
  IF journal_row."organization_id" <> NEW."organization_id" THEN
    RAISE EXCEPTION 'ledger journal tenant does not match entry tenant';
  END IF;

  SELECT * INTO account_row
  FROM "ledger_accounts"
  WHERE "id" = NEW."account_id";

  IF account_row."organization_id" <> NEW."organization_id" THEN
    RAISE EXCEPTION 'ledger account tenant does not match entry tenant';
  END IF;
  IF account_row."unit_kind" <> NEW."unit_kind"
    OR account_row."unit" <> NEW."unit"
    OR account_row."currency" IS DISTINCT FROM NEW."currency" THEN
    RAISE EXCEPTION 'ledger entry unit does not match its account';
  END IF;

  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION duna_guard_ledger_journal()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  posting_count integer;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF duna_demo_teardown_allows(OLD."organization_id"::text) THEN
      RETURN OLD;
    END IF;
    RAISE EXCEPTION 'ledger journals are append-only';
  END IF;

  IF OLD."status" = 'posted' THEN
    RAISE EXCEPTION 'posted ledger journals are immutable; create a reversal';
  END IF;

  IF NEW."status" <> 'posted'
    OR OLD."status" <> 'draft'
    OR NEW."posted_at" IS NULL THEN
    RAISE EXCEPTION 'the only journal transition is draft to posted';
  END IF;

  IF (to_jsonb(NEW) - 'status' - 'posted_at')
    IS DISTINCT FROM
    (to_jsonb(OLD) - 'status' - 'posted_at') THEN
    RAISE EXCEPTION 'journal details cannot change while posting';
  END IF;

  SELECT count(*) INTO posting_count
  FROM "ledger_entries"
  WHERE "journal_id" = NEW."id";

  IF posting_count < 2 THEN
    RAISE EXCEPTION 'a posted journal requires at least two entries';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM "ledger_entries"
    WHERE "journal_id" = NEW."id"
    GROUP BY "unit_kind", "unit", "currency"
    HAVING sum(CASE WHEN "side" = 'debit' THEN "amount" ELSE 0 END)
      <> sum(CASE WHEN "side" = 'credit' THEN "amount" ELSE 0 END)
  ) THEN
    RAISE EXCEPTION 'ledger journal is not balanced by unit and currency';
  END IF;

  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION duna_prevent_append_only_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE'
    AND duna_demo_teardown_allows(to_jsonb(OLD) ->> 'organization_id') THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
END;
$$;
