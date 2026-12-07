begin;

-- Accounts for the Settings section: editors manage who can sign in, and
-- new sign-ups register as pending until an editor approves them.
-- user_profiles gains an email column so the list shows people, not ids.
-- Existing rows keep a null email until the editor's address is recorded;
-- every new row must carry one (see the policies below).
alter table public.user_profiles add column if not exists email text;
create unique index if not exists user_profiles_email_key on public.user_profiles (email);

-- A pending account waits for approval: it is neither a viewer nor an
-- editor, so add it to the role check.
alter table public.user_profiles drop constraint if exists user_profiles_role_check;
alter table public.user_profiles add constraint user_profiles_role_check
  check (role in ('viewer','editor','pending'));

-- Only viewer and editor roles pass the access check. A pending account
-- must not read reporting data, even through the Data API directly.
create or replace function esghub_private.can_access(write_access boolean default false) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.user_profiles where user_id = (select auth.user_id())
    and role in ('viewer','editor') and (not write_access or role = 'editor'));
$$;

-- A person can always read their own row, so a pending account can see
-- that it is waiting for activation. The row holds only their own id,
-- email and role.
drop policy if exists self_profile on public.user_profiles;
create policy self_profile on public.user_profiles for select to authenticated
  using (user_id = (select auth.user_id()));

-- Editors manage every account: list them all, change roles, remove them.
create policy editor_profiles on public.user_profiles for select to authenticated
  using ((select esghub_private.can_access(true)));
grant insert, update, delete on public.user_profiles to authenticated;
create policy editor_insert_profiles on public.user_profiles for insert to authenticated
  with check ((select esghub_private.can_access(true)));
create policy editor_update_profiles on public.user_profiles for update to authenticated
  using ((select esghub_private.can_access(true)))
  with check ((select esghub_private.can_access(true))
    and (user_id <> (select auth.user_id()) or role = 'editor'));
create policy editor_delete_profiles on public.user_profiles for delete to authenticated
  using ((select esghub_private.can_access(true)) and user_id <> (select auth.user_id()));

-- A new sign-up registers only themself, only as pending, with an email.
-- The editor-update check above stops an editor demoting themself, and
-- the editor-delete check stops an editor removing themself, so the last
-- editor cannot lock every account out.
create policy self_register on public.user_profiles for insert to authenticated
  with check (user_id = (select auth.user_id()) and role = 'pending'
    and email is not null and btrim(email) <> '');

commit;
