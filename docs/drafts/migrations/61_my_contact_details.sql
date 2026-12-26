-- DRAFT 61 (not applied). A client changes their own contact name and phone on /client/account.
-- Why: signed-in clients have no right to change their own row, so today these two can only be changed by asking. Company name, plan, price and status stay out of reach on purpose.
-- What it adds: one function that writes two columns of the caller's own row. No table change, no new right on the table.
-- After it is applied: set contactEditOn to true in src/lib/accountContact.ts, take the entry out of scripts/lib/waiting-for-draft.mjs, publish the site.

create or replace function public.update_my_contact_details(new_contact_name text, new_contact_phone text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  client_uuid uuid := public.current_client_id();
  clean_name text := btrim(coalesce(new_contact_name, ''));
  clean_phone text := nullif(btrim(coalesce(new_contact_phone, '')), '');
begin
  if client_uuid is null then raise exception 'Client account not found.'; end if;
  if length(clean_name) not between 1 and 120 or clean_name ~ '[<>]' then raise exception 'Write a name of up to 120 characters, without < or >.'; end if;
  if clean_phone is not null and (clean_phone !~ '^\+?[0-9 ().-]{7,30}$' or length(regexp_replace(clean_phone, '\D', '', 'g')) < 7) then
    raise exception 'Write a phone number with at least 7 digits, or leave it empty.';
  end if;
  update public.clients set contact_name = clean_name, contact_phone = clean_phone where id = client_uuid;
  return jsonb_build_object('contact_name', clean_name, 'contact_phone', clean_phone);
end;
$$;
revoke all on function public.update_my_contact_details(text, text) from public, anon;
grant execute on function public.update_my_contact_details(text, text) to authenticated;
