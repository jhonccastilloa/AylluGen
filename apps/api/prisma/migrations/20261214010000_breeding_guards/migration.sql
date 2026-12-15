BEGIN;
LOCK TABLE animals, breedings, matings IN SHARE ROW EXCLUSIVE MODE;

-- Refuse incompatible history rather than truncating notes or changing parentage.
DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM breedings b JOIN animals sire ON sire.id = b."maleId"
    WHERE b."confirmationDate" < sire."birthDate"
  ) THEN
    RAISE EXCEPTION 'Existing confirmation predates sire birth; correct breeding history before migrating' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (
    SELECT 1 FROM breedings WHERE length("confirmationNotes") > 2000 OR length("outcomeNotes") > 2000
    UNION ALL SELECT 1 FROM matings WHERE length(notes) > 2000
  ) THEN
    RAISE EXCEPTION 'Existing breeding notes exceed 2000 characters; review before migrating' USING ERRCODE = '22001';
  END IF;
END $$;

ALTER TABLE breedings
  ALTER COLUMN "confirmationNotes" TYPE VARCHAR(2000),
  ALTER COLUMN "outcomeNotes" TYPE VARCHAR(2000),
  ADD CONSTRAINT breedings_confirmation_notes_valid CHECK (
    "confirmationNotes" IS NULL OR (length("confirmationNotes") > 0 AND "confirmationNotes" = btrim("confirmationNotes"))),
  ADD CONSTRAINT breedings_outcome_notes_valid CHECK (
    "outcomeNotes" IS NULL OR (length("outcomeNotes") > 0 AND "outcomeNotes" = btrim("outcomeNotes")));
ALTER TABLE matings
  ALTER COLUMN notes TYPE VARCHAR(2000),
  ADD CONSTRAINT matings_notes_valid CHECK (
    notes IS NULL OR (length(notes) > 0 AND notes = btrim(notes)));

-- This is a condition of opening a cycle, not a permanent state invariant.
-- A later exit must not prevent correcting or closing the original cycle.
CREATE FUNCTION breeding_check_opening() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM animals WHERE id = NEW."femaleId" AND status <> 'ACTIVE') THEN
    RAISE EXCEPTION 'Opening a cycle requires an active female'
      USING ERRCODE = '23514', CONSTRAINT = 'breeding_active_female_required';
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER breeding_opening_valid AFTER INSERT ON breedings
  FOR EACH ROW WHEN (NEW.status IN ('MATED','PREGNANT'))
  EXECUTE FUNCTION breeding_check_opening();

-- The existing deferred triggers call this function from both Animal and Breeding.
-- Check the sire even for direct pregnancy records without any matings.
CREATE OR REPLACE FUNCTION breeding_assert_cycle(cycle_id TEXT) RETURNS void LANGUAGE plpgsql AS $$
DECLARE b breedings%ROWTYPE; dam animals%ROWTYPE; sire animals%ROWTYPE;
BEGIN
  SELECT * INTO b FROM breedings WHERE id = cycle_id;
  IF NOT FOUND THEN RETURN; END IF;
  SELECT * INTO dam FROM animals WHERE id = b."femaleId";
  SELECT * INTO sire FROM animals WHERE id = b."maleId";
  IF dam."userId" <> b."userId" OR dam.sex <> 'FEMALE'
     OR sire."userId" <> b."userId" OR sire.sex <> 'MALE' OR sire."speciesId" <> dam."speciesId"
     OR b."confirmationDate" < sire."birthDate"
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
COMMIT;
