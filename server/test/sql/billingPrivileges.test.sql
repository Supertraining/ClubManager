DO $$
DECLARE
    test_database boolean := current_database() ~ '^[a-zA-Z0-9_]+_test$';
BEGIN
    ASSERT current_user = 'clubmanager_runtime';
    ASSERT has_function_privilege(current_user, 'public.billing_read(uuid)', 'EXECUTE'),
        'Owners must retain read access through the billing API';
    ASSERT has_function_privilege(current_user, 'public.billing_create_draft(uuid,text,integer)', 'EXECUTE') = test_database,
        'Draft creation requires the disposable database grant';
    ASSERT has_function_privilege(current_user, 'public.billing_action(uuid,text,uuid)', 'EXECUTE') = test_database,
        'Simulation actions require the disposable database grant';
    ASSERT NOT has_function_privilege(current_user, 'club_private.billing_create_draft(uuid,text,text,integer)', 'EXECUTE'),
        'Runtime cannot call the internal draft implementation';
    ASSERT NOT has_function_privilege(current_user, 'club_private.billing_create_draft(uuid,text,integer)', 'EXECUTE');
    ASSERT NOT has_function_privilege(current_user, 'club_private.billing_action(uuid,text,uuid)', 'EXECUTE');
    IF NOT test_database THEN
        BEGIN
            PERFORM public.billing_create_draft(null,null,null);
            RAISE EXCEPTION 'Unexpected billing draft grant';
        EXCEPTION WHEN insufficient_privilege THEN NULL;
        END;
        BEGIN
            PERFORM public.billing_action(null,null,null);
            RAISE EXCEPTION 'Unexpected billing action grant';
        EXCEPTION WHEN insufficient_privilege THEN NULL;
        END;
    END IF;
END;
$$;
