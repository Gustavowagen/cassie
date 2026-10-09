-- Private admin notes on casino members, up to 200 characters each.
-- Kept out of casino_members on purpose: every member can read that table's
-- rows (migration 046), so a note stored there would be visible to the player
-- it's about. Only the casino's owner and admins can read or write these.
create table if not exists public.member_notes (
  casino_id uuid not null references public.casinos(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  note text not null check (char_length(note) between 1 and 200),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (casino_id, user_id)
);

alter table public.member_notes enable row level security;

create policy "Owner and admins can read member notes"
on public.member_notes for select
using (public.is_casino_owner_or_admin(casino_id));

create policy "Owner and admins can add member notes"
on public.member_notes for insert
with check (public.is_casino_owner_or_admin(casino_id));

create policy "Owner and admins can edit member notes"
on public.member_notes for update
using (public.is_casino_owner_or_admin(casino_id))
with check (public.is_casino_owner_or_admin(casino_id));

create policy "Owner and admins can delete member notes"
on public.member_notes for delete
using (public.is_casino_owner_or_admin(casino_id));
