BEGIN;
LOCK TABLE species IN SHARE ROW EXCLUSIVE MODE;

-- Match String.trim() and use Unicode lowercase even on clusters with LC_CTYPE=C.
-- The stored name remains the user's spelling; accents and internal spaces matter.
CREATE FUNCTION species_name_key(value text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
  SELECT lower(btrim(value,
    U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'
  ) COLLATE pg_catalog."und-x-icu")
$$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM species GROUP BY "userId", species_name_key(name) HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Duplicate species names within an account; review existing names before migrating'
      USING ERRCODE = '23505', CONSTRAINT = 'species_owner_name_key';
  END IF;
END $$;

CREATE UNIQUE INDEX species_owner_name_key ON species ("userId", species_name_key(name));
DROP INDEX "species_userId_name_key";
COMMIT;
