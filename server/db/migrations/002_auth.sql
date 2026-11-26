CREATE EXTENSION IF NOT EXISTS citext WITH SCHEMA public;
CREATE TYPE public.user_role AS ENUM ('socio', 'admin');
CREATE TABLE public.profiles (
    id uuid PRIMARY KEY REFERENCES club_private.accounts(id) ON DELETE CASCADE,
    email public.citext UNIQUE NOT NULL,
    username public.citext UNIQUE NOT NULL,
    first_name text NOT NULL CHECK (length(first_name) BETWEEN 1 AND 80),
    last_name text NOT NULL CHECK (length(last_name) BETWEEN 1 AND 80),
    age smallint NOT NULL CHECK (age BETWEEN 12 AND 99),
    phone text NOT NULL,
    role public.user_role NOT NULL DEFAULT 'socio',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

CREATE TABLE club_private.sessions (
    digest bytea PRIMARY KEY CHECK (octet_length(digest) = 32),
    account_id uuid NOT NULL REFERENCES club_private.accounts(id) ON DELETE CASCADE,
    credential_version integer NOT NULL,
    expires_at timestamptz NOT NULL
);
CREATE INDEX sessions_account_idx ON club_private.sessions (account_id);
CREATE INDEX sessions_expiry_idx ON club_private.sessions (expires_at);

CREATE TABLE club_private.email_tokens (
    digest bytea PRIMARY KEY CHECK (octet_length(digest) = 32),
    account_id uuid NOT NULL REFERENCES club_private.accounts(id) ON DELETE CASCADE,
    purpose text NOT NULL CHECK (purpose IN ('confirm', 'reset')),
    expires_at timestamptz NOT NULL,
    UNIQUE (account_id, purpose)
);

CREATE TABLE club_private.auth_attempts (
    bucket bytea PRIMARY KEY,
    attempts integer NOT NULL,
    expires_at timestamptz NOT NULL
);
CREATE INDEX auth_attempts_expiry_idx ON club_private.auth_attempts (expires_at);

CREATE FUNCTION club_private.count_auth_attempt(p_bucket bytea, p_limit integer)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE tally integer;
BEGIN
    DELETE FROM club_private.auth_attempts WHERE expires_at <= now();
    INSERT INTO club_private.auth_attempts AS a (bucket, attempts, expires_at)
    VALUES (p_bucket, 1, now() + interval '15 minutes')
    ON CONFLICT (bucket) DO UPDATE SET attempts = least(a.attempts + 1, p_limit + 1)
    RETURNING attempts INTO tally;
    RETURN tally <= p_limit;
END;
$$;

CREATE FUNCTION club_private.register_account(
    p_email text, p_hash text, p_first text, p_last text, p_age smallint, p_phone text, p_token bytea
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE new_id uuid;
BEGIN
    INSERT INTO club_private.accounts (email, password_hash) VALUES (lower(p_email), p_hash)
    ON CONFLICT (lower(email)) DO NOTHING RETURNING id INTO new_id;
    IF new_id IS NULL THEN RETURN false; END IF;
    INSERT INTO public.profiles (id, email, username, first_name, last_name, age, phone)
    VALUES (new_id, lower(p_email), lower(p_email), p_first, p_last, p_age, p_phone);
    INSERT INTO club_private.email_tokens (account_id, purpose, digest, expires_at)
    VALUES (new_id, 'confirm', p_token, now() + interval '24 hours');
    RETURN true;
END;
$$;

CREATE FUNCTION club_private.issue_email_token(p_email text, p_purpose text, p_token bytea)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE target_id uuid;
BEGIN
    SELECT id INTO target_id FROM club_private.accounts WHERE lower(email) = lower(p_email)
    AND ((p_purpose = 'confirm' AND email_verified_at IS NULL)
      OR (p_purpose = 'reset' AND email_verified_at IS NOT NULL)) FOR UPDATE;
    IF NOT FOUND THEN RETURN false; END IF;
    INSERT INTO club_private.email_tokens (account_id, purpose, digest, expires_at)
    VALUES (target_id, p_purpose, p_token, now() + CASE p_purpose
        WHEN 'reset' THEN interval '30 minutes' ELSE interval '24 hours' END)
    ON CONFLICT (account_id, purpose) DO UPDATE SET digest = EXCLUDED.digest, expires_at = EXCLUDED.expires_at;
    RETURN true;
END;
$$;

-- A private helper shared by authenticated changes and single-use recovery.
CREATE FUNCTION club_private.replace_password(p_id uuid, p_hash text)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
    UPDATE club_private.accounts SET password_hash = p_hash, credential_version = credential_version + 1 WHERE id = p_id;
    DELETE FROM club_private.sessions WHERE account_id = p_id;
    DELETE FROM club_private.email_tokens WHERE account_id = p_id;
END;
$$;

CREATE FUNCTION club_private.consume_email_token(p_token bytea, p_purpose text, p_new_hash text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE target_id uuid;
BEGIN
    -- Acquire account locks before touching its tokens, matching resend and password change.
    SELECT a.id INTO target_id FROM club_private.accounts a
    JOIN club_private.email_tokens t ON t.account_id = a.id
    WHERE t.digest = p_token AND t.purpose = p_purpose AND t.expires_at > clock_timestamp()
    FOR UPDATE OF a;
    IF NOT FOUND THEN RETURN false; END IF;
    DELETE FROM club_private.email_tokens WHERE digest = p_token AND purpose = p_purpose
    AND account_id = target_id AND expires_at > clock_timestamp();
    IF NOT FOUND THEN RETURN false; END IF;
    IF p_purpose = 'confirm' THEN
        UPDATE club_private.accounts SET email_verified_at = now() WHERE id = target_id;
    ELSE
        PERFORM club_private.replace_password(target_id, p_new_hash);
    END IF;
    RETURN true;
END;
$$;

CREATE FUNCTION club_private.login_credential(p_email text)
RETURNS TABLE (id uuid, email text, password_hash text, credential_version integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
    SELECT a.id, a.email, a.password_hash, a.credential_version FROM club_private.accounts a
    WHERE lower(a.email) = lower(p_email) AND a.email_verified_at IS NOT NULL;
$$;

CREATE FUNCTION club_private.open_session(p_id uuid, p_version integer, p_digest bytea, p_previous bytea)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
    PERFORM 1 FROM club_private.accounts WHERE id = p_id AND credential_version = p_version
    AND email_verified_at IS NOT NULL FOR UPDATE;
    IF NOT FOUND THEN RETURN false; END IF;
    DELETE FROM club_private.sessions WHERE digest = p_previous OR expires_at <= now();
    INSERT INTO club_private.sessions (digest, account_id, credential_version, expires_at)
    VALUES (p_digest, p_id, p_version, now() + interval '7 days');
    RETURN true;
END;
$$;

CREATE FUNCTION club_private.read_session(p_digest bytea)
RETURNS TABLE (id uuid, email text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
    SELECT a.id, a.email FROM club_private.sessions s JOIN club_private.accounts a ON a.id = s.account_id
    WHERE s.digest = p_digest AND s.credential_version = a.credential_version
    AND a.email_verified_at IS NOT NULL AND s.expires_at > statement_timestamp();
$$;

CREATE FUNCTION club_private.close_session(p_digest bytea)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog AS $$
    DELETE FROM club_private.sessions WHERE digest = p_digest;
$$;

CREATE FUNCTION club_private.change_password(p_digest bytea, p_id uuid, p_version integer, p_new_hash text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
    PERFORM 1 FROM club_private.accounts WHERE id = p_id AND credential_version = p_version FOR UPDATE;
    IF NOT FOUND THEN RETURN false; END IF;
    PERFORM 1 FROM club_private.sessions WHERE digest = p_digest AND account_id = p_id
    AND credential_version = p_version AND expires_at > clock_timestamp() FOR UPDATE;
    IF NOT FOUND THEN RETURN false; END IF;
    PERFORM club_private.replace_password(p_id, p_new_hash);
    RETURN true;
END;
$$;

GRANT EXECUTE ON FUNCTION
    club_private.count_auth_attempt(bytea, integer),
    club_private.register_account(text, text, text, text, smallint, text, bytea),
    club_private.issue_email_token(text, text, bytea),
    club_private.consume_email_token(bytea, text, text),
    club_private.login_credential(text),
    club_private.open_session(uuid, integer, bytea, bytea),
    club_private.read_session(bytea),
    club_private.close_session(bytea),
    club_private.change_password(bytea, uuid, integer, text)
TO clubmanager_runtime;
