-- Run in a rollback-only transaction through the real runtime connection.
DO $$
DECLARE
  club uuid := club_private.request_club_id();
  other_club uuid := current_setting('fixture.other_club')::uuid;
  outsider uuid := current_setting('fixture.visitor')::uuid;
  court public.courts;
  tomorrow date := (now() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date + 1;
  booked public.reservations;
BEGIN
  ASSERT current_user = 'clubmanager_runtime';
  ASSERT club_private.membership_role(club) = 'admin';
  ASSERT club_private.membership_role(other_club) IS NULL;
  ASSERT NOT EXISTS (SELECT FROM public.clubs WHERE id <> club);
  ASSERT NOT EXISTS (SELECT FROM public.courts WHERE club_id <> club);
  ASSERT NOT EXISTS (SELECT FROM public.activity_categories WHERE club_id <> club);
  ASSERT NOT EXISTS (SELECT FROM public.profiles WHERE id=outsider);
  BEGIN
    PERFORM public.join_club(other_club);
    RAISE EXCEPTION 'Join accepted a mismatched request club';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM public.club_court_availability(other_club, 'tenis-1', tomorrow, 1);
    RAISE EXCEPTION 'Availability accepted a mismatched request club';
  EXCEPTION WHEN no_data_found THEN NULL;
  END;
  BEGIN
    INSERT INTO public.activity_categories(club_id,activity_id,name,age_range,days,schedule)
      VALUES (club,current_setting('fixture.other_activity')::uuid,'Fixture','18+','Lunes','10:00');
    RAISE EXCEPTION 'Composite category reference accepted another club';
  EXCEPTION WHEN foreign_key_violation THEN NULL;
  END;
  court := public.save_club_court(club,null,'{"name":"prueba-sql","sport":"tenis","display_name":"Prueba","duration_options_min":[60]}');
  INSERT INTO public.court_schedules VALUES (club,court.id,extract(dow FROM tomorrow),540,1440);
  booked := public.book_club_court(club,court.name,tomorrow,1380,60,null,true);
  ASSERT booked.permanent AND booked.end_time AT TIME ZONE 'America/Argentina/Buenos_Aires' = (tomorrow+1)::timestamp;
  BEGIN
    PERFORM public.book_club_court(club,court.name,tomorrow,1350,60);
    RAISE EXCEPTION 'Overlapping slot was accepted';
  EXCEPTION WHEN exclusion_violation THEN NULL;
  END;
  BEGIN
    PERFORM public.book_club_court(club,court.name,tomorrow,1000,30);
    RAISE EXCEPTION 'Disabled duration was accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  BEGIN
    PERFORM public.book_club_court(club,court.name,tomorrow+1,600,60);
    RAISE EXCEPTION 'Closed weekday was accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
END;
$$;
