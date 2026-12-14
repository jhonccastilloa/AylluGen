BEGIN;
LOCK TABLE animals, health_records IN SHARE ROW EXCLUSIVE MODE;

-- Approved reset: legacy date/completed/nextDueDate cannot faithfully describe
-- the new interventions. DELETE preserves sync tombstones and owner versions;
-- TRUNCATE or disabling sync_track would lose that technical history.
DELETE FROM health_records;
SET CONSTRAINTS ALL IMMEDIATE;

CREATE TYPE "HealthStatus" AS ENUM ('SCHEDULED', 'COMPLETED', 'CANCELLED');
DROP INDEX "health_records_userId_idx";
DROP INDEX "health_records_type_idx";
DROP INDEX "health_records_date_idx";
ALTER TABLE health_records
  DROP COLUMN date,
  DROP COLUMN "nextDueDate",
  DROP COLUMN completed,
  ADD COLUMN title VARCHAR(150) NOT NULL,
  ADD COLUMN status "HealthStatus" NOT NULL,
  ADD COLUMN "scheduledDate" DATE,
  ADD COLUMN "performedDate" DATE,
  ADD COLUMN "cancellationReason" VARCHAR(500),
  ALTER COLUMN notes TYPE VARCHAR(2000);

-- Status is explicit: there is deliberately no database default.
ALTER TABLE health_records
  ADD CONSTRAINT health_records_title_valid CHECK (
    length(title) > 0 AND title = btrim(title)),
  ADD CONSTRAINT health_records_notes_valid CHECK (
    notes IS NULL OR (length(notes) > 0 AND notes = btrim(notes))),
  ADD CONSTRAINT health_records_cancellation_reason_valid CHECK (
    "cancellationReason" IS NULL OR
    (length("cancellationReason") > 0 AND "cancellationReason" = btrim("cancellationReason"))),
  ADD CONSTRAINT health_records_state_valid CHECK (
    (status = 'SCHEDULED' AND "scheduledDate" IS NOT NULL
      AND "performedDate" IS NULL AND "cancellationReason" IS NULL)
    OR (status = 'COMPLETED' AND "performedDate" IS NOT NULL
      AND "cancellationReason" IS NULL)
    OR (status = 'CANCELLED' AND "scheduledDate" IS NOT NULL
      AND "performedDate" IS NULL)),
  ADD CONSTRAINT health_records_dates_valid CHECK (
    ("scheduledDate" IS NULL OR "scheduledDate" BETWEEN DATE '0001-01-01' AND DATE '9999-12-31')
    AND ("performedDate" IS NULL OR
      ("performedDate" BETWEEN DATE '0001-01-01' AND DATE '9999-12-31'
       AND "performedDate" <= (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date)));

CREATE INDEX "health_records_userId_createdAt_id_idx"
  ON health_records("userId", "createdAt" DESC, id);
CREATE INDEX "health_records_userId_animalId_createdAt_id_idx"
  ON health_records("userId", "animalId", "createdAt" DESC, id);
CREATE INDEX "health_records_userId_status_scheduledDate_id_idx"
  ON health_records("userId", status, "scheduledDate", id);
CREATE INDEX "health_records_userId_performedDate_id_idx"
  ON health_records("userId", "performedDate", id);

-- Keep sync_assert_relationships (ownership, genealogy and other modules) and
-- the existing restrictive FKs intact. Calendar checks run from both directions.
-- Validate every queued event, rather than caching a checked owner: callers may
-- force constraints IMMEDIATE and perform more writes in the same transaction.
CREATE FUNCTION health_check_animal_dates() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE animal_id TEXT;
BEGIN
  IF TG_TABLE_NAME = 'animals' THEN
    animal_id := NEW.id;
  ELSE
    animal_id := NEW."animalId";
  END IF;
  IF EXISTS (
    SELECT 1 FROM health_records h JOIN animals a ON a.id = h."animalId"
    WHERE a.id = animal_id AND (
      h."scheduledDate" < a."birthDate"
      OR h."performedDate" < a."birthDate"
      OR h."performedDate" > a."exitDate"
    )
  ) THEN
    RAISE EXCEPTION 'Health dates conflict with animal chronology'
      USING ERRCODE = '23514', CONSTRAINT = 'health_records_animal_dates_valid';
  END IF;
  RETURN NULL;
END $$;

CREATE CONSTRAINT TRIGGER health_animal_dates
  AFTER INSERT OR UPDATE ON health_records
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  EXECUTE FUNCTION health_check_animal_dates();
CREATE CONSTRAINT TRIGGER animal_health_dates
  AFTER UPDATE OF "birthDate", "exitDate" ON animals
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  EXECUTE FUNCTION health_check_animal_dates();

-- A pending task may outlive an animal's sale/death, so no constraint requires
-- every SCHEDULED row to reference an ACTIVE animal. Creation/reprogramming and
-- terminal-state transitions will be checked by the application under the same
-- owner-row lock as Animal, acquired before reading and validating.
SET CONSTRAINTS ALL DEFERRED;
COMMIT;
