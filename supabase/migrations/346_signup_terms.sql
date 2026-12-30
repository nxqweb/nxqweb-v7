-- 346 (promoted from draft 74, owner yes; NOT applied until the guarded staging run). Needs nothing first and changes nothing until the legal pages are approved (legalReviewComplete in src/lib/legalContent.ts), because only then does sign-up send a version.
-- Sign-up linked to the terms but nothing was written down. When a new client agrees at sign-up, this keeps which version it was and when, by the server's clock, in the consent list the client can already read.
-- Kept: the two page names, the version and the time. Not kept: internet address, browser or anything else about the person.
create or replace function public.nxq_record_signup_terms()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare version_value text;
begin
  select btrim(u.raw_user_meta_data->>'terms_version') into version_value from auth.users u where u.id = new.auth_user_id;
  -- The value comes from the browser, so only something that looks like the date on the page is kept.
  if version_value is null or version_value !~ '^[A-Z][a-z]{2,8} [0-9]{1,2}, 20[0-9]{2}$' then return null; end if;
  insert into public.privacy_consents(nxq_account_id, client_id, consent_type, policy_version, status, source, granted_at)
  select new.nxq_account_id, new.id, t.kind, version_value, 'granted', 'signup', now() from unnest(array['product_terms', 'privacy_policy']) as t(kind);
  return null;
end;
$$;
revoke all on function public.nxq_record_signup_terms() from public, anon, authenticated, service_role;
drop trigger if exists nxq_record_signup_terms on public.clients;
create trigger nxq_record_signup_terms after insert on public.clients for each row when (new.auth_user_id is not null) execute function public.nxq_record_signup_terms();
