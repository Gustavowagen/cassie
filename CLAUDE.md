# OnlineCassie

Platform for creating and joining free play-money online casinos. Built with Vite + React + TypeScript + Supabase.

## Dev Commands

- `npm run dev` — start dev server (localhost:5173)
- `npm run build` — production build
- `npm run preview` — preview production build

## Supabase

- Project: online-cassie (`tvivhadsgtvfvxwpahef`)
- Region: eu-west-1
- URL: https://tvivhadsgtvfvxwpahef.supabase.co
- Migrations in `supabase/migrations/` — apply via Supabase MCP (`apply_migration`)

## Email Sending

Supabase flagged the project for a high bounce rate on transactional emails (Aug 2026). Until this is resolved, **do not trigger real emails to addresses that may not exist**: never sign up through the actual `auth.signUp` flow with made-up or typo'd addresses. Use direct DB inserts (see `@mock.cassie` seed users in migrations) for demo/test users instead — those never touch the mailer. Only use real inboxes (e.g. the test account below) for anything that must go through the real signup flow.

## Architecture

- **Auth**: Supabase Auth (email/password). Profile auto-created on signup via DB trigger.
- **State**: Zustand stores in `src/stores/` — `authStore` (session/user/profile), `casinoStore` (current casino, membership, games)
- **Routing**: React Router v6, all routes in `src/App.tsx`
- **DB access**: `src/lib/supabase.ts` singleton + hooks in `src/hooks/`
- **UI**: Hand-written shadcn-compatible components in `src/components/ui/` (no CLI dependency)

## Key Concepts

- **Casino slug**: URL-safe identifier derived from casino name at creation time. Used in routes `/casino/:slug` and `/casino/:slug/admin`.
- **join_casino RPC**: Call `supabase.rpc('join_casino', { p_casino_id })` — sets starting balance from casino settings automatically.
- **Balance**: Stored as integer chips in `casino_members.balance`. Use `formatChips()` from `src/lib/utils.ts` for display.
- **RLS**: Every table has Row Level Security. All access goes through the anon key; policies enforce per-user access.

## Database Schema

| Table | Purpose |
|---|---|
| `profiles` | Public user info (username, avatar). Auto-created on auth signup. |
| `casinos` | Casino metadata, owner, theme (jsonb), settings (jsonb) |
| `casino_members` | Join table: user ↔ casino with balance + role |
| `game_types` | Catalogue of available game types (slots, blackjack, etc.) |
| `casino_games` | Which games are enabled per casino |
| `transactions` | Balance change history per user per casino |
| `join_requests` | Requests to join a private club (pending / accepted / denied / cancelled). RPC-only. |

## Game Surfaces

Every game — quick or big — opens fullscreen on its own route, `/casino/:slug/play/:gameId`, handled by `src/pages/CasinoGame.tsx`. There is no game modal on the dashboard any more; `handlePlayGame` in `CasinoDashboard.tsx` just navigates. `:gameId` is the `casino_games` row id, not the game type, so two instances at different bet limits stay distinct. `onExit` navigates back to `/casino/:slug`, passing the game's `GAME_CATEGORY` as router state so the lobby reopens on that tab (Instant / Slots).

`GAME_CATEGORY` in `src/lib/lobby.ts` only decides which lobby tab a game is listed under:

- **Quick games** (`instant`: blackjack, roulette, dice, mines, slots, tumble, plinko, tug of war) — a panel of controls beside a board.
- **Big games** (`slots`: Gates of Olympus onward) — a game with its own painted scene, cabinet and feature rounds.

Adding a game to the play route means: add its `game_type_id` to `FULLSCREEN_GAME_IDS` and a render branch in `CasinoGame.tsx`, and give it a viewport-filling root (`w-full h-screen h-[var(--app-vvh,100dvh)]`), not modal sizing. `Layout.tsx` already renders the play route full-bleed.

A fullscreen game is mounted only once casino, game row and membership have all loaded — a game that seeds its balance from the prop once (as Olympus does) would otherwise start at 0 chips and refuse every bet.

## Special Features

Owner-configurable things that are not games live in `casinos.settings.specialFeatures`
(jsonb), edited under **Settings → Special Features**
(`src/components/settings/SpecialFeaturesPanel.tsx`).

- **Daily spin** — a free prize wheel behind a cooldown. Slices are entirely
  owner-defined (label, chip amount, weight, colour); a slice paying 0 chips is
  a "Nothing" and is an expected outcome, not an error.
- The wheel's validation, weighted pick and expected-value maths all live in
  `supabase/functions/daily-spin/engine.ts`, which is Deno-free and re-exported
  by `src/lib/dailySpin.ts`. The settings preview and the server therefore run
  the same code — never add a second copy of the odds maths on the client.
- `resolveDailySpin` is the authoritative gate and never throws: a malformed
  config degrades to the default wheel rather than breaking the lobby.
- The prize is picked in TypeScript but credited by `claim_daily_spin`
  (migration 052), which increments the balance under a row lock and writes the
  ledger row atomically. That RPC is revoked from `anon`/`authenticated` — only
  the edge function's service key may call it. Ledger rows use
  `game_type_id: null` so a spin stays out of per-game stats.
- Cooldown state is `casino_members.last_daily_spin_at`; there is no claims table.
- **Recent wins** — the lobby strip (`src/components/lobby/RecentWins.tsx`, titled
  "Biggest wins") shows real wins from the `get_recent_wins` RPC (migrations
  064-065): last month only, one row per player (their biggest win), sorted by
  amount, largest first. Polled every 20s
  since `transactions` RLS rules out realtime. Settings live in
  `specialFeatures.recentWins` (`enabled`, `minAmount`, `showDate`; resolved by
  `src/lib/recentWins.ts`, edited in `RecentWinsPanel.tsx`). The RPC reads the
  on/off switch and minimum itself, so they hold server-side. A win is a
  positive game ledger row (`game_type_id` set, no `admin_id`): net for
  synchronous games, gross payout for multi-step ones (Blackjack, Mines).
- **Leaderboard** — the lobby's Leaderboard promo card opens a ranking
  (`src/components/lobby/Leaderboard.tsx`) from the `get_leaderboard` RPC
  (migration 066). Settings live in `specialFeatures.leaderboard` (`enabled`,
  `title`, `subtitle`, `metric`: net_profit / biggest_win / win_count / balance,
  `period`: day / week / month / all as rolling windows, `size` 3-50,
  `excludeStaff`, `showMyRank`; resolved by `src/lib/leaderboard.ts`, edited in
  `LeaderboardPanel.tsx`). The RPC reads every setting except the card text
  itself, so they hold server-side. Staff = the owner plus admin/agent members.
  If both Daily spin and Leaderboard are off, the promo row is not rendered.

## Lobby Banners

The banner carousel at the top of the lobby (`src/components/lobby/FeaturedBanner.tsx`)
is configured under **Settings → Club Appearance → Lobby banners**
(`src/components/settings/LobbyBannersPanel.tsx`) and stored in
`casinos.settings.lobbyBanners` (`enabled`, `slides` (max 5), `intervalSec` 3-30).

- Admins only pick from bundled presets (`BANNER_PRESETS` in `src/lib/lobbyBanners.ts`,
  art in `public/banners/`) and may override a slide's label/headline (plain text,
  capped). Never add a free image URL or link field — the settings jsonb is
  writable by any club admin and shown to every member.
- `resolveLobbyBanners` is the gate for whatever is stored: drops unknown presets
  and keys, caps lengths and count, never throws. An absent config is the old
  behaviour (the Olympus banner alone).
- Each slide's **Play opens** picker lists every playable game in the club (any
  type) plus "No link". `gameId: null` = no button (image + text only); a game id
  = that game; absent = first playable table of the preset's own type.
  `slideLink` resolves this for both the lobby and the settings panel; a slide
  whose chosen game is gone falls back to its preset's type, and a game preset
  with nothing to open is hidden rather than shown with a dead button.

## Private Clubs

A club is Open or Private. Private means a user must type the club's join code and
send a request, which the owner or an admin accepts or denies. Migrations 060-062.

- `casinos.is_private` (default `false`, so existing clubs stay open) is written
  only through the `set_casino_privacy` RPC (owner/admin); a direct client write is
  refused by column privileges (see **Casino column lockdown** below). Edited under
  **Settings → General** (`src/components/settings/GeneralPanel.tsx`).
- **Casino column lockdown** (migration 071): the casinos update policy lets the
  owner and admins update the row, but column privileges limit what clients
  (`authenticated`) may write: `description`, `theme`, `settings`, `rules` on
  update, and `name`, `slug`, `description`, `owner_id`, `settings`, `theme`,
  `rules` on insert. `owner_id`, `member_count`, `join_code`, `is_private`,
  `is_active` etc. change only through SECURITY DEFINER RPCs/triggers
  (`transfer_casino_ownership`, `set_casino_privacy`, `casinos_member_count_sync`).
  Direct deletes are revoked too; use `delete_casino`. If a settings screen needs
  a new column, add it to the grant instead of widening the table privileges.
- `join_requests` is RPC-only: `request_to_join`, `cancel_join_request`,
  `accept_join_request`, `deny_join_request`, `list_join_requests`,
  `get_my_join_request`. Owners/admins get a select policy
  (for realtime) only; the client never writes to the table. Client access is
  `src/hooks/useJoinRequests.ts`.
- `join_casino` is the gate for open clubs and refuses private ones
  ("This club is private").
- **Never insert into `casino_members` from the client or rely on an insert
  policy.** Migration 062 dropped the `"Users can join casinos"` policy, so a
  direct insert fails RLS. Membership rows are created only by `join_casino`,
  `auto_join_owner` and `accept_join_request`.
- **Leaving, removing, deleting** (migration 067): membership rows are deleted
  only by `leave_casino` (not the owner), `remove_member` (owner: anyone but
  themselves; admins: members/agents, not admins) and `delete_casino` (owner,
  must type the club name; all child tables cascade). Removal is **not** a ban —
  the user can rejoin or send a new request immediately. Their balance at exit
  is parked in `former_members` (RLS on, no policies) and restored by
  `join_casino` / `accept_join_request` instead of the starting balance, so
  leave-and-rejoin is not a free refill. Members leave from the club info sheet
  (`src/components/lobby/ClubInfoModal.tsx`, opened from the club name);
  `useBalance` clears the membership live when the row is deleted.
- Non-members see `src/components/JoinGate.tsx` on a club page (code entry,
  pending state, cancel, declined line). Requests are resolved under
  **Members → Requests** (`src/components/members/JoinRequestsPanel.tsx`);
  `usePendingCount` in `CasinoDashboard.tsx` drives the dot on the Members nav
  item. Bell messages live in `src/lib/notifications.ts`; tiles show a `Private`
  badge (`CasinoTile.tsx`).
- The join code is not a secret: the `casinos` select policy is public and Browse
  searches by code. Admin approval is the only real gate for a private club —
  never treat the code as a security boundary.
- `settings.allowPublicJoin` is legacy and unused — do not read or write it.

## Adding a New Game

1. If needed, insert a new row into `game_types` (via migration).
2. Create `src/components/games/<GameName>.tsx` with the game UI.
3. Wire up the surface (see **Game Surfaces** above): add the game to `FULLSCREEN_GAME_IDS` and give it a render branch in `CasinoGame.tsx`.
4. Record every bet/win through the settle helpers in `supabase/functions/_shared/settle.ts` (migration 072), never by reading the balance and writing a new one back — two overlapping requests would overwrite each other (lost losses, double cash-outs). `settleGame` covers a synchronous round (stake + payout, one net ledger row); `startGameRound` / `settleRoundStep` cover multi-step rounds and advance the round row in the same transaction, only if it is still at the `version` read and not complete, so a repeated cash-out pays once. Each locks the member row, refuses a stake the balance doesn't cover, and writes balance + ledger together. Deploy with `../_shared/settle.ts` included. **Never grant a function that moves chips to `authenticated`/`anon`, and never let a function take the amount from the client** — the old `record_game_result` did both, and anyone could mint chips from the browser console. Balance-moving RPCs are called with the service key from an edge function, after it has decided the outcome itself. (`settle_game_result`, migration 070, still exists but no game uses it.)
   - **Rate limit**: the edge function must call `allowRequest(admin, user.id)` from `supabase/functions/_shared/rateLimit.ts` straight after the auth check and return 429 when it's false. The limit (10/s, 300/min) is per user across all games, backed by the service-only `hit_rate_limit` RPC (migration 069). Deploy with the shared file included as `../_shared/rateLimit.ts`.
5. Win/loss feedback: on a loss, show nothing (no banner, no modal, no loss text) — the UI just returns to a neutral state. On a win, play a winning animation/effect (e.g. particle burst, payout pop-in). See `src/components/games/Mines.tsx` or `Dice.tsx` for the pattern to follow.
6. Balance must update instantly, both serverside and frontend, the moment a bet is placed:
   - **Serverside**: deduct the bet from `casino_members.balance` in the same request/action that places the bet (see any edge function in `supabase/functions/`). If the round resolves synchronously (Dice, Roulette, Plinko), pass stake and payout to `settleGame` so the deduction and any payout land in one atomic update. If the round is multi-step (Mines, Blackjack), deduct the bet on the "start" step and credit any payout on the step that resolves it — never leave a bet un-deducted while a round is in progress.
   - **Frontend**: for a game whose outcome is already decided when the bet is placed but revealed through a suspense animation (Dice's slide, Roulette's wheel/ball, Plinko's drop), deduct the full bet from local balance the instant the bet is placed — unconditionally, before the animation resolves and before the server response even needs to be waited on. Never let the balance jump straight to its final win/loss value ahead of the animation; that spoils the outcome (e.g. seeing you won roulette before the ball lands). Only apply the server's authoritative post-round balance — which is what credits any payout — once the animation has actually finished (await the animation's own completion signal, e.g. `wheelRef.current.spinTo()`'s promise; where there's no such promise, gate it behind a timeout matching the CSS transition, e.g. Dice's `REVEAL_MS`). If the request itself fails, roll back the optimistic deduction. For multi-step games (Mines, Blackjack) where each step's own action *is* the reveal (no separate suspense animation on top), keep updating balance straight from the server response as before — deduct on the "start" step, credit on the step that resolves it.
7. **Fill sizing**: the game's surface and its main visual centerpiece (reels, wheel, board, cards) must grow on larger screens instead of sitting small with empty space around them.
   - The root is the viewport (`w-full h-screen h-[var(--app-vvh,100dvh)]` — the var keeps mobile browser chrome from cropping it), so there's nothing to size. Where a header sits above the scene, size the centerpiece in container-query units against the scene box rather than `vh`, so it can't run under the header — see `.oly-in-page .oly-machine`'s `11.4cqh` in `Olympus.tsx`, paired with `container-type: size` on `.oly-scene`.
   - The centerpiece's own scale (cell size, wheel diameter, card size, etc.) is a CSS `clamp(minPx, Nvw, maxPx)`, not a fixed px value or discrete breakpoint jump — so it grows continuously with viewport width up to a sensible cap, and floors at a usable minimum on mobile. See `--cell: clamp(64px, 6.5vw, 108px)` in `Slots.tsx`'s reel grid, or the wheel's `md:max-w-[clamp(320px,25vw,520px)]` in `Roulette.tsx` (that file's separate small-viewport/portrait sizing is intentional and shouldn't be folded into the same clamp).
   - Sanity-check at a small viewport (~375px) and a large one (~1920px) — both ends of the clamp should look right, not just the middle.
8. **Info button**: add a `GAME_INFO` entry for the game in `src/lib/gameInfo.ts` (title, description, and rules bullets sourced from the actual engine behavior — not guessed), then place `<GameInfoButton>` beside `<BackdropToggleButton>` in the game's header. Toggling it swaps the body content for `<GameInfoPanel>` (see `src/components/games/Mines.tsx` for the pattern); the header stays functional and no round state is lost.
   - **Admin-written text**: owners/admins can override a table's description and/or rules in the add/edit game dialog (`HowToPlayEditor.tsx`). It's per `casino_games` row, stored in `settings.howToPlay` (`{ description, rules }`, resolved and capped by `src/lib/howToPlay.ts`); a blank part falls back to the built-in text. `GameInfoPanel` applies it automatically through `HowToPlayContext`, provided once in `CasinoGame.tsx`, so a new game needs nothing extra as long as it renders `<GameInfoPanel>`. The lobby banner's "How it plays" button shows the same text for the slide's linked table.

## Security & Exploit Review

Treat exploit security as if this were a real-money casino. Chips are play money, but any way for a user to gain chips, see outcomes early, or break a game is a real bug. **Whenever anything new is built or changed (games, edge functions, RPCs, migrations, RLS policies, special features, settings), review it for leaks and exploits before calling it done**, and fix what you find instead of only noting it.

Check at least:

- **Trust nothing from the client**: bets, payouts, multipliers, odds, balances, game state and settings must be computed and validated server-side (edge function / RPC). Reject negative, zero, fractional, NaN, huge or out-of-limit amounts.
- **Outcome leaks**: no result, seed, mine layout, deck order or next card is sent to the client before it is revealed. Check network responses, not just the UI.
- **Balance integrity**: deductions and payouts are atomic (row lock / single update); balance can't go negative; no double-crediting through retries, replays, parallel requests or race conditions; a round can't be resolved twice or cashed out after it ended.
- **Access control**: RLS and RPC grants stop users reading or writing other users' data, other clubs' data, or calling service-only RPCs. Remember a scoped RPC doesn't help if the table's own RLS is permissive.
- **Abuse loops**: free-chip sources (daily spin, leave/rejoin, join requests, starting balance, refunds on abandoned rounds) can't be farmed or reset; rate limits apply.
- **Role escalation**: members can't act as admin/agent/owner, and admins can't exceed their limits.

Mention what was checked (and anything left open) when reporting the work.

## Test Account

A pre-seeded admin account exists for Playwright testing and UI verification:

- **Email**: `claudetest.cassie@gmail.com`
- **Password**: `ClaudeTest123!`
- **Nickname**: ClaudeTest
- **Role**: admin in all casinos, 1,000,000 chips starting balance

Use this account when you need to sign in via Playwright to verify UI changes. If the account is missing, re-create it: sign up with the credentials above, then run SQL to confirm the email (`UPDATE auth.users SET email_confirmed_at = now() WHERE email = 'claudetest.cassie@gmail.com'`) and grant admin access to all casinos.

## Error Handling & Monitoring

- `ErrorBoundary` (`src/components/ErrorBoundary.tsx`) is layered three deep: `root` (main.tsx, last resort), `route` (App.tsx, resets on pathname change) and `game:<type>` (CasinoGame.tsx, fallback offers "Back to lobby"). A crash in one game no longer blanks the app.
- Render crashes and uncaught window errors / unhandled rejections (`installGlobalErrorHandlers`) go to `reportError()` in `src/lib/errorReporting.ts`, which calls the `log_client_error` RPC (migration 068). It dedupes per session and the RPC truncates fields and rate-limits.
- `client_errors` has RLS on and no policies — clients can't read or write it directly. Check it from the SQL editor: `select created_at, source, message, url from client_errors order by created_at desc limit 50;`
- Errors you catch and handle yourself can still be reported with `reportError(err, "some:source")`.

## Mobile

The app is designed mobile-first (Tailwind responsive classes). Future Capacitor/React Native conversion: all business logic lives in hooks and stores, decoupled from the browser DOM.
