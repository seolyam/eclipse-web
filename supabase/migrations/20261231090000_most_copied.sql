-- The looks visitors copied most since the last weekly Discord post, for that post.
--
-- A copy keeps no date, on purpose: it is a fingerprint and nothing more. So the Monday run
-- leaves a mark instead, each look's total at that moment, and the week's copies are what
-- came since. Nothing new is kept about any visitor.
-- Purely additive, so the live code runs on it.

create table private.copy_marks (
  outfit_id uuid primary key references public.outfits (id) on delete cascade,
  copies integer not null
);
revoke all on private.copy_marks from public, anon, authenticated;

-- Counting starts now: earlier copies belong to no known week.
insert into private.copy_marks (outfit_id, copies)
  select id, copies from public.outfits where copies > 0;

-- The three most copied public looks since the mark, with whoever is credited for each.
-- Under three copies is one person's friends, not a favourite.
create function public.most_copied() returns table (outfit_id uuid, title text, author text, copies integer)
language sql stable security definer set search_path = '' as $$
  select o.id, o.title, coalesce(p.display_name, o.discord_name), o.copies - coalesce(m.copies, 0)
  from public.outfits o
  left join private.copy_marks m on m.outfit_id = o.id
  left join public.profiles p on p.id = o.author_id
  where not o.is_private and o.copies - coalesce(m.copies, 0) >= 3
  order by 4 desc, o.created_at desc, o.id
  limit 3;
$$;

-- Starts the next week's count.
create function public.mark_copies() returns void
language sql volatile security definer set search_path = '' as $$
  insert into private.copy_marks (outfit_id, copies)
    select id, copies from public.outfits where copies > 0
  on conflict (outfit_id) do update set copies = excluded.copies;
$$;

revoke execute on function public.most_copied(), public.mark_copies() from public, anon, authenticated;
grant execute on function public.most_copied(), public.mark_copies() to service_role;
