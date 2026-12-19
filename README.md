# MEGA BOOK

MEGA BOOK is a cricket exchange and match-management web application: a
mobile-first user panel (matches, BACK/LAY markets and session runs lines, wallet,
withdrawals, notifications) plus a full admin panel (users, wallets, matches,
markets, ratios, settlement, withdrawals, transactions, logs, settings).

## Important: payments and licensing

- **Withdrawals are an approval workflow only.** Approving a withdrawal marks
  it `APPROVED` with payout pending; no money moves until a verified payment
  provider is integrated and connected to the approval step. The app never
  claims a transfer has been completed.
- Wallet credits are ledger entries managed by the admin. There is no payment
  gateway integration in this codebase.
- **Operate this only where you hold the required licence and where offering
  this kind of service is lawful.** Getting licensed, integrating a compliant
  payment provider, KYC/AML processes, and tax handling are the operator's
  responsibility and are not provided by this code.

## Architecture

Single deployable Node.js application:

- **Frontend:** React + Vite + Tailwind CSS (`src/`, built to `dist/`).
- **Backend:** Express (`server/`) serving the JSON API, Server-Sent Events,
  and the built frontend in production.
- **Database:** SQLite via Node's built-in `node:sqlite` (no native modules to
  compile). WAL mode, foreign keys on, one file on disk.
- **Money:** all amounts are stored as integer **paise** (100 paise = ₹1 =
  1 PTS). Ratios are decimal numbers.
- **Auth:** scrypt-hashed passwords, server-side sessions (only the SHA-256
  hash of the session token is stored), HTTP-only `SameSite=Lax` cookie,
  double-submit CSRF tokens on every mutating API call, login rate limiting,
  and security headers (CSP, `X-Frame-Options: DENY`, etc.).
- **Live updates:** `GET /api/events` (SSE). Public events (`matches`,
  `announcement`, `settings`) go to everyone; `wallet`, `withdrawal`, and
  notification events go only to the affected user and admins. The frontend
  refetches on events.
- **Ledger:** every balance change writes a `transactions` row with the
  resulting balance (`CREDIT`, `DEBIT`, `BET`, `SETTLEMENT`, `WITHDRAWAL`,
  `REFUND`, `ADJUSTMENT`). Balances only change through the ledger, inside
  atomic database transactions.

### Odds model

Ratios are decimal and always greater than 1.00.

| Side | Liability (deducted at placement) | Profit if PASS |
| --- | --- | --- |
| BACK | stake | stake × (ratio − 1) |
| LAY | stake × (ratio − 1) | stake |

The liability is deducted atomically when the bet is placed. On settlement,
PASS credits liability + profit and FAIL credits 0. Amounts are rounded to
whole paise.

Settlement (`POST /api/admin/markets/:id/settle`) accepts either
`{ outcomeKey }` — the winning selection key (`teamA`/`teamB`, or `BACK`/`LAY`
for session markets) — or `{ result: "PASS" | "FAIL" }` to settle every
pending bet the same way.

Each match auto-creates 12 markets: Match Winner, Toss Winner, and session
markets for the 1st and 2nd innings at the 1, 6, 10, 15, and 20 over
milestones. Every session has an admin-entered **runs line** shown with
BACK/LAY ratios: BACK wins when the innings total reaches the runs line,
LAY wins when it stays below it. Admins set runs in Add Match and can change
runs and ratios later in Fancy Sessions, First/Second Innings, and Ratio
Management. A bet preserves the runs line and ratio accepted; if the admin
has since changed the runs line, or the requested ratio is more favourable
than the current market ratio, the bet is rejected as stale. When a score
update passes a session milestone for the current innings, that market is
suspended automatically.

## Local development

Requires Node.js 22.5+ (24 recommended, for stable `node:sqlite`).

```bash
npm install
npm run dev        # API server (tsx watch) + Vite dev server together
```

- Frontend dev server: http://localhost:5173 (proxies `/api` to port 3000)
- API server: http://localhost:3000

Or run them separately: `npm run dev:server` and `npm run dev:web`.

On first run the database is created at `./data/mega-book.db`, the admin
account is seeded from the environment (see below — there are no default
admin credentials, and the server refuses to start on a fresh database until
`ADMIN_LOGIN_ID` and `ADMIN_PASSWORD` are set), and four matches across
International Cricket, T20 Leagues, Test Matches, and One Day Matches are
seeded.

## Deploy for free

See **[DEPLOY-FREE.md](DEPLOY-FREE.md)** for step-by-step free hosting:
Northflank free Sandbox (recommended, always-on with a persistent volume),
Render free (easiest, but the database is wiped on spin-down — testing
only), and Oracle Cloud Always Free VM (Docker Compose included).

## Production

```bash
npm install
npm run build      # builds the frontend into dist/
npm start          # NODE_ENV=production, serves API + dist/ on $PORT
```

If `dist/` is missing the server still boots and answers `GET /` with a JSON
status message; the API works either way.

### Environment variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | Port to listen on |
| `DB_PATH` | `./data/mega-book.db` | SQLite database file path |
| `ADMIN_LOGIN_ID` | **required on first boot** | Admin login ID, used only when seeding the admin account |
| `ADMIN_PASSWORD` | **required on first boot** | Admin password, used only when seeding the admin account |
| `SESSION_SECRET` | recommended | Long random string peppering session-token hashes |
| `FORCE_SECURE_COOKIE` | unset | Set to `1` behind HTTPS to force `Secure` cookies |

See `.env.example`. There are **no default admin credentials** in this
codebase: the admin login ID and password are supplied by the site owner via
the environment before the first boot, are never stored in this repo, and
the server fails to start on a fresh database if either is missing.
After the first login, **change the admin password immediately** in the admin
panel. Changing `ADMIN_LOGIN_ID`/`ADMIN_PASSWORD` later does not update an
already-seeded admin account.

### Docker / Cloud Run

```bash
docker build -t mega-book .
docker run -p 3000:3000 \
  -e ADMIN_LOGIN_ID=... -e ADMIN_PASSWORD=... \
  -v mega-book-data:/app/data \
  mega-book
```

> **Persistent volume warning:** SQLite lives in a single file. `/app/data`
> **must** be a persistent volume/disk. On platforms with ephemeral
> filesystems (including Cloud Run's default container filesystem), the
> database — users, wallets, bets — is lost when the instance is replaced.
> Attach a persistent volume (for example a mounted disk or NFS-backed
> volume), run a single instance (SQLite does not support multiple writers
> across machines), and back up the database file regularly. If you need
> multiple instances, migrate the data layer to a hosted database first.

## Security notes

- Serve over HTTPS in production (reverse proxy or platform TLS) and set
  `FORCE_SECURE_COOKIE=1`.
- Change the seeded admin password immediately after first login; keep admin
  credentials out of source control and chat logs.
- Back up `DB_PATH` (including `-wal`/`-shm` files, or checkpoint first) on a
  schedule and test restores.
- Passwords are scrypt-hashed; session tokens are stored hashed; withdrawal
  destinations (UPI IDs, account numbers) are only ever returned masked by
  the API.
- Forgot-password requests are recorded for the admin team (no email/SMS is
  sent); admins reset passwords from the admin panel, which also signs the
  user out everywhere.

## API overview

All responses are JSON; errors are `{ "error": "message" }`. Mutating
requests need the `x-csrf-token` header from `GET /api/bootstrap`.

**Public / user**

- `GET /api/health` · `GET /api/bootstrap` (user, CSRF token, settings)
- `POST /api/auth/signup` · `POST /api/auth/login` · `POST /api/auth/logout`
- `POST /api/auth/change-password` · `POST /api/auth/forgot`
- `GET /api/matches` (visible + active; admins may add `?all=1`)
- `POST /api/bets` (idempotency key required) · `GET /api/bets/mine`
- `GET /api/wallet` · `GET /api/profile` · `POST /api/profile/kyc-request`
- `POST /api/withdrawals` · `GET /api/withdrawals/mine`
- `GET /api/notifications` · `POST /api/notifications/read-all`
- `GET /api/events` (SSE)

**Admin** (admin role required)

- `GET /api/admin/dashboard`
- `GET /api/admin/users?search=` · `GET /api/admin/users/:id`
- `PATCH /api/admin/users/:id` (active, KYC) ·
  `POST /api/admin/users/:id/wallet` (add/deduct/set/reset) ·
  `POST /api/admin/users/:id/reset-password`
- `POST /api/admin/matches` · `PATCH /api/admin/matches/:id` ·
  `DELETE /api/admin/matches/:id` · `POST /api/admin/matches/:id/score`
- `PATCH /api/admin/markets/:id` · `POST /api/admin/markets/bulk-ratios` ·
  `POST /api/admin/markets/:id/settle`
- `GET /api/admin/withdrawals` ·
  `POST /api/admin/withdrawals/:id/decision` (approve/reject; reject refunds)
- `GET /api/admin/transactions?search=&type=` · `GET /api/admin/logs`
- `GET /api/admin/settings` · `PUT /api/admin/settings`
- `POST /api/admin/announce` · `POST /api/admin/password`
- `GET /api/admin/reset-requests`

Settings (withdrawal/stake limits, welcome balance, KYC threshold,
announcement) are stored in the database and editable from the admin panel.
Defaults: min stake ₹10, max stake ₹100,000, min withdrawal ₹100, max
withdrawal ₹100,000, welcome balance ₹0.

## Testing

```bash
ADMIN_LOGIN_ID=... ADMIN_PASSWORD=... npm test
```

The smoke test (`scripts/smoke-test.mjs`) boots the server on port 3107 with
a temporary database and verifies the core flows end to end: signup/login,
admin wallet credit, match creation with 12 auto markets, bet placement and
liability, idempotency, insufficient-balance and suspended-market rejection,
settlement credit and double-settle protection, withdrawal masking,
reject-refund and approve paths, SSE delivery, admin authorization, and
balance persistence across a restart. It prints PASS/FAIL per check and exits
non-zero on failure.

Type checking: `npm run typecheck` (server), `npm run typecheck:web`
(frontend), `npm run typecheck:all` (both).
