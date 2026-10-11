# Private clubs and join requests — design

Date: 2026-10-11

## Goal

Let a club's owner or admins choose whether the club is **Open** or **Private**.

- **Open**: any signed-in user can join instantly (today's behaviour).
- **Private**: a user types the club's join code and sends a request. They
  become a member only when the owner or an admin accepts it.

Admins are told about new requests through the bell inbox, and resolve them
from a new **Requests** subtab under Members.

## Decisions made with the user

| Question | Decision |
|---|---|
| How is a private club found? | It stays listed in Browse with a Private badge. The code is typed on the club page, and the server rejects a wrong code. |
| Who can switch Private / Open? | Owner and admins. |
| Existing clubs | Stay open. |

## Current state

- `join_casino(p_casino_id)` (latest definition in migration 032) inserts a
  membership for any active casino. Nothing restricts it.
- `casinos` update RLS (migration 002) allows the owner only. Admins can open
  the Settings tab but cannot write to the casino row directly.
- `chip_requests` + `notifications` (migrations 051, 052, 055) already
  implement "member asks, admin resolves, both sides get notified" with
  security-definer RPCs. This feature mirrors that pattern.
- `settings.allowPublicJoin` is written at casino creation and read nowhere.
  It is left untouched and unused.

## Database — migration `060_join_requests.sql`

### Schema

- `casinos.is_private boolean not null default false`.
- `join_requests`:
  - `id uuid pk`, `casino_id` → `casinos` (cascade), `user_id` → `auth.users`
    (cascade), `status text` in (`pending`, `accepted`, `denied`, `cancelled`) default
    `pending`, `resolved_by` → `auth.users` (set null), `resolved_at`,
    `created_at`.
  - Partial unique index on `(casino_id, user_id) where status = 'pending'`.
  - RLS enabled. One select policy for owner/admins
    (`is_casino_owner_or_admin(casino_id)`), covering resolved rows too, so
    realtime delivers both the insert and the resolving update (same reasoning
    as migration 055). Every write goes through RPCs.
  - Added to the `supabase_realtime` publication.
- `notifications.type` check constraint extended with `join_request_created`,
  `join_request_accepted`, `join_request_denied`.

### Why a column, not `settings`

The settings screens save the whole `settings` jsonb from the browser's copy
of the casino. A stale tab would silently revert a privacy change. A column
written only by an RPC cannot be clobbered that way, and it is cheap to check
inside SQL functions.

### RPCs (all `security definer`)

| Function | Caller | Behaviour |
|---|---|---|
| `set_casino_privacy(p_casino_id, p_is_private)` | owner/admin | Updates `casinos.is_private`. Raises otherwise. |
| `join_casino(p_casino_id)` (replaced) | any user | Raises `This club is private` when `is_private`. On success, marks the caller's pending request for that casino (if any) as `accepted`. |
| `request_to_join(p_casino_id, p_code)` | any signed-in user | Raises if the casino is missing/inactive, not private, the caller is already a member, or `upper(trim(p_code))` does not match `join_code`. Inserts a pending request and a `join_request_created` notification for the owner and every admin, payload `{ request_id, requester_username }`. Returns the request. |
| `cancel_join_request(p_request_id)` | requester | Marks own pending request `cancelled` (not `denied`, so the club page does not tell the user they were declined). No notification. |
| `accept_join_request(p_request_id)` | owner/admin | Locks the request, requires `pending`, inserts the `casino_members` row with the casino's `startingBalance` (skipped if the user is already a member), marks the request `accepted`, writes a `join_request_accepted` notification for the requester. |
| `deny_join_request(p_request_id)` | owner/admin | Locks the request, requires `pending`, marks it `denied`, writes a `join_request_denied` notification for the requester. |
| `list_join_requests(p_casino_id)` | owner/admin | Pending requests with `id, user_id, username, created_at`, oldest first. Empty for anyone else. |
| `get_my_join_request(p_casino_id)` | any signed-in user | The caller's most recent request for that casino (`id, status, created_at`), or null. |

A duplicate pending request hits the unique index (`23505`); the hook turns
that into "You already have a pending request", as `useChipRequests` does.

## Behaviour rules

- **Denied**: the user may request again.
- **Private → Open with requests pending**: requests stay pending and are not
  auto-accepted. Those users can now join directly, which closes their
  request. The Requests subtab stays visible while the list is non-empty.
- **Open → Private**: existing members are unaffected.
- **Requester feedback**: the bell is inside the club lobby, which a
  non-member cannot open. Acceptance appears in their bell once they are in.
  A denial is shown on the club page ("Your request was declined") from
  `get_my_join_request`.
- **Agents** cannot see or resolve join requests.
- **Bell on phones**: unchanged (hidden below `lg`). The Members-tab dot
  covers phone admins.

## Frontend

### Types (`src/types/index.ts`)

- `Casino.is_private: boolean`.
- `JoinRequest { id, user_id, username, created_at }`.
- `AppNotification["type"]` gains the three join types.

### `src/hooks/useJoinRequests.ts` (new)

`requestToJoin`, `cancelJoinRequest`, `acceptJoinRequest`, `denyJoinRequest`,
`listJoinRequests`, `getMyJoinRequest`, `setCasinoPrivacy` — thin RPC wrappers
in the style of `useChipRequests`.

### `src/lib/notifications.ts`

Add the three cases. The current function formats `payload.amount` before the
switch; move that into the chip cases so join notifications, which carry no
amount, do not format `undefined`.

- `join_request_created` → `"<name> asked to join"` (falls back to "Someone").
- `join_request_accepted` → `"Your request to join was accepted"`.
- `join_request_denied` → `"Your request to join was declined"`.

### Settings → General (`src/components/settings/GeneralPanel.tsx`, new)

`SettingsTab` gets a fourth view, `"general"`, listed first in the menu. The
panel shows a two-option Private / Open choice with a one-line explanation of
each, saves through `setCasinoPrivacy`, and reports the new value up so the
store's casino stays in step.

### Members tab

`MembersTab` gains a subtab strip (same underline style as `StatsTab`):

- **Members** — the existing table, unchanged.
- **Requests** — shown when `canManageMembers` and (`is_private` or there are
  pending requests). Renders
  `src/components/members/JoinRequestsPanel.tsx` (new): a list of avatar,
  username, request date, and Accept / Deny buttons. Accepting refreshes the
  member list and the casino's member count.

### Pending count and nav dot

`CasinoDashboard` tracks a pending join-request count for owner/admins the
same way it tracks chip requests (initial fetch, realtime on `join_requests`,
slow poll, refresh on tab focus). It drives a dot on the Members bottom-nav
item and a count on the Requests subtab. `TabIcon`'s hard-coded
"Pending chip requests" aria-label becomes a per-tab label.

### Club page, signed-in non-member (`CasinoDashboard`)

- Open: the existing Join button.
- Private, no pending request: a join-code input and **Request to join**.
  Errors (wrong code, etc.) are shown inline. If the last request was denied,
  a "Your request was declined" line appears above the form.
- Private, request pending: "Request pending — an admin needs to accept you"
  with a **Cancel request** button.

### Browse (`src/components/CasinoTile.tsx`)

A small **Private** badge on private clubs.

### Docs

A short "Private clubs" section in `CLAUDE.md` covering the column, the RPCs,
and the rule that `join_casino` is the gate.

## Error handling

- All RPC failures surface the Postgres message inline next to the control
  that triggered them; no `alert()` for the new flows.
- Accept/Deny on a request another admin already resolved raises
  "Request already resolved"; the panel shows it and refetches the list.

## Testing

- Unit: `notifications.test.ts` cases for the three new types, plus a check
  that the chip cases are unchanged.
- SQL checks against the RPCs: wrong code rejected; already-member rejected;
  open club rejects `request_to_join`; private club rejects `join_casino`;
  non-admin cannot accept, deny, list or change privacy; accept creates the
  member with the starting balance; duplicate pending request rejected.
- Playwright with the ClaudeTest account at 375px and 1920px: General panel,
  Members subtabs, Accept and Deny, bell message, nav dot. The requesting
  user is a DB-seeded `@mock.cassie` user (no real email is sent).
- `npm run build` passes.

## Out of scope

- Hiding private clubs from Browse.
- Showing the bell on phones.
- Letting admins save the other Settings screens (the owner-only RLS on
  `casinos` is pre-existing and untouched, apart from the new privacy RPC).
- Invites, request messages, or banning users from re-requesting.
