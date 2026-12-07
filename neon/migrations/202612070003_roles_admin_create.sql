begin;

-- Admin / Editor / Viewer roles and admin-created accounts.
-- user_profiles gains a name column so the Settings list shows people,
-- and an invited_role recording the role an admin chose when creating an
-- account; Approve applies it (viewer if none was chosen).
alter table public.user_profiles add column if not exists name text;
alter table public.user_profiles add column if not exists invited_role text
  check (invited_role is null or invited_role in ('viewer','editor','admin'));

-- Admin is a fourth role. The existing editors were the account managers,
-- so they become admins.
alter table public.user_profiles drop constraint if exists user_profiles_role_check;
alter table public.user_profiles add constraint user_profiles_role_check
  check (role in ('viewer','editor','admin','pending'));
update public.user_profiles set role = 'admin' where role = 'editor';

-- Only admins manage accounts. Everyone with a viewer, editor or admin
-- role can read reporting data; only editors and admins can write it.
create or replace function esghub_private.can_access(write_access boolean default false) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.user_profiles where user_id = (select auth.user_id())
    and role in ('viewer','editor','admin') and (not write_access or role in ('editor','admin')));
$$;
create or replace function esghub_private.can_manage() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.user_profiles where user_id = (select auth.user_id()) and role = 'admin');
$$;
revoke all on function esghub_private.can_manage() from public;
grant execute on function esghub_private.can_manage() to authenticated;

-- Account management moves from editors to admins. The guards stay: an
-- admin cannot demote themself (their row must stay admin) or remove
-- themself, so the last admin cannot lock every account out.
drop policy if exists editor_profiles on public.user_profiles;
drop policy if exists editor_insert_profiles on public.user_profiles;
drop policy if exists editor_update_profiles on public.user_profiles;
drop policy if exists editor_delete_profiles on public.user_profiles;
create policy admin_profiles on public.user_profiles for select to authenticated
  using ((select esghub_private.can_manage()));
create policy admin_insert_profiles on public.user_profiles for insert to authenticated
  with check ((select esghub_private.can_manage()));
create policy admin_update_profiles on public.user_profiles for update to authenticated
  using ((select esghub_private.can_manage()))
  with check ((select esghub_private.can_manage())
    and (user_id <> (select auth.user_id()) or role = 'admin'));
create policy admin_delete_profiles on public.user_profiles for delete to authenticated
  using ((select esghub_private.can_manage()) and user_id <> (select auth.user_id()));

-- A new sign-up still registers only themself, only as pending, with an
-- email. They may record the role they were invited as, but that grants
-- nothing: approval is always an explicit admin choice.
drop policy if exists self_register on public.user_profiles;
create policy self_register on public.user_profiles for insert to authenticated
  with check (user_id = (select auth.user_id()) and role = 'pending'
    and email is not null and btrim(email) <> ''
    and (invited_role is null or invited_role in ('viewer','editor','admin')));

commit;

-- Verify after running:
-- select role, count(*) from public.user_profiles group by role;
-- select user_id, name, email, role, invited_role from public.user_profiles;
-- select policyname from pg_policies where tablename = 'user_profiles' order by policyname;
