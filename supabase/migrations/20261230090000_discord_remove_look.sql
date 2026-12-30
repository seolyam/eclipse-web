-- Removing a look the bot added from the Discord showcase, from the button under its first
-- reply. The look's own player may, by the Discord account the look is kept with, and so may
-- whoever moderates that channel, which the site's server reads from the click Discord signed.
-- It reaches only looks that came from the showcase, never one published on the site. Only
-- the site's server calls it, with the secret key. Purely additive.

-- Returns the screenshots to remove from storage, or null when the look is already gone.
create function public.discord_remove_look(player text, target uuid, moderates boolean) returns text[]
language plpgsql security definer set search_path = '' as $$
declare
  poster text;
  shots text[];
begin
  select d.discord_id into poster from public.discord_looks d where d.outfit_id = target;
  if poster is null then
    return null;
  end if;
  if poster is distinct from player and moderates is not true then
    raise exception 'only its player or a moderator' using errcode = '42501';
  end if;
  delete from public.outfits where id = target returning gallery into shots;
  return shots;
end;
$$;

revoke execute on function public.discord_remove_look(text, uuid, boolean) from public, anon, authenticated;
grant execute on function public.discord_remove_look(text, uuid, boolean) to service_role;
