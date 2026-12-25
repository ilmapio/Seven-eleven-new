create function private.lucky_spin_free() returns integer[]
language plpgsql security definer set search_path to '' as $$
declare s integer[]; v_user uuid:=auth.uid();
begin
 if v_user is null then raise exception 'Login required'; end if;
 insert into public.lucky_daily_spins(user_id) values(v_user) on conflict do nothing returning symbols into s;
 if s is null then raise exception 'Giro giornaliero già utilizzato'; end if;
 return s;
end $$;
revoke all on function private.lucky_spin_free() from public,anon,authenticated;
grant execute on function private.lucky_spin_free() to authenticated;
create or replace function public.lucky_spin_free() returns integer[] language sql security invoker set search_path to '' as $$ select private.lucky_spin_free() $$;
revoke all on function public.lucky_spin_free() from public,anon,authenticated;
grant execute on function public.lucky_spin_free() to authenticated;
revoke insert on public.lucky_daily_spins from public,anon,authenticated;
revoke insert(user_id,spin_day,symbols) on public.lucky_daily_spins from public,anon,authenticated;