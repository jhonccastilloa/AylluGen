BEGIN;
LOCK TABLE animals, breedings IN SHARE ROW EXCLUSIVE MODE;

-- Approved reset. A legacy row cannot tell us the cycle outcome or litter size.
-- Keep sync_track active: every deleted identity must become a tombstone.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM breedings b LEFT JOIN sync_clocks c ON c."userId" = b."userId"
             WHERE c."userId" IS NULL) THEN
    RAISE EXCEPTION 'Cannot track breeding deletions without an owner clock';
  END IF;
END $$;
DELETE FROM breedings;
SET CONSTRAINTS ALL IMMEDIATE;

CREATE TYPE "BreedingStatus" AS ENUM ('MATED', 'PREGNANT', 'NOT_PREGNANT', 'PREGNANCY_LOSS', 'DELIVERED');
CREATE TYPE "MatingMethod" AS ENUM ('NATURAL', 'ARTIFICIAL_INSEMINATION');
DROP INDEX "breedings_userId_idx";
ALTER TABLE breedings
  DROP COLUMN "projectedCOI", DROP COLUMN "riskLevel", DROP COLUMN "offspringId",
  DROP COLUMN "breedingDate", DROP COLUMN notes,
  ALTER COLUMN "maleId" DROP NOT NULL,
  ADD COLUMN status "BreedingStatus" NOT NULL,
  ADD COLUMN "confirmationDate" DATE,
  ADD COLUMN "confirmationNotes" TEXT,
  ADD COLUMN "expectedDeliveryDate" DATE,
  ADD COLUMN "outcomeDate" DATE,
  ADD COLUMN "outcomeNotes" TEXT,
  ADD COLUMN "liveBirths" INTEGER,
  ADD COLUMN stillbirths INTEGER;
DROP TYPE "RiskLevel";

ALTER TABLE breedings
  ADD CONSTRAINT breedings_confirmation_valid CHECK (
    (status <> 'PREGNANT' OR "confirmationDate" IS NOT NULL)
    AND (status NOT IN ('MATED','NOT_PREGNANT') OR "confirmationDate" IS NULL)
    AND ("confirmationDate" IS NOT NULL OR ("confirmationNotes" IS NULL AND "expectedDeliveryDate" IS NULL))),
  ADD CONSTRAINT breedings_outcome_valid CHECK (
    (status IN ('MATED','PREGNANT') AND "outcomeDate" IS NULL AND "outcomeNotes" IS NULL)
    OR (status IN ('NOT_PREGNANT','PREGNANCY_LOSS','DELIVERED') AND "outcomeDate" IS NOT NULL)),
  ADD CONSTRAINT breedings_births_valid CHECK (
    (status <> 'DELIVERED' AND "liveBirths" IS NULL AND stillbirths IS NULL)
    OR (status = 'DELIVERED' AND "liveBirths" IS NOT NULL AND stillbirths IS NOT NULL
      AND "liveBirths" >= 0 AND stillbirths >= 0 AND ("liveBirths" > 0 OR stillbirths > 0))),
  ADD CONSTRAINT breedings_dates_valid CHECK (
    ("confirmationDate" IS NULL OR "confirmationDate" BETWEEN DATE '0001-01-01' AND (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date)
    AND ("outcomeDate" IS NULL OR "outcomeDate" BETWEEN DATE '0001-01-01' AND (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date)
    AND ("expectedDeliveryDate" IS NULL OR ("expectedDeliveryDate" > "confirmationDate" AND "expectedDeliveryDate" <= DATE '9999-12-31'))
    AND ("confirmationDate" IS NULL OR "outcomeDate" IS NULL OR "outcomeDate" >= "confirmationDate"));

CREATE UNIQUE INDEX breedings_one_open_per_female ON breedings("femaleId") WHERE status IN ('MATED','PREGNANT');
CREATE INDEX "breedings_userId_status_expectedDeliveryDate_id_idx" ON breedings("userId", status, "expectedDeliveryDate", id);

CREATE TABLE matings (
  id TEXT PRIMARY KEY,
  "breedingId" TEXT NOT NULL REFERENCES breedings(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "matingDate" DATE NOT NULL,
  method "MatingMethod",
  notes TEXT,
  "clientCreatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "clientUpdatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT matings_date_valid CHECK ("matingDate" BETWEEN DATE '0001-01-01' AND (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date)
);
CREATE INDEX "matings_breedingId_matingDate_id_idx" ON matings("breedingId", "matingDate", id);

CREATE TABLE breeding_offspring (
  id TEXT PRIMARY KEY,
  "breedingId" TEXT NOT NULL REFERENCES breedings(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "animalId" TEXT NOT NULL REFERENCES animals(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "clientCreatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "clientUpdatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE UNIQUE INDEX "breeding_offspring_animalId_key" ON breeding_offspring("animalId");
CREATE INDEX "breeding_offspring_breedingId_idx" ON breeding_offspring("breedingId");

-- Keep the owner-wide checks from animal_lifecycle, replacing the single offspring FK.
CREATE OR REPLACE FUNCTION sync_assert_relationships(owner_id TEXT) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM animals a LEFT JOIN species s ON s.id = a."speciesId"
    WHERE a."userId" = owner_id AND (s.id IS NULL OR s."userId" <> a."userId")
    UNION ALL
    SELECT 1 FROM animals a JOIN LATERAL (VALUES (a."fatherId", 'MALE'), (a."motherId", 'FEMALE')) p(id, sex) ON p.id IS NOT NULL
    LEFT JOIN animals parent ON parent.id = p.id
    WHERE a."userId" = owner_id AND
      (parent.id IS NULL OR parent."userId" <> a."userId"
       OR parent."speciesId" <> a."speciesId" OR parent.sex::text <> p.sex OR parent.id = a.id
       OR parent."birthDate" >= a."birthDate")
    UNION ALL
    SELECT 1 FROM health_records r LEFT JOIN animals a ON a.id = r."animalId"
    WHERE r."userId" = owner_id AND (a.id IS NULL OR a."userId" <> r."userId")
    UNION ALL
    SELECT 1 FROM production_records r LEFT JOIN animals a ON a.id = r."animalId"
    WHERE r."userId" = owner_id AND (a.id IS NULL OR a."userId" <> r."userId")
    UNION ALL
    SELECT 1 FROM breedings b JOIN animals a ON a.id IN (b."maleId", b."femaleId")
    WHERE b."userId" = owner_id AND a."userId" <> owner_id
    UNION ALL
    SELECT 1 FROM breedings b JOIN breeding_offspring o ON o."breedingId" = b.id JOIN animals a ON a.id = o."animalId"
    WHERE b."userId" = owner_id AND a."userId" <> owner_id
  ) THEN
    RAISE EXCEPTION 'Invalid animal relationships for owner %', owner_id USING ERRCODE = '23514';
  END IF;
  IF EXISTS (
    WITH RECURSIVE ancestry(child, ancestor) AS (
      SELECT a.id, p.id FROM animals a
      CROSS JOIN LATERAL (VALUES (a."fatherId"), (a."motherId")) p(id)
      WHERE a."userId" = owner_id AND p.id IS NOT NULL
      UNION
      SELECT ancestry.child, p.id FROM ancestry
      JOIN animals a ON a.id = ancestry.ancestor AND a."userId" = owner_id
      CROSS JOIN LATERAL (VALUES (a."fatherId"), (a."motherId")) p(id)
      WHERE p.id IS NOT NULL
    ) SELECT 1 FROM ancestry WHERE child = ancestor
  ) THEN
    RAISE EXCEPTION 'Cyclic animal ancestry for owner %', owner_id USING ERRCODE = '23514';
  END IF;
END $$;

CREATE FUNCTION breeding_check_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."femaleId" <> OLD."femaleId" OR NEW."clientCreatedAt" <> OLD."clientCreatedAt" THEN
    RAISE EXCEPTION 'Cannot change the female or device creation time' USING ERRCODE = '23514';
  END IF;
  IF OLD.status <> NEW.status AND NOT (
    OLD.status = 'MATED' OR (OLD.status = 'PREGNANT' AND NEW.status IN ('PREGNANCY_LOSS','DELIVERED'))
  ) THEN
    RAISE EXCEPTION 'Invalid breeding status transition' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER breeding_update_valid BEFORE UPDATE ON breedings
  FOR EACH ROW EXECUTE FUNCTION breeding_check_update();

-- Child writes share the same owner lock as Animal and Breeding. They have no
-- userId of their own and must not use the legacy sync_track row format.
CREATE FUNCTION breeding_lock_child() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE cycle_id TEXT;
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.id <> OLD.id OR NEW."breedingId" <> OLD."breedingId"
      OR NEW."clientCreatedAt" <> OLD."clientCreatedAt") THEN
    RAISE EXCEPTION 'Immutable breeding record identity' USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'UPDATE' AND TG_TABLE_NAME = 'breeding_offspring' THEN
    IF NEW."animalId" <> OLD."animalId" THEN
      RAISE EXCEPTION 'Unlink the offspring before creating another link' USING ERRCODE = '23514';
    END IF;
  END IF;
  cycle_id := CASE WHEN TG_OP = 'DELETE' THEN OLD."breedingId" ELSE NEW."breedingId" END;
  PERFORM 1 FROM sync_clocks c JOIN breedings b ON b."userId" = c."userId"
    WHERE b.id = cycle_id FOR UPDATE OF c;
  -- Cascaded mating deletes run after the parent has been removed.
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  IF NOT FOUND THEN RAISE EXCEPTION 'Missing breeding or owner clock' USING ERRCODE = '23503'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER matings_lock BEFORE INSERT OR UPDATE OR DELETE ON matings
  FOR EACH ROW EXECUTE FUNCTION breeding_lock_child();
CREATE TRIGGER offspring_lock BEFORE INSERT OR UPDATE OR DELETE ON breeding_offspring
  FOR EACH ROW EXECUTE FUNCTION breeding_lock_child();

-- Check the final state, not the intermediate rows of a nested Prisma write.
CREATE FUNCTION breeding_assert_cycle(cycle_id TEXT) RETURNS void LANGUAGE plpgsql AS $$
DECLARE b breedings%ROWTYPE; dam animals%ROWTYPE; sire animals%ROWTYPE;
BEGIN
  SELECT * INTO b FROM breedings WHERE id = cycle_id;
  IF NOT FOUND THEN RETURN; END IF;
  SELECT * INTO dam FROM animals WHERE id = b."femaleId";
  SELECT * INTO sire FROM animals WHERE id = b."maleId";
  IF dam."userId" <> b."userId" OR dam.sex <> 'FEMALE'
     OR sire."userId" <> b."userId" OR sire.sex <> 'MALE' OR sire."speciesId" <> dam."speciesId"
     OR b."confirmationDate" < dam."birthDate" OR b."confirmationDate" > dam."exitDate"
     OR b."outcomeDate" < dam."birthDate" OR b."outcomeDate" > dam."exitDate"
     OR (b.status = 'DELIVERED' AND b."outcomeDate" <= greatest(dam."birthDate", sire."birthDate")) THEN
    RAISE EXCEPTION 'Incompatible breeding animals or dates' USING ERRCODE = '23514', CONSTRAINT = 'breeding_animals_valid';
  END IF;

  IF b.status IN ('MATED','NOT_PREGNANT','PREGNANCY_LOSS') AND b."confirmationDate" IS NULL
     AND NOT EXISTS (SELECT 1 FROM matings WHERE "breedingId" = b.id) THEN
    RAISE EXCEPTION 'Cycle requires a mating' USING ERRCODE = '23514', CONSTRAINT = 'breeding_mating_required';
  END IF;
  IF EXISTS (
    SELECT 1 FROM matings m WHERE m."breedingId" = b.id AND (
      m."matingDate" < dam."birthDate" OR m."matingDate" > dam."exitDate"
      OR m."matingDate" < sire."birthDate" OR (m.method = 'NATURAL' AND m."matingDate" > sire."exitDate")
      OR m."matingDate" > b."confirmationDate" OR m."matingDate" > b."outcomeDate"
      OR (b.status = 'DELIVERED' AND m."matingDate" = b."outcomeDate")
    )
  ) THEN
    RAISE EXCEPTION 'Incompatible mating date' USING ERRCODE = '23514', CONSTRAINT = 'breeding_mating_dates_valid';
  END IF;

  IF EXISTS (
    SELECT 1 FROM breeding_offspring o JOIN animals a ON a.id = o."animalId"
    WHERE o."breedingId" = b.id AND (b.status <> 'DELIVERED' OR a."userId" <> b."userId"
      OR a."speciesId" <> dam."speciesId" OR a."birthDate" IS DISTINCT FROM b."outcomeDate"
      OR a."motherId" IS DISTINCT FROM b."femaleId" OR a."fatherId" IS DISTINCT FROM b."maleId")
  ) OR (SELECT count(*) FROM breeding_offspring WHERE "breedingId" = b.id) > b."liveBirths" THEN
    RAISE EXCEPTION 'Incompatible offspring or litter size' USING ERRCODE = '23514', CONSTRAINT = 'breeding_offspring_valid';
  END IF;
END $$;

CREATE FUNCTION breeding_check_cycle() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME = 'animals' THEN
    PERFORM breeding_assert_cycle(b.id) FROM breedings b WHERE b."femaleId" = NEW.id OR b."maleId" = NEW.id;
    PERFORM breeding_assert_cycle(o."breedingId") FROM breeding_offspring o WHERE o."animalId" = NEW.id;
  ELSIF TG_TABLE_NAME = 'breedings' THEN
    PERFORM breeding_assert_cycle(NEW.id);
  ELSIF TG_OP = 'DELETE' THEN
    PERFORM breeding_assert_cycle(OLD."breedingId");
  ELSE
    PERFORM breeding_assert_cycle(NEW."breedingId");
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER breeding_cycle_valid AFTER INSERT OR UPDATE ON breedings
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION breeding_check_cycle();
CREATE CONSTRAINT TRIGGER mating_cycle_valid AFTER INSERT OR UPDATE OR DELETE ON matings
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION breeding_check_cycle();
CREATE CONSTRAINT TRIGGER offspring_cycle_valid AFTER INSERT OR UPDATE ON breeding_offspring
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION breeding_check_cycle();
CREATE CONSTRAINT TRIGGER animal_cycle_valid AFTER UPDATE OF "birthDate", "exitDate", sex, "speciesId", "motherId", "fatherId" ON animals
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION breeding_check_cycle();
SET CONSTRAINTS ALL DEFERRED;
COMMIT;
