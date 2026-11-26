CREATE FUNCTION club_private.touch_updated_at()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
BEGIN
    NEW.updated_at := now();
    RETURN NEW;
END;
$$;

CREATE TRIGGER profiles_set_updated_at BEFORE UPDATE ON public.profiles
    FOR EACH ROW EXECUTE FUNCTION club_private.touch_updated_at();
CREATE TRIGGER activities_set_updated_at BEFORE UPDATE ON public.activities
    FOR EACH ROW EXECUTE FUNCTION club_private.touch_updated_at();
