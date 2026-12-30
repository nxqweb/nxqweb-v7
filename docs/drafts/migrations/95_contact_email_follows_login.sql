-- Draft 95 (2026-12-30, full bug round): a client changes the email they log in with, and everything we send (bookings, billing, "your website is ready") keeps going to the old address, because nothing ever told the client's own row.
-- After both inboxes said yes, the address on the client's row follows, but only when it was the old login address. An address the owner or a client chose on purpose stays.
-- No table, no page, no switch. Going back: drop trigger clients_follow_login_email on auth.users; drop function public.follow_login_email();
create or replace function public.follow_login_email()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  update public.clients
  set contact_email = lower(new.email)
  where auth_user_id = new.id
    and lower(btrim(contact_email)) = lower(btrim(old.email));
  return new;
end;
$$;
revoke all on function public.follow_login_email() from public, anon, authenticated;

drop trigger if exists clients_follow_login_email on auth.users;
create trigger clients_follow_login_email
after update of email on auth.users
for each row
when (new.email is not null and old.email is not null and new.email is distinct from old.email)
execute function public.follow_login_email();
