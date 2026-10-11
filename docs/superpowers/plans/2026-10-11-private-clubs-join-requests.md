# Private Clubs and Join Requests Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a club's owner/admins mark it Private so that joining requires the join code plus admin approval, with requests surfaced in the bell and a Members → Requests subtab.

**Architecture:** A `casinos.is_private` column and a `join_requests` table, written only through security-definer RPCs that mirror the existing `chip_requests` pattern (migration 051). `join_casino` becomes the server-side gate. The client adds one hook, two panels, and small edits to the dashboard, notifications text and the Browse tile.

**Tech Stack:** Supabase Postgres (plpgsql RPCs, RLS, realtime), React 18 + TypeScript, Zustand, Tailwind, Vitest.

**Spec:** `docs/superpowers/specs/2026-10-11-private-clubs-join-requests-design.md`

## Global Constraints

- Existing clubs stay open: `is_private` defaults to `false`.
- Only the owner or an admin (`public.is_casino_owner_or_admin`) may change privacy or list/accept/deny requests. Agents may not.
- `settings.allowPublicJoin` is left untouched and unused.
- No `alert()` in the new flows; errors render inline next to the control.
- Never create users through `auth.signUp` with made-up addresses (project bounce-rate rule in `CLAUDE.md`). SQL checks run inside a transaction that is rolled back, impersonating existing users.
- The migration is applied to the live Supabase project (`tvivhadsgtvfvxwpahef`) only after the user confirms.
- **Do not commit** unless the user asks: the working tree on `main` already holds unrelated uncommitted changes, including to `src/pages/CasinoDashboard.tsx`. Each task ends at "tests/build pass" instead of a commit.
- Exact user-facing copy:
  - Bell: `<name> asked to join` (fallback name `Someone`), `Your request to join was accepted`, `Your request to join was declined`.
  - Club page: button `Request to join`, pending text `Request pending — an admin needs to accept you`, button `Cancel request`, declined line `Your request was declined`.
  - Subtabs: `Members`, `Requests`. Tile badge: `Private`.

## Review Focus

1. **Join code typed in lower case or with surrounding spaces** → accepted; the comparison is `upper(trim(p_code)) = join_code`. (Task 1 check 5.)
2. **Two admins resolve the same request at once** → the second gets `Request already resolved`, the panel shows it and refetches. (Task 1 check 9; Task 6 step 3.)
3. **A join notification rendered by the chip-amount formatter** → must never read `NaN`/`undefined chips`. (Task 2 tests.)
4. **A notification type the client does not know** (migration deployed before the new bundle, or a future type) → renders `New notification`, not a blank row. (Task 2 tests.)
5. **Club switched to Open while a non-member still has the request form on screen** → `request_to_join` raises `This club is open — join directly`; the page refetches the casino and shows the normal Join button. (Task 1 check 10; Task 5 step 1.)

---

### Task 1: Migration `060_join_requests.sql`

**Files:**
- Create: `supabase/migrations/060_join_requests.sql`

**Interfaces:**
- Consumes: `public.is_casino_owner_or_admin(uuid)` (migration 043), `public.notifications` (051), current `join_casino` body (032).
- Produces (all `language plpgsql security definer`, each raising `Not authenticated` when `auth.uid()` is null):
  - `set_casino_privacy(p_casino_id uuid, p_is_private boolean) returns void` — raises `Only the casino creator or an admin can change this setting`.
  - `join_casino(p_casino_id uuid) returns public.casino_members` — as today, plus raises `This club is private` when `is_private`; after inserting, sets the caller's pending `join_requests` row for that casino to `accepted` (`resolved_at = now()`, `resolved_by` null).
  - `request_to_join(p_casino_id uuid, p_code text) returns public.join_requests` — raises, in this order: `Casino not found or inactive`; `This club is open — join directly`; `You are already a member`; `Wrong club code`.
  - `cancel_join_request(p_request_id uuid) returns void` — sets status `cancelled`; raises `No pending request to cancel`.
  - `accept_join_request(p_request_id uuid) returns void` — raises `Request not found`, `Request already resolved`, `Only the casino creator or an admin can resolve join requests`.
  - `deny_join_request(p_request_id uuid) returns void` — same three errors.
  - `list_join_requests(p_casino_id uuid) returns table (id uuid, user_id uuid, username text, created_at timestamptz)` — pending only, oldest first, empty for non-admins.
  - `get_my_join_request(p_casino_id uuid) returns table (id uuid, status text, created_at timestamptz)` — caller's newest request, 0 or 1 row.

- [ ] **Step 1: Write the migration**

Schema, per the spec's "Schema" section:
- `alter table public.casinos add column is_private boolean not null default false;`
- `public.join_requests` with status check `('pending','accepted','denied','cancelled')` and unique index `join_requests_one_pending_per_user on (casino_id, user_id) where status = 'pending'`.
- RLS enabled; one policy `"Owners and admins can read their casino's join requests"` for select to `authenticated` using `public.is_casino_owner_or_admin(casino_id)`.
- `alter publication supabase_realtime add table public.join_requests;`
- Drop and recreate the `notifications.type` check to add `join_request_created`, `join_request_accepted`, `join_request_denied`. Look up the constraint's real name first (`select conname from pg_constraint where conrelid = 'public.notifications'::regclass and contype = 'c'`); do not assume `notifications_type_check`.

Function notes the signatures do not settle:
- `request_to_join` notifies the same recipient set as `request_chips` (admins ∪ owner, excluding the caller), payload `jsonb_build_object('request_id', id, 'requester_username', username)`.
- `accept_join_request` locks the request `for update`, inserts into `casino_members (casino_id, user_id, balance)` with `(settings->>'startingBalance')::numeric(16,4)` using `on conflict do nothing` against the table's existing unique `(casino_id, user_id)` key (confirm the key exists in migration 003 before relying on it; otherwise guard with `if not exists`), then writes the `join_request_accepted` notification with payload `{request_id}`.
- `deny_join_request` writes `join_request_denied` with payload `{request_id}`.

- [ ] **Step 2: Ask the user to confirm applying it, then apply**

Apply with the Supabase MCP `apply_migration` (name `060_join_requests`). Expected: success, and `select is_private from casinos limit 1` returns `false`.

- [ ] **Step 3: Run the SQL checks**

One `execute_sql` script wrapped in `begin; … rollback;`. Pick three existing users from `casino_members`/`profiles` for one existing casino C: its owner **O**, a plain member **M**, and a user **U** who is not a member of C. Impersonate with `set local role authenticated; select set_config('request.jwt.claims', json_build_object('sub', '<uuid>')::text, true);`. Collect pass/fail rows into a temp table and select it at the end. Checks, in order:

| # | As | Call | Expected |
|---|---|---|---|
| 1 | M | `set_casino_privacy(C, true)` | raises `Only the casino creator or an admin…` |
| 2 | O | `set_casino_privacy(C, true)` | `is_private = true` |
| 3 | U | `join_casino(C)` | raises `This club is private` |
| 4 | U | `request_to_join(C, 'WRONG1')` | raises `Wrong club code` |
| 5 | U | `request_to_join(C, '  ' \|\| lower(join_code) \|\| ' ')` | one pending row; one `join_request_created` notification for O |
| 6 | U | `request_to_join(C, join_code)` again | unique violation `23505` |
| 7 | M | `request_to_join(C, join_code)` | raises `You are already a member` |
| 8 | M | `list_join_requests(C)` / `accept_join_request(id)` | 0 rows / raises `Only the casino creator or an admin can resolve…` |
| 9 | O | `accept_join_request(id)` then again | U is a member with balance = `startingBalance`; request `accepted`; `join_request_accepted` notification for U; second call raises `Request already resolved` |
| 10 | O | `set_casino_privacy(C, false)`, then a fresh non-member `request_to_join` | raises `This club is open — join directly` |
| 11 | — | deny path on a second request (set private again, new requester or U after deleting the membership inside the transaction) | status `denied`, `join_request_denied` notification, `get_my_join_request` returns `denied`; a new `request_to_join` then succeeds |
| 12 | requester | `cancel_join_request(id)` | status `cancelled`, no notification written |

Expected: every row passes; after `rollback`, `select count(*) from join_requests` is 0.

- [ ] **Step 4: Run the security advisor**

Supabase MCP `get_advisors` (security). Expected: no new findings naming `join_requests` or the new functions.

---

### Task 2: Types and notification messages

**Files:**
- Modify: `src/types/index.ts` (`Casino`, `NotificationType`, `AppNotification`; add join-request types next to `ChipRequest`)
- Modify: `src/lib/notifications.ts`
- Test: `src/lib/notifications.test.ts`

**Interfaces:**
- Produces:
  - `Casino.is_private: boolean`
  - `type JoinRequestStatus = "pending" | "accepted" | "denied" | "cancelled"`
  - `interface JoinRequest { id: string; user_id: string; username: string | null; created_at: string }`
  - `interface MyJoinRequest { id: string; status: JoinRequestStatus; created_at: string }`
  - `NotificationType` gains `"join_request_created" | "join_request_accepted" | "join_request_denied"`
  - `AppNotification.payload: { request_id: string; amount?: number; requester_username?: string }`
  - `notificationMessage(n: { type: NotificationType | string; payload: AppNotification["payload"] }): string` — always returns a non-empty string.

- [ ] **Step 1: Add the failing tests** to `src/lib/notifications.test.ts`

```ts
it("formats a join request for an admin", () => {
  expect(
    notificationMessage({ type: "join_request_created", payload: { request_id: "j1", requester_username: "nora" } })
  ).toBe("nora asked to join");
});

it("falls back to 'Someone' when the join requester has no username", () => {
  expect(notificationMessage({ type: "join_request_created", payload: { request_id: "j1" } })).toBe(
    "Someone asked to join"
  );
});

it("formats join accepted and declined for the requester", () => {
  expect(notificationMessage({ type: "join_request_accepted", payload: { request_id: "j1" } })).toBe(
    "Your request to join was accepted"
  );
  expect(notificationMessage({ type: "join_request_denied", payload: { request_id: "j1" } })).toBe(
    "Your request to join was declined"
  );
});

it("never mentions chips in a join notification", () => {
  for (const type of ["join_request_created", "join_request_accepted", "join_request_denied"] as const) {
    expect(notificationMessage({ type, payload: { request_id: "j1" } })).not.toMatch(/chips|NaN|undefined/);
  }
});

it("falls back to a generic line for an unknown type", () => {
  expect(notificationMessage({ type: "something_new", payload: { request_id: "x" } })).toBe("New notification");
});
```

- [ ] **Step 2: Run** `npx vitest run src/lib/notifications.test.ts` — expected: the five new tests fail (type errors or wrong strings); the four existing tests still pass.

- [ ] **Step 3: Update the types and `notificationMessage`**

Format the chip amount inside the three chip cases only (`n.payload.amount ?? 0`); add the three join cases and a `default` returning `"New notification"`.

- [ ] **Step 4: Run** `npx vitest run src/lib/notifications.test.ts` — expected: 9 passed.

---

### Task 3: `useJoinRequests` hook

**Files:**
- Create: `src/hooks/useJoinRequests.ts`

**Interfaces:**
- Consumes: Task 1 RPCs, Task 2 types.
- Produces `useJoinRequests()` returning:
  - `setCasinoPrivacy(casinoId: string, isPrivate: boolean): Promise<void>`
  - `requestToJoin(casinoId: string, code: string): Promise<void>` — maps Postgres error code `23505` to `new Error("You already have a pending request")`
  - `cancelJoinRequest(requestId: string): Promise<void>`
  - `acceptJoinRequest(requestId: string): Promise<void>`
  - `denyJoinRequest(requestId: string): Promise<void>`
  - `listJoinRequests(casinoId: string): Promise<JoinRequest[]>`
  - `getMyJoinRequest(casinoId: string): Promise<MyJoinRequest | null>` — first row of the RPC result or `null`

- [ ] **Step 1: Write the hook**, same shape and error style as `src/hooks/useChipRequests.ts` (throw the Supabase error; no state inside the hook).
- [ ] **Step 2: Run** `npx tsc -b` — expected: no errors.

---

### Task 4: Settings → General

**Files:**
- Create: `src/components/settings/GeneralPanel.tsx`
- Modify: `src/pages/CasinoDashboard.tsx` (`SettingsTab`: view union, menu, render branch)

**Interfaces:**
- Consumes: `useJoinRequests().setCasinoPrivacy`, `Casino.is_private`.
- Produces: `GeneralPanel({ casino, onSaved }: { casino: Casino; onSaved: (isPrivate: boolean) => void })`.

- [ ] **Step 1: Build `GeneralPanel`**

Heading `General`. One setting, `Club access`, as two selectable cards (radio semantics: `role="radiogroup"`, `aria-checked`):
- **Open** — `Anyone can join instantly.`
- **Private** — `People enter the club code and an admin approves them.`

Selecting a card saves immediately through `setCasinoPrivacy`; while saving both cards are disabled; on failure the selection reverts and the error message shows under the cards; on success call `onSaved`. Card styling follows the settings menu cards in `SettingsTab` (`rounded-xl border border-border bg-card p-4`), selected state `border-primary`.

- [ ] **Step 2: Wire it into `SettingsTab`**

- View union becomes `"menu" | "general" | "games" | "appearance" | "special"`.
- Add a **General** menu card as the *first* card: icon `SlidersHorizontal` (lucide), text `Private or open club.`
- Render `<GeneralPanel casino={casino} onSaved={(is_private) => setCasino({ ...casino, is_private })} />` for `view === "general"`.

- [ ] **Step 3: Verify** `npx tsc -b` passes. Then in the dev server, signed in as ClaudeTest (admin, not owner) on any casino: switch to Private, reload, the choice persists. This proves the RPC path works for an admin, which a direct table update would not.

---

### Task 5: Club page join gate and Browse badge

**Files:**
- Create: `src/components/JoinGate.tsx`
- Modify: `src/pages/CasinoDashboard.tsx` (the "Logged in, not a member" block and `handleJoin`)
- Modify: `src/components/CasinoTile.tsx`

**Interfaces:**
- Consumes: `useJoinRequests()` (`requestToJoin`, `cancelJoinRequest`, `getMyJoinRequest`), `useCasino().joinCasino`, `useCasino().getCasinoBySlug`, `useCasinoStore().setMembership` / `setCasino`.
- Produces: `JoinGate({ casino, onJoined, onCasinoChanged }: { casino: Casino; onJoined: (member: CasinoMember) => void; onCasinoChanged: () => void })`.

- [ ] **Step 1: Build `JoinGate`** (replaces the body of the non-member card; keep the card's existing wrapper classes)

States:
- `casino.is_private === false` → the existing button, text unchanged: `Join Casino (<startingBalance> starting chips)`. On click `joinCasino`, then `onJoined(row)`. Errors inline, not `alert()`.
- Private, no pending request → a code `Input` (`maxLength={6}`, upper-cased as typed, `autoCapitalize="characters"`) and `Request to join`, disabled while the code is empty or the call is in flight. If the latest request's status is `denied`, show `Your request was declined` above the form.
- Private, pending → `Request pending — an admin needs to accept you` and `Cancel request`.

Behaviour:
- On mount and whenever `casino.id` changes, load `getMyJoinRequest`.
- While pending, re-check every 20 s and on `visibilitychange` → visible. When the status becomes `accepted`, fetch the caller's `casino_members` row and call `onJoined`. (`useBalance` only listens for UPDATE events, so a new membership never arrives on its own.)
- If `requestToJoin` fails with a message containing `club is open`, call `onCasinoChanged()` so the parent refetches the casino and this component re-renders as the open variant. Show every other error inline.

- [ ] **Step 2: Use it in `CasinoDashboard`**

Replace the non-member block's contents with `<JoinGate casino={currentCasino} onJoined={setMembership} onCasinoChanged={() => getCasinoBySlug(currentCasino.slug).then((c) => c && setCasino(c))} />` and delete `handleJoin`. Check that `setCasino` does not clear `membership` in `src/stores/casinoStore.ts`; if it does, call `onJoined` after it.

- [ ] **Step 3: Add the tile badge**

In `CasinoTile`, when `casino.is_private`, render a `Private` pill with a `Lock` icon at top-left of the art area, using the same classes as the existing `Joined` pill (which stays top-right).

- [ ] **Step 4: Verify** `npx tsc -b` passes. Manual check in Task 7.

---

### Task 6: Members subtabs, Requests panel, pending dot

**Files:**
- Create: `src/components/members/JoinRequestsPanel.tsx`
- Modify: `src/pages/CasinoDashboard.tsx` (members render branch, pending-count effect, `CasinoBottomNav`, `TabIcon`)

**Interfaces:**
- Consumes: `useJoinRequests()` (`listJoinRequests`, `acceptJoinRequest`, `denyJoinRequest`), `JoinRequest`.
- Produces: `JoinRequestsPanel({ casinoId, onCountChange, onAccepted }: { casinoId: string; onCountChange: (count: number) => void; onAccepted: () => void })`.

- [ ] **Step 1: Build `JoinRequestsPanel`**

Loads its own list. Empty state: `No pending requests.` Each row: avatar (`avatarGradient` / `initialsOf`, as in `MembersTab`), username (fallback `Unknown`), request date, `Accept` (primary) and `Deny` (outline) buttons, both disabled while that row is in flight. Container uses the same glass card classes as the members table. After any action, success or failure, refetch the list and call `onCountChange(list.length)`; on a successful accept also call `onAccepted()`. A failure shows its message above the list (this is where `Request already resolved` appears).

- [ ] **Step 2: Track the pending count in `CasinoDashboard`**

Add `pendingJoinCount` state and an effect that is a copy of the chip-request one (lines 98-131) with `listJoinRequests`, channel name `join-requests-${casinoId}` and table `join_requests`. Extract the shared mechanics into one local helper used by both effects rather than duplicating the block:

```ts
function usePendingCount(enabled: boolean, casinoId: string | undefined, table: string, load: (id: string) => Promise<unknown[]>): [number, (n: number) => void]
```

- [ ] **Step 3: Add the subtabs**

- New state `membersView: "members" | "requests"`, default `"members"`.
- `showRequests = canManageMembers && (currentCasino.is_private || pendingJoinCount > 0)`. If `showRequests` turns false while `membersView === "requests"`, fall back to `"members"`.
- For owner/admins, render a subtab strip above the content with the underline style `StatsTab` uses for its game tabs: `Members`, and `Requests` only when `showRequests`, with the count in a small pill when `> 0`. Agents get no strip and see the list exactly as today.
- `membersView === "requests"` renders `<JoinRequestsPanel casinoId onCountChange={setPendingJoinCount} onAccepted={…} />`, where `onAccepted` refetches members (`getCasinoMembers`) and the casino (`getCasinoBySlug` → `setCasino`) so `member_count` is right.

- [ ] **Step 4: Nav dot**

`badges` becomes `{ trades: …, members: canManageMembers && pendingJoinCount > 0 }`. `TabIcon`'s fixed `aria-label="Pending chip requests"` becomes a prop: `Pending chip requests` for trades, `Pending join requests` for members.

- [ ] **Step 5: Verify** `npx tsc -b` and `npm test` pass.

---

### Task 7: Docs and end-to-end verification

**Files:**
- Modify: `CLAUDE.md`

- [ ] **Step 1: Add a "Private Clubs" section to `CLAUDE.md`** after "Special Features", covering: `casinos.is_private` (written only by `set_casino_privacy`, never through a direct update or `settings`); `join_requests` is RPC-only; `join_casino` is the gate and refuses private clubs; requests are resolved under Members → Requests; `settings.allowPublicJoin` is legacy and unused. Add `join_requests` to the Database Schema table.

- [ ] **Step 2: Run** `npm run build` and `npm test` — expected: both succeed.

- [ ] **Step 3: Browser check with Playwright** (`npm run dev`, ClaudeTest account), at 375px and 1920px:

1. Settings → General is the first card; switching to Private persists across reload.
2. Members shows `Members` and `Requests` subtabs; the Members list is unchanged.
3. Create a pending request without a signup: with `execute_sql`, insert a `join_requests` row for an existing user who is not a member of the test casino, plus the matching `join_request_created` notification for ClaudeTest. Expected: red dot on the Members nav item, count on `Requests`, bell shows `<name> asked to join` (bell is desktop-only).
4. Accept → the user appears in Members with the starting balance, the dot clears. Repeat with Deny → the row disappears and no member is added.
5. Browse shows the `Private` badge on that casino's tile.
6. Non-member view: ClaudeTest is a member of every casino, so check `JoinGate` by temporarily deleting ClaudeTest's membership of one test casino with SQL, walking through wrong code → error, right code → pending → cancel, then restoring the membership row (admin role, 1,000,000 chips).
7. Set the test casino back to Open and delete the test `join_requests`/`notifications` rows created in steps 3-6.

Expected: every step behaves as described; no console errors.
