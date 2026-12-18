BEGIN;

-- Check and drop under the same lock: never discard a legacy receipt.
LOCK TABLE sync_receipts IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM sync_receipts) THEN
    RAISE EXCEPTION 'sync_receipts is not empty; review existing receipts before migrating';
  END IF;
END $$;

-- Drain writes using the old trigger before changing its target columns.
LOCK TABLE species, animals, health_records, breedings, production_records,
  matings, breeding_offspring IN SHARE ROW EXCLUSIVE MODE;
LOCK TABLE sync_records IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM sync_records WHERE "createdVersion" < 1 OR "createdVersion" > version) THEN
    RAISE EXCEPTION 'Invalid sync creation version; review sync_records before migrating';
  END IF;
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
      -- Cascading deletes may already have removed the parent cycle.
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
  IF TG_OP = 'DELETE' AND NOT EXISTS (SELECT 1 FROM users WHERE id = owner_id) THEN
    RETURN NULL;
  END IF;
  UPDATE sync_clocks SET version = version + 1 WHERE "userId" = owner_id
    RETURNING version INTO next_version;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Missing owner clock' USING ERRCODE = '23503';
  END IF;

  INSERT INTO sync_records ("tableName", "recordId", "userId", version, deleted, data, "changedAt")
  VALUES (TG_TABLE_NAME, row_data->>'id', owner_id, next_version,
          TG_OP = 'DELETE', CASE WHEN TG_OP <> 'DELETE' THEN row_data END, clock_timestamp())
  ON CONFLICT ("tableName", "recordId") DO UPDATE SET
    version = EXCLUDED.version, deleted = EXCLUDED.deleted,
    data = EXCLUDED.data, "changedAt" = EXCLUDED."changedAt"
  WHERE sync_records."userId" = EXCLUDED."userId" AND NOT sync_records.deleted;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Cannot reuse a deleted or foreign identity' USING ERRCODE = '23514';
  END IF;

  IF to_regclass('pg_temp.sync_checked_owners') IS NOT NULL THEN
    DELETE FROM pg_temp.sync_checked_owners WHERE id = owner_id;
  END IF;
  RETURN NULL;
END $$;

ALTER TABLE sync_records DROP COLUMN "createdVersion";
DROP TABLE sync_receipts;
COMMIT;
