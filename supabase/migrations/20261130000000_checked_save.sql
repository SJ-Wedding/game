-- Apply after accounts.sql. The caller supplies the revision it read before
-- changing the balance. PostgreSQL checks it in the same statement that writes.
begin;

create or replace function public.push_save_checked(
  p_meta jsonb, p_records jsonb, p_rev integer, p_expected_rev integer
)
returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_uid uuid := auth.uid();
  v_user text;
  v_same boolean;
begin
  if v_uid is null then raise exception 'not_signed_in'; end if;
  if p_expected_rev is null or p_rev is null or p_expected_rev < 0 or p_rev <= p_expected_rev then
    raise exception 'save_conflict';
  end if;

  select l.username into v_user from public.account_links l where l.user_id = v_uid;
  if v_user is not null then
    update public.accounts a set meta = p_meta, records = p_records, rev = p_rev, updated_at = now()
      where a.username = v_user and a.rev = p_expected_rev;
    if found then return; end if;
    select a.rev = p_rev and a.meta = p_meta and a.records = p_records into v_same
      from public.accounts a where a.username = v_user;
  else
    update public.profiles p set meta = p_meta, records = p_records, rev = p_rev, updated_at = now()
      where p.user_id = v_uid and p.rev = p_expected_rev;
    if found then return; end if;
    if p_expected_rev = 0 then
      insert into public.profiles (user_id, meta, records, rev, updated_at)
        values (v_uid, p_meta, p_records, p_rev, now()) on conflict (user_id) do nothing;
      if found then return; end if;
    end if;
    select p.rev = p_rev and p.meta = p_meta and p.records = p_records into v_same
      from public.profiles p where p.user_id = v_uid;
  end if;

  -- A response can be lost after commit. Identical retries are safe.
  if v_same is not true then raise exception 'save_conflict'; end if;
end $$;

revoke all on function public.push_save_checked(jsonb, jsonb, integer, integer) from public, anon;
grant execute on function public.push_save_checked(jsonb, jsonb, integer, integer) to authenticated;
-- Old clients have no base revision. Require the checked endpoint for writes.
revoke execute on function public.push_save(jsonb, jsonb, integer) from public, anon, authenticated;

commit;
