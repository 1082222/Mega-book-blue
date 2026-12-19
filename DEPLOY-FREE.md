# Deploy MEGA BOOK for free

MEGA BOOK is one Node.js app (Express API + built React frontend) with a
SQLite database file. That database file is the one thing you must protect:
**wherever you deploy, `DB_PATH` must point at storage that survives
restarts**, or every user, wallet, and bet disappears.

| Route | Cost | Sleeps? | Data survives? | Best for |
| --- | --- | --- | --- | --- |
| **A. Northflank free Sandbox** (recommended) | $0 within free allowance | No — always on | Yes, with a persistent volume | A real public site |
| **B. Render free** | $0, no card | Yes — after ~15 min idle, ~1 min to wake | **No — wiped on spin-down/restart** | Quick testing only |
| **C. Oracle Cloud Always Free VM** | $0 | No | Yes, on the VM disk/volume | Full control, more setup |

Free-tier limits change over time; check the provider's pricing page before
you rely on any number here.

## Before you start (all routes)

1. Push this code to your GitHub repository. It contains **no credentials**:
   there are no default admin credentials anywhere in the code.
2. Decide your admin login ID and a **long, unique admin password**. You will
   type them into the host's environment-variable settings — never into the
   code or GitHub. On a fresh database the server **refuses to start** until
   both are set, and the error message names the missing variable.
3. Generate a session secret: `openssl rand -hex 32`.

### Environment variables

| Variable | Required | Value |
| --- | --- | --- |
| `ADMIN_LOGIN_ID` | **Yes, first boot** | Your chosen admin login ID |
| `ADMIN_PASSWORD` | **Yes, first boot** | Long, unique admin password |
| `SESSION_SECRET` | Yes | Long random string (`openssl rand -hex 32`) |
| `DB_PATH` | Yes | `/app/data/mega-book.db` (on the persistent volume) |
| `PORT` | Set by host | The server binds `0.0.0.0:$PORT` (default `3000`) |
| `FORCE_SECURE_COOKIE` | Behind HTTPS | `1` |

After the first login, **change the admin password immediately** in
Admin → Settings. Changing `ADMIN_LOGIN_ID` / `ADMIN_PASSWORD` in the
environment later does **not** change an already-created admin account.

---

## A. Northflank free Sandbox (recommended)

Always-on (no sleeping), deploys from GitHub with the included `Dockerfile`,
and supports a persistent volume for the database. Note: Northflank may ask
you to add a payment method even on the free Sandbox plan (for verification /
usage beyond the free allowance) — stay inside the free allowance to pay $0,
and check the current terms when you sign up.

1. Create a Northflank account and a new **project**.
2. **Create service → Combined service** (or "Deploy from Git"):
   - Connect your GitHub account and pick the MEGA BOOK repository and branch.
   - Build type: **Dockerfile** (path `./Dockerfile`).
   - Compute plan: the smallest available (this app is light).
3. **Ports:** add a public HTTP port. Set the container port to the value
   Northflank assigns via `PORT` (Northflank injects `PORT`; if it asks for a
   fixed port, use `3000` and set `PORT=3000` in the environment). Enable
   **public** access so you get an HTTPS URL.
4. **Environment variables** (service → Environment / Secrets): add
   `ADMIN_LOGIN_ID`, `ADMIN_PASSWORD`, `SESSION_SECRET`,
   `DB_PATH=/app/data/mega-book.db`, and `FORCE_SECURE_COOKIE=1`.
   Store the password and secret as secrets, not plain text.
5. **Persistent volume:** service → Volumes → add a volume (1 GB is plenty)
   and mount it at **`/app/data`**. Without this, the database is lost when
   the container is replaced.
6. Deploy. Watch the build logs, then open the public URL and check
   `https://<your-url>/api/health` returns `{"ok":true,...}`.
7. Log in with your admin ID/password, **change the admin password**, add
   your first match (Match Winner, Toss Winner, and session markets with
   runs lines are created automatically), and set session runs/ratios in
   Admin → Fancy Sessions.
8. Optional: add a custom domain in Northflank (HTTPS is automatic).

Every push to the connected branch redeploys automatically; the volume (and
therefore all users/wallets/bets) is kept across deploys.

## B. Render free (easiest, testing only)

No card required and the included `render.yaml` does most of the setup —
but read the warning first.

> **Data-loss warning:** Render free web services have an **ephemeral
> filesystem** and cannot attach a persistent disk. The service spins down
> after ~15 minutes without traffic (first visit after that takes about a
> minute), and **the SQLite database is wiped on every spin-down, restart,
> and redeploy**. Every account and balance will vanish. Only use this to
> look at the site, never for real users.

1. Create a Render account and connect GitHub.
2. **New → Blueprint**, select the MEGA BOOK repository. Render reads
   `render.yaml` and creates the free Docker web service.
3. When prompted, enter `ADMIN_LOGIN_ID` and `ADMIN_PASSWORD`
   (`SESSION_SECRET` is generated for you).
4. Deploy, open the `*.onrender.com` URL, and log in as admin.
5. Expect the database to reset regularly — that is the free tier working
   as documented, not a bug in the app.

## C. Oracle Cloud Always Free VM (full control)

A free Arm VM (Ampere A1; currently about 2 OCPUs / 12 GB total on Always
Free, plus 200 GB block storage) that you manage yourself. Sign-up needs a
card for identity verification, Arm capacity is sometimes unavailable in a
region (retry or pick another home region carefully — it cannot be changed
later), and Oracle may reclaim instances that sit idle for a long time.

1. Create an Oracle Cloud account. Create a **VM.Standard.A1.Flex** instance
   (stay within the Always Free allowance) with Ubuntu, and save the SSH key.
2. In the VCN **security list / NSG**, allow inbound TCP **80** and **443**
   (and 22 for SSH, ideally only from your IP).
3. SSH in and install Docker:
   ```bash
   curl -fsSL https://get.docker.com | sudo sh
   sudo usermod -aG docker $USER   # log out and back in
   ```
   Also open the OS firewall if needed, e.g. on Ubuntu:
   `sudo ufw allow 80,443,3000/tcp` (Oracle images may also need iptables
   rules — check `sudo iptables -L` if the site does not load).
4. Get the code and configure secrets:
   ```bash
   git clone https://github.com/<your-username>/<your-repo>.git mega-book
   cd mega-book
   cp .env.example .env
   nano .env   # set ADMIN_LOGIN_ID, ADMIN_PASSWORD, SESSION_SECRET
   ```
5. Start it with the included Compose file (named volume keeps the database):
   ```bash
   docker compose up -d --build
   curl http://localhost:3000/api/health
   ```
6. **HTTPS:** point your domain's DNS A record at the VM's public IP, then
   put Caddy in front (automatic Let's Encrypt certificates). Simplest is a
   second Compose service or a host install:
   ```bash
   sudo apt install -y caddy
   # /etc/caddy/Caddyfile:
   #   your-domain.example.com {
   #       reverse_proxy localhost:3000
   #   }
   sudo systemctl restart caddy
   ```
   Keep `FORCE_SECURE_COOKIE=1` in `.env` once HTTPS works. (Nginx +
   Certbot works too.)
7. Log in as admin, **change the admin password**, and set up backups of
   the Docker volume, e.g. a cron job copying the database file out of the
   `mega-book-data` volume. Test a restore before you need it.
8. Updating later: `git pull && docker compose up -d --build` — the volume
   and database are preserved.

Plain `docker run` alternative (no Compose):
```bash
docker build -t mega-book .
docker run -d --name mega-book --restart unless-stopped \
  --env-file .env -e DB_PATH=/app/data/mega-book.db \
  -p 3000:3000 -v mega-book-data:/app/data mega-book
```

---

## Important notes

- **One instance only.** SQLite supports one writer; run a single container
  with the database on its volume. Do not scale to multiple replicas.
- **Backups are your job** on every route. Copy the database file
  (checkpoint/stop the app first, or copy `-wal`/`-shm` with it) somewhere
  safe on a schedule.
- **Payments and licensing:** approving a withdrawal only marks it
  payout-pending; actual UPI/bank payouts need a verified payment provider.
  Operating a real-money cricket exchange requires the appropriate licence
  for the jurisdiction you offer it in. Free hosting does not change that.
