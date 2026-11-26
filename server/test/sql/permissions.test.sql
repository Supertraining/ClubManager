DO $$
DECLARE
  club uuid := club_private.request_club_id();
  member uuid := current_setting('fixture.member')::uuid;
  admin_id uuid := club_private.actor_id();
  other_club uuid := current_setting('fixture.other_club')::uuid;
BEGIN
  ASSERT current_user = 'clubmanager_runtime';
  ASSERT NOT has_table_privilege(current_user,'club_private.accounts','SELECT');
  ASSERT NOT has_column_privilege(current_user,'public.profiles','role','UPDATE');
  ASSERT NOT has_table_privilege(current_user,'public.club_memberships','INSERT');
  ASSERT NOT has_table_privilege(current_user,'club_private.invitations','SELECT');
  ASSERT NOT has_table_privilege(current_user,'public.reservations','INSERT');
  PERFORM set_config('clubmanager.actor_id', member::text,true);
  UPDATE public.profiles SET first_name='Actualizado' WHERE id=member;
  ASSERT (SELECT first_name='Actualizado' AND role='socio' FROM public.profiles WHERE id=member);
  ASSERT (SELECT count(*)=1 FROM public.profiles);
  UPDATE public.profiles SET phone='privado' WHERE id=admin_id;
  ASSERT NOT FOUND;
  ASSERT NOT EXISTS (SELECT FROM public.club_memberships WHERE user_id<>member);
  BEGIN
    PERFORM public.save_club_court(club,null,'{"name":"ajeno"}');
    RAISE EXCEPTION 'Member received court management privileges';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  PERFORM set_config('clubmanager.actor_id', admin_id::text,true);
  UPDATE public.club_memberships SET member_phone='5550100' WHERE club_id=club AND user_id=member;
  ASSERT FOUND;
  ASSERT (SELECT phone<>'5550100' FROM public.profiles WHERE id=member);
  PERFORM set_config('clubmanager.request_club_id', other_club::text,true);
  ASSERT club_private.membership_role(other_club)='socio';
  ASSERT NOT EXISTS (SELECT FROM public.club_memberships WHERE member_phone='5550100');
  PERFORM set_config('clubmanager.actor_id','',true);
  ASSERT NOT EXISTS (SELECT FROM public.profiles);
  ASSERT NOT EXISTS (SELECT FROM public.club_memberships);
  ASSERT NOT EXISTS (SELECT FROM public.reservations);
  ASSERT NOT EXISTS (SELECT FROM public.events);
END;
$$;
