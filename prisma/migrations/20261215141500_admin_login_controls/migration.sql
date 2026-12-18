ALTER TABLE "User" ADD COLUMN "loginDeletedAt" TIMESTAMP(3);
CREATE TABLE "BlockedEmail" (
  "email" TEXT PRIMARY KEY,
  "userId" TEXT NOT NULL,
  "adminId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Serialize new sign-ins with the admin transaction locking the same user.
CREATE FUNCTION check_login_session() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  address text;
  removed timestamp;
BEGIN
  SELECT lower(btrim(email)), "loginDeletedAt" INTO address, removed
    FROM "User" WHERE id = NEW."userId" FOR SHARE;
  IF removed IS NOT NULL OR EXISTS (SELECT FROM "BlockedEmail" WHERE email = address) THEN
    RAISE EXCEPTION 'Sign-in is unavailable' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER check_login_session
  BEFORE INSERT OR UPDATE OF "expiresAt", "userId" ON "Session"
  FOR EACH ROW WHEN (NEW."expiresAt" > CURRENT_TIMESTAMP)
  EXECUTE FUNCTION check_login_session();

-- A registration already in flight must not reuse a newly blocked address.
CREATE FUNCTION check_login_address() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  address text := lower(btrim(NEW.email));
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(address, 91));
  IF EXISTS (SELECT FROM "BlockedEmail" WHERE email = address) THEN
    RAISE EXCEPTION 'Sign-in is unavailable' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER check_login_address
  BEFORE INSERT OR UPDATE OF email ON "User" FOR EACH ROW
  EXECUTE FUNCTION check_login_address();
