DO $$
DECLARE
  owner_id uuid := club_private.actor_id();
  other_user uuid := current_setting('fixture.member')::uuid;
  request_id uuid := gen_random_uuid();
  payment_id uuid := gen_random_uuid();
  draft jsonb;
  first_payment jsonb;
  renewed jsonb;
  target uuid;
BEGIN
  ASSERT current_user = 'clubmanager_runtime';
  ASSERT NOT has_table_privilege(current_user,'club_private.billing_contracts','SELECT');
  ASSERT NOT has_table_privilege(current_user,'club_private.billing_simulated_payments','INSERT');
  PERFORM set_config('clubmanager.request_club_id','',true);
  draft := public.billing_create_draft(request_id,'Club de facturación',123400);
  target := (draft->>'clubId')::uuid;
  ASSERT draft->>'slug' ~ '^club-de-facturacion-[0-9a-f]{8}$';
  ASSERT draft=public.billing_create_draft(request_id,'Club de facturación',123400);
  ASSERT draft->>'status'='pending';
  ASSERT draft->>'slug' <> public.billing_create_draft(gen_random_uuid(),'Club de facturación',123400)->>'slug';
  ASSERT NOT EXISTS (SELECT FROM club_private.resolve_club(draft->>'slug'));
  PERFORM set_config('clubmanager.request_club_id',target::text,true);
  PERFORM set_config('clubmanager.actor_id',other_user::text,true);
  ASSERT public.billing_read(target)='[]'::jsonb;
  BEGIN
    PERFORM public.billing_action(target,'checkout');
    RAISE EXCEPTION 'Checkout accepted another owner';
  EXCEPTION WHEN no_data_found THEN NULL;
  END;
  PERFORM set_config('clubmanager.actor_id',owner_id::text,true);
  ASSERT public.billing_action(target,'checkout')->>'checkoutReady'='true';
  ASSERT public.billing_action(target,'checkout')->>'checkoutReady'='true';
  first_payment := public.billing_action(target,'simulate_payment',payment_id);
  ASSERT first_payment=public.billing_action(target,'simulate_payment',payment_id);
  renewed := public.billing_action(target,'simulate_payment',gen_random_uuid());
  ASSERT first_payment->>'status'='active' AND club_private.club_can_write(target);
  ASSERT (renewed->>'paidThrough')::timestamptz > (first_payment->>'paidThrough')::timestamptz;
  ASSERT public.billing_action(target,'cancel')->>'paidThrough'=renewed->>'paidThrough';
END;
$$;
