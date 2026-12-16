BEGIN;

-- Preserve session identity and expiry. The adapter hashes the exact UTF-8 JWT.
ALTER TABLE refresh_tokens RENAME COLUMN token TO "tokenHash";
ALTER TABLE refresh_tokens ALTER COLUMN "tokenHash" TYPE varchar(64)
  USING encode(sha256(convert_to("tokenHash", 'UTF8')), 'hex');
ALTER INDEX refresh_tokens_token_key RENAME TO "refresh_tokens_tokenHash_key";
ALTER TABLE refresh_tokens ADD CONSTRAINT refresh_tokens_hash_valid
  CHECK ("tokenHash" ~ '^[0-9a-f]{64}$');
CREATE INDEX "refresh_tokens_userId_expiresAt_idx" ON refresh_tokens ("userId", "expiresAt");

COMMIT;
