-- 333 (first payment into the payment records): promoted from draft 52 on 2026-12-25 (UTC, owner said yes in chat). NOT applied until the guarded staging run.
-- A new client's first payment that arrived by hand is saved as a payment record, together with switching billing on.
-- Today the "Mark first payment received" card (src/components/OwnerFirstPayment.tsx) only switches billing on and writes a billing note, so the client's own payment list stays
-- empty and the amount is not stored as a number anywhere. The card already asks for this function and falls back to today's way while it is missing.
-- Test: scripts/sql/local-full-schema/regression/333_owner_record_first_payment.test.sql; screen and drift tests: scripts/test-first-payment.mjs.
--
-- DESIGN: one owner-only function, both steps in one transaction (never a payment without billing on, or the other way round). The switch itself stays in
-- owner_set_client_billing_state(), which keeps its rules and its log lines. Asking twice (a double tap, a lost answer) never saves a second payment.
-- The client's history page lists their payment records, so the reference the owner typed goes only into the billing log note, as today, not into the record.
-- Additive: no table, existing function, rule or policy changes. Rollback: drop the function; the card then works as it does today.

create or replace function public.owner_record_first_payment(
  target_client_id uuid,
  payment_amount numeric,
  payment_method text,
  payment_reference text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  client_row public.clients%rowtype;
  reference_value text := nullif(btrim(coalesce(payment_reference, '')), '');
  saved_payment_id uuid;
begin
  if not exists (select 1 from public.owner_users where auth_user_id = auth.uid()) then
    raise exception 'Owner access required.';
  end if;
  if payment_amount is null or not (payment_amount > 0 and payment_amount <= 100000) or payment_amount <> round(payment_amount, 2) then
    raise exception 'The amount must be more than 0 and at most 100,000, with no more than two decimals.';
  end if;
  if payment_method is null or payment_method <> all (array['Bank transfer','Zelle','Venmo','PayPal','Cash','Check','Card (taken by hand)','Other']) then
    raise exception 'Choose how the money arrived.';
  end if;
  if length(reference_value) > 80 or reference_value ~ '[<>[:cntrl:]]' then
    raise exception 'The reference must be plain text of at most 80 characters.';
  end if;

  select * into client_row from public.clients where id = target_client_id for update;
  if not found then raise exception 'Client not found.'; end if;
  if client_row.qa_only then raise exception 'QA-only clients are permanently non-billable.'; end if;
  if client_row.billing_status = 'active' then
    return jsonb_build_object('success', true, 'already_applied', true, 'client_id', client_row.id, 'billing_status', 'active');
  end if;
  if client_row.billing_status not in ('not_configured', 'activation_pending') then
    raise exception 'A first payment can only be recorded for a client whose billing was never switched on.';
  end if;

  perform public.owner_set_client_billing_state(client_row.id, 'active', 'manual',
    'First payment received by hand: $' || to_char(payment_amount, 'FM999990.00') || ' via ' || payment_method
      || coalesce(' (ref: ' || reference_value || ')', '') || '. No online charge was processed.');

  insert into public.payment_records (client_id, provider, status, amount, currency, note)
  values (client_row.id, 'manual', 'active', payment_amount, 'USD', 'First payment received by hand via ' || payment_method || '. No online charge was processed.')
  returning id into saved_payment_id;

  return jsonb_build_object('success', true, 'already_applied', false, 'client_id', client_row.id, 'billing_status', 'active', 'payment_record_id', saved_payment_id, 'amount', payment_amount);
end;
$$;

revoke all on function public.owner_record_first_payment(uuid, numeric, text, text) from public, anon, authenticated, service_role;
grant execute on function public.owner_record_first_payment(uuid, numeric, text, text) to authenticated;
comment on function public.owner_record_first_payment(uuid, numeric, text, text) is
  'Owner-only: saves a new client''s first payment that arrived by hand as a payment record and switches billing to active, in one step. Charges nobody. Repeating it never saves a second payment.';
