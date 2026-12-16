BEGIN;
LOCK TABLE users, species, animals, health_records, breedings, matings,
  breeding_offspring, production_records, sync_clocks, sync_records IN SHARE ROW EXCLUSIVE MODE;

-- Keep the existing counters, creation versions and tombstones. An account without
-- a clock cannot safely resume a download: never silently initialize it to 1.
DO $$ DECLARE t text; inconsistent boolean; BEGIN
  IF EXISTS (SELECT 1 FROM users u LEFT JOIN sync_clocks c ON c."userId" = u.id
             WHERE c."userId" IS NULL) THEN
    RAISE EXCEPTION 'Missing owner clock; review synchronization state before migrating';
  END IF;
  -- Old BEFORE triggers could publish a proposed row even when an insert was
  -- ignored. Never guess whether a mismatched snapshot represents a deletion.
  FOREACH t IN ARRAY ARRAY['species','animals','health_records','breedings'] LOOP
    EXECUTE format('SELECT EXISTS (
      SELECT 1 FROM %I r FULL JOIN (
        SELECT * FROM sync_records WHERE "tableName" = %L AND NOT deleted
      ) s ON s."recordId" = r.id AND s."userId" = r."userId"
      WHERE r.id IS NULL OR s."recordId" IS NULL OR s.data IS DISTINCT FROM to_jsonb(r)
    )', t, t) INTO inconsistent;
    IF inconsistent THEN
      RAISE EXCEPTION 'Inconsistent sync snapshot for %; review before migrating', t;
    END IF;
  END LOOP;
END $$;

ALTER TABLE sync_records DROP CONSTRAINT "sync_records_tableName_check",
  ADD CONSTRAINT "sync_records_tableName_check" CHECK ("tableName" IN (
    'species', 'animals', 'health_records', 'breedings', 'matings', 'breeding_offspring', 'production_records'
  ));
-- The single offspringId column was replaced by breeding_offspring.
DROP INDEX "sync_records_offspringId_idx";

-- Publish pre-existing children at one new checkpoint per affected account.
-- No business row, device time, or previously published version is rewritten.
WITH children AS (
  SELECT 'matings' AS source, m.id, b."userId", to_jsonb(m) AS data
    FROM matings m JOIN breedings b ON b.id = m."breedingId"
  UNION ALL
  SELECT 'breeding_offspring', o.id, b."userId", to_jsonb(o)
    FROM breeding_offspring o JOIN breedings b ON b.id = o."breedingId"
), advanced AS (
  UPDATE sync_clocks SET version = version + 1
   WHERE "userId" IN (SELECT "userId" FROM children)
   RETURNING "userId", version
)
INSERT INTO sync_records ("tableName", "recordId", "userId", "createdVersion", version, data)
SELECT source, id, c."userId", version, version, data
FROM children c JOIN advanced a USING ("userId");

-- BEFORE triggers must not publish anything: INSERT ... ON CONFLICT DO NOTHING
-- can discard a proposed row after this phase. Child identity and locking are
-- already enforced by breeding_lock_child.
CREATE FUNCTION sync_prepare_record() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME NOT IN ('matings', 'breeding_offspring') THEN
    IF TG_OP = 'UPDATE' AND (NEW."userId" <> OLD."userId" OR NEW.id <> OLD.id) THEN
      RAISE EXCEPTION 'Immutable sync identity and owner' USING ERRCODE = '23514';
    END IF;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW."clientCreatedAt" <> OLD."clientCreatedAt" THEN
    RAISE EXCEPTION 'Immutable device creation time' USING ERRCODE = '23514';
  END IF;
  NEW."updatedAt" := clock_timestamp();
  NEW."createdAt" := CASE WHEN TG_OP = 'INSERT' THEN NEW."updatedAt" ELSE OLD."createdAt" END;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION sync_track_record() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  row_data jsonb;
  owner_id text;
  next_version bigint;
BEGIN
  row_data := CASE WHEN TG_OP = 'DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END;
  IF TG_TABLE_NAME IN ('matings', 'breeding_offspring') THEN
    IF TG_OP = 'DELETE' THEN
      -- During a cascading deletion the breeding no longer exists. The child's
      -- previously recorded owner is independent of the parent's visibility.
      SELECT "userId" INTO owner_id FROM sync_records
       WHERE "tableName" = TG_TABLE_NAME AND "recordId" = OLD.id AND NOT deleted;
    ELSE
      SELECT "userId" INTO owner_id FROM breedings WHERE id = NEW."breedingId";
    END IF;
  ELSE
    owner_id := row_data->>'userId';
  END IF;
  IF owner_id IS NULL THEN
    RAISE EXCEPTION 'Missing sync record owner' USING ERRCODE = '23503';
  END IF;
  -- Only an actual account deletion may discard its synchronization history.
  IF TG_OP = 'DELETE' AND NOT EXISTS (SELECT 1 FROM users WHERE id = owner_id) THEN
    RETURN NULL;
  END IF;
  UPDATE sync_clocks SET version = version + 1 WHERE "userId" = owner_id
    RETURNING version INTO next_version;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Missing owner clock' USING ERRCODE = '23503';
  END IF;

  INSERT INTO sync_records ("tableName", "recordId", "userId", "createdVersion", version, deleted, data, "changedAt")
  VALUES (TG_TABLE_NAME, row_data->>'id', owner_id, next_version, next_version,
          TG_OP = 'DELETE', CASE WHEN TG_OP <> 'DELETE' THEN row_data END, clock_timestamp())
  ON CONFLICT ("tableName", "recordId") DO UPDATE SET
    version = EXCLUDED.version, deleted = EXCLUDED.deleted,
    data = EXCLUDED.data, "changedAt" = EXCLUDED."changedAt"
  WHERE sync_records."userId" = EXCLUDED."userId" AND NOT sync_records.deleted;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Cannot reuse a deleted or foreign identity' USING ERRCODE = '23514';
  END IF;

  -- SET CONSTRAINTS ... IMMEDIATE can validate an owner before its last write.
  -- Invalidate that cached check before the next sync_relationships event.
  IF to_regclass('pg_temp.sync_checked_owners') IS NOT NULL THEN
    DELETE FROM pg_temp.sync_checked_owners WHERE id = owner_id;
  END IF;
  RETURN NULL;
END $$;

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['species','animals','health_records','breedings','production_records','matings','breeding_offspring'] LOOP
    IF t NOT IN ('matings','breeding_offspring') THEN
      EXECUTE format('DROP TRIGGER sync_track ON %I', t);
    END IF;
    EXECUTE format('CREATE TRIGGER sync_prepare BEFORE INSERT OR UPDATE ON %I
      FOR EACH ROW EXECUTE FUNCTION sync_prepare_record()', t);
    EXECUTE format('CREATE TRIGGER sync_capture AFTER INSERT OR UPDATE OR DELETE ON %I
      FOR EACH ROW EXECUTE FUNCTION sync_track_record()', t);
  END LOOP;
END $$;
COMMIT;
