REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public, club_private TO clubmanager_runtime;
ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

CREATE TABLE club_private.accounts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    email text NOT NULL CHECK (btrim(email) <> ''),
    password_hash text NOT NULL CHECK (password_hash <> ''),
    email_verified_at timestamptz,
    credential_version integer NOT NULL DEFAULT 1 CHECK (credential_version > 0),
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX accounts_email_key ON club_private.accounts (lower(email));

CREATE FUNCTION club_private.actor_id()
RETURNS uuid
LANGUAGE sql
STABLE
SET search_path = pg_catalog
AS $$
    SELECT NULLIF(current_setting('clubmanager.actor_id', true), '')::uuid;
$$;

CREATE FUNCTION club_private.request_club_id()
RETURNS uuid
LANGUAGE sql
STABLE
SET search_path = pg_catalog
AS $$
    SELECT NULLIF(current_setting('clubmanager.request_club_id', true), '')::uuid;
$$;

GRANT EXECUTE ON FUNCTION club_private.actor_id(), club_private.request_club_id() TO clubmanager_runtime;
