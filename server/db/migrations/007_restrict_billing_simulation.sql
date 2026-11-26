-- Keep the simulation implementations owner-only, including after a backup is restored
-- under another database name. The application can reach them only through the gates below.
REVOKE EXECUTE ON FUNCTION public.billing_create_draft(uuid,text,integer),
    public.billing_action(uuid,text,uuid) FROM clubmanager_runtime;
ALTER FUNCTION public.billing_create_draft(uuid,text,integer) SET SCHEMA club_private;
ALTER FUNCTION public.billing_action(uuid,text,uuid) SET SCHEMA club_private;

CREATE FUNCTION club_private.require_simulation_database()
RETURNS void LANGUAGE plpgsql STABLE SET search_path = pg_catalog AS $$
BEGIN
    IF current_database() !~ '^[a-zA-Z0-9_]+_test$' THEN
        RAISE EXCEPTION 'La simulación requiere una base local de pruebas.' USING ERRCODE = '42501';
    END IF;
END;
$$;

CREATE FUNCTION public.billing_create_draft(p_request uuid, p_name text, p_amount integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
    PERFORM club_private.require_simulation_database();
    RETURN club_private.billing_create_draft(p_request, p_name, p_amount);
END;
$$;

CREATE FUNCTION public.billing_action(p_club uuid, p_action text, p_payment uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
    PERFORM club_private.require_simulation_database();
    RETURN club_private.billing_action(p_club, p_action, p_payment);
END;
$$;

-- The migrator's default privileges grant no EXECUTE to PUBLIC. Only test databases
-- grant the runtime permission, and the wrappers recheck the live database identity.
DO $$
BEGIN
    IF current_database() ~ '^[a-zA-Z0-9_]+_test$' THEN
        GRANT EXECUTE ON FUNCTION public.billing_create_draft(uuid,text,integer),
            public.billing_action(uuid,text,uuid) TO clubmanager_runtime;
    END IF;
END;
$$;
