import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  applyLedger,
  createMatchWithMarkets,
  db,
  getSettings,
  getUserRow,
  logActivity,
  notify,
  notifyAdmins,
  saveSettings,
  serializeBet,
  serializeMarket,
  serializeMatch,
  serializeNotification,
  serializeTransaction,
  serializeUser,
  serializeWithdrawal,
  tx,
  type Row,
  type Score,
  type Selection,
  type Settings,
} from './db.ts';
import { addClient, broadcastPublic, broadcastToUser } from './events.ts';
import { asString, hashPassword, isInt, nowIso, parseJson, randomToken, sha256, verifyPassword } from './utils.ts';

declare global {
  namespace Express {
    interface Request {
      user?: Row;
      cookies: Record<string, string>;
    }
  }
}

const app = express();
const PORT = Number(process.env.PORT || 3000);
const SESSION_DAYS = 30;
const SESSION_SECRET = process.env.SESSION_SECRET || '';
/** Hash a session token for storage, peppered with SESSION_SECRET when set. */
const sessionHash = (token: string): string => sha256(`${SESSION_SECRET}:${token}`);

app.disable('x-powered-by');
app.set('trust proxy', 1);

/* ------------------------------ Middleware ------------------------------- */

app.use((req: Request, res: Response, next: NextFunction) => {
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; font-src 'self' data:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
  );
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});

app.use(express.json({ limit: '100kb' }));

app.use((req: Request, _res: Response, next: NextFunction) => {
  req.cookies = {};
  const header = req.headers.cookie;
  if (header) {
    for (const part of header.split(';')) {
      const eq = part.indexOf('=');
      if (eq > 0) {
        req.cookies[part.slice(0, eq).trim()] = decodeURIComponent(part.slice(eq + 1).trim());
      }
    }
  }
  next();
});

function isSecureRequest(req: Request): boolean {
  return req.secure || process.env.FORCE_SECURE_COOKIE === '1';
}

function setCookie(req: Request, res: Response, name: string, value: string, opts: { httpOnly?: boolean; maxAgeSec?: number } = {}): void {
  const parts = [`${name}=${encodeURIComponent(value)}`, 'Path=/', 'SameSite=Lax'];
  if (opts.httpOnly) parts.push('HttpOnly');
  if (isSecureRequest(req)) parts.push('Secure');
  if (opts.maxAgeSec !== undefined) parts.push(`Max-Age=${opts.maxAgeSec}`);
  const existing = res.getHeader('Set-Cookie');
  const list = Array.isArray(existing) ? existing.map(String) : existing ? [String(existing)] : [];
  list.push(parts.join('; '));
  res.setHeader('Set-Cookie', list);
}

/** Attach req.user from the session cookie when present and valid. */
app.use((req: Request, _res: Response, next: NextFunction) => {
  const token = req.cookies.session;
  if (token) {
    const session = db
      .prepare('SELECT * FROM sessions WHERE token_hash = ?')
      .get(sessionHash(token)) as Row | undefined;
    if (session && new Date(session.expires_at).getTime() > Date.now()) {
      const user = getUserRow(session.user_id);
      if (user) req.user = user;
    }
  }
  next();
});

/** Double-submit CSRF check for every mutating API request. */
app.use('/api', (req: Request, res: Response, next: NextFunction) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const cookieToken = req.cookies.csrf_token;
  const headerToken = req.headers['x-csrf-token'];
  if (!cookieToken || typeof headerToken !== 'string' || headerToken !== cookieToken) {
    return res.status(403).json({ error: 'Invalid or missing CSRF token. Reload and try again.' });
  }
  next();
});

function requireAuth(req: Request, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Please log in to continue.' });
    return;
  }
  if (req.user.role !== 'admin' && req.user.active !== 1) {
    res.status(403).json({ error: 'Your account is inactive. Please contact support.' });
    return;
  }
  next();
}

function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Please log in to continue.' });
    return;
  }
  if (req.user.role !== 'admin') {
    res.status(403).json({ error: 'Admin access required.' });
    return;
  }
  next();
}

/* ------------------------------- Helpers --------------------------------- */

function createSession(req: Request, res: Response, userId: number): void {
  const token = randomToken(32);
  const expires = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
    .run(sessionHash(token), userId, expires.toISOString(), nowIso());
  setCookie(req, res, 'session', token, { httpOnly: true, maxAgeSec: SESSION_DAYS * 24 * 60 * 60 });
}

function publicSettings(settings: Settings): Settings {
  return { ...settings };
}

function validateSelections(raw: unknown): Selection[] | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const out: Selection[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') return null;
    const sel = item as Row;
    const key = asString(sel.key);
    const label = asString(sel.label);
    if (!key || !label) return null;
    const cleaned: Selection = { key, label };
    // Accept legacy yes/no fields as back/lay.
    if (sel.back === undefined && sel.yes !== undefined) sel.back = sel.yes;
    if (sel.lay === undefined && sel.no !== undefined) sel.lay = sel.no;
    for (const field of ['back', 'lay'] as const) {
      const value = sel[field];
      if (value === undefined || value === null) {
        cleaned[field] = null;
      } else if (typeof value === 'number' && Number.isFinite(value) && value > 1) {
        cleaned[field] = Math.round(value * 100) / 100;
      } else {
        return null;
      }
    }
    out.push(cleaned);
  }
  return out;
}

function validateScore(raw: unknown, fallback: Score): Score | null {
  if (raw === undefined) return fallback;
  if (!raw || typeof raw !== 'object') return null;
  const s = raw as Row;
  const runs = s.runs ?? fallback.runs;
  const wickets = s.wickets ?? fallback.wickets;
  const overs = s.overs ?? fallback.overs;
  if (!isInt(runs) || runs < 0) return null;
  if (!isInt(wickets) || wickets < 0 || wickets > 10) return null;
  if (typeof overs !== 'number' || !Number.isFinite(overs) || overs < 0) return null;
  return { runs, wickets, overs };
}

const inr = (paise: number): string => `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

/* --------------------------- Health / bootstrap -------------------------- */

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ ok: true, service: 'MEGA BOOK API', time: nowIso() });
});

app.get('/api/bootstrap', (req: Request, res: Response) => {
  let csrfToken = req.cookies.csrf_token;
  if (!csrfToken || !/^[a-f0-9]{32,}$/.test(csrfToken)) {
    csrfToken = randomToken(32);
  }
  setCookie(req, res, 'csrf_token', csrfToken, { maxAgeSec: SESSION_DAYS * 24 * 60 * 60 });
  res.json({
    user: req.user ? serializeUser(req.user) : null,
    csrfToken,
    settings: publicSettings(getSettings()),
  });
});

/* --------------------------------- Auth ---------------------------------- */

const loginFailures = new Map<string, { count: number; windowStart: number }>();
const RATE_WINDOW_MS = 15 * 60 * 1000;
const RATE_MAX_FAILURES = 10;

function rateLimitKey(req: Request, loginId: string): string {
  return `${req.ip || 'unknown'}:${loginId.toLowerCase()}`;
}

function isRateLimited(key: string): boolean {
  const entry = loginFailures.get(key);
  if (!entry) return false;
  if (Date.now() - entry.windowStart > RATE_WINDOW_MS) {
    loginFailures.delete(key);
    return false;
  }
  return entry.count >= RATE_MAX_FAILURES;
}

function recordLoginFailure(key: string): void {
  const now = Date.now();
  const entry = loginFailures.get(key);
  if (!entry || now - entry.windowStart > RATE_WINDOW_MS) {
    loginFailures.set(key, { count: 1, windowStart: now });
  } else {
    entry.count += 1;
  }
}

app.post('/api/auth/signup', (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Row;
  const fullName = asString(body.fullName);
  const countryCode = asString(body.countryCode) || '+91';
  const mobile = asString(body.mobile);
  const password = typeof body.password === 'string' ? body.password : '';
  const confirmPassword = typeof body.confirmPassword === 'string' ? body.confirmPassword : '';
  const ageConfirmed = body.ageConfirmed === true || body.confirmAge === true || body.isAdult === true;

  if (fullName.length < 2) return res.status(400).json({ error: 'Please enter your full name.' });
  if (!/^\+\d{1,4}$/.test(countryCode)) return res.status(400).json({ error: 'Invalid country code.' });
  if (!/^\d{10}$/.test(mobile)) return res.status(400).json({ error: 'Mobile number must be exactly 10 digits.' });
  if (password.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters.' });
  if (password !== confirmPassword) return res.status(400).json({ error: 'Passwords do not match.' });
  if (!ageConfirmed) return res.status(400).json({ error: 'You must confirm that you are 18 or older.' });

  const existing = db.prepare('SELECT id FROM users WHERE mobile = ?').get(mobile) as Row | undefined;
  if (existing) return res.status(400).json({ error: 'An account with this mobile number already exists.' });

  const settings = getSettings();
  const userId = tx(() => {
    const info = db
      .prepare(
        `INSERT INTO users (full_name, country_code, mobile, login_id, password_hash, role,
          balance_paise, kyc_status, active, created_at)
         VALUES (?, ?, ?, NULL, ?, 'user', 0, 'not_started', 1, ?)`,
      )
      .run(fullName, countryCode, mobile, hashPassword(password), nowIso());
    const id = Number(info.lastInsertRowid);
    if (settings.welcomeBalancePaise > 0) {
      applyLedger(id, 'CREDIT', settings.welcomeBalancePaise, { reference: 'WELCOME', note: 'Welcome balance' });
    }
    return id;
  });

  createSession(req, res, userId);
  res.status(201).json({ user: serializeUser(getUserRow(userId)!) });
});

app.post('/api/auth/login', (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Row;
  const loginId = asString(body.loginId);
  const password = typeof body.password === 'string' ? body.password : '';
  if (!loginId || !password) return res.status(400).json({ error: 'Enter your login ID and password.' });

  const key = rateLimitKey(req, loginId);
  if (isRateLimited(key)) {
    return res.status(429).json({ error: 'Too many failed login attempts. Please try again in 15 minutes.' });
  }

  const user = db
    .prepare('SELECT * FROM users WHERE login_id = ? OR mobile = ?')
    .get(loginId, loginId) as Row | undefined;
  if (!user || !verifyPassword(password, user.password_hash)) {
    recordLoginFailure(key);
    return res.status(401).json({ error: 'Invalid login ID or password.' });
  }
  if (user.role !== 'admin' && user.active !== 1) {
    return res.status(403).json({ error: 'Your account is inactive. Please contact support.' });
  }
  loginFailures.delete(key);
  createSession(req, res, user.id);
  res.json({ user: serializeUser(user) });
});

app.post('/api/auth/logout', (req: Request, res: Response) => {
  const token = req.cookies.session;
  if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sessionHash(token));
  setCookie(req, res, 'session', '', { httpOnly: true, maxAgeSec: 0 });
  res.json({ ok: true });
});

app.post('/api/auth/change-password', requireAuth, (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Row;
  const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
  const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
  const minLength = req.user!.role === 'admin' ? 4 : 6;
  if (newPassword.length < minLength) {
    return res.status(400).json({ error: `New password must be at least ${minLength} characters.` });
  }
  if (!verifyPassword(currentPassword, req.user!.password_hash)) {
    return res.status(400).json({ error: 'Current password is incorrect.' });
  }
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(newPassword), req.user!.id);
  if (req.user!.role === 'admin') logActivity(req.user!.id, 'admin_password_changed', 'Admin changed own password');
  res.json({ ok: true });
});

app.post('/api/auth/forgot', (req: Request, res: Response) => {
  const mobile = asString((req.body ?? {}).mobile);
  if (/^\d{10}$/.test(mobile)) {
    const user = db.prepare('SELECT * FROM users WHERE mobile = ?').get(mobile) as Row | undefined;
    if (user && user.role === 'user') {
      tx(() => {
        db.prepare('INSERT INTO password_reset_requests (user_id, mobile, status, created_at) VALUES (?, ?, ?, ?)')
          .run(user.id, mobile, 'pending', nowIso());
        notifyAdmins('Password reset requested', `${user.full_name} (${mobile}) requested a password reset.`);
        logActivity(null, 'password_reset_requested', `Reset requested for ${user.full_name} (${mobile})`);
      });
    }
  }
  res.json({
    ok: true,
    message: 'If an account exists for this mobile number, our team will help you reset your password.',
  });
});

/* ------------------------------ User routes ------------------------------ */

app.get('/api/profile', requireAuth, (req: Request, res: Response) => {
  res.json({ user: serializeUser(getUserRow(req.user!.id)!) });
});

app.post('/api/profile/kyc-request', requireAuth, (req: Request, res: Response) => {
  const user = getUserRow(req.user!.id)!;
  if (user.kyc_status === 'approved') {
    return res.status(400).json({ error: 'Your KYC is already approved.' });
  }
  if (user.kyc_status !== 'pending') {
    tx(() => {
      db.prepare("UPDATE users SET kyc_status = 'pending' WHERE id = ?").run(user.id);
      notifyAdmins('KYC verification requested', `${user.full_name} (${user.mobile ?? ''}) requested KYC verification.`);
      logActivity(null, 'kyc_requested', `KYC requested by ${user.full_name}`);
    });
  }
  res.json({ user: serializeUser(getUserRow(user.id)!) });
});

app.get('/api/matches', (req: Request, res: Response) => {
  const all = req.query.all === '1' && req.user?.role === 'admin';
  const rows = (
    all
      ? db.prepare('SELECT * FROM matches ORDER BY id').all()
      : db.prepare('SELECT * FROM matches WHERE visible = 1 AND active = 1 ORDER BY id').all()
  ) as Row[];
  res.json({ matches: rows.map((row) => serializeMatch(row)) });
});

app.get('/api/bets/mine', requireAuth, (req: Request, res: Response) => {
  const rows = db
    .prepare('SELECT * FROM bets WHERE user_id = ? ORDER BY id DESC LIMIT 200')
    .all(req.user!.id) as Row[];
  res.json({ bets: rows.map(serializeBet) });
});

app.get('/api/wallet', requireAuth, (req: Request, res: Response) => {
  const rows = db
    .prepare('SELECT * FROM transactions WHERE user_id = ? ORDER BY id DESC LIMIT 200')
    .all(req.user!.id) as Row[];
  res.json({
    user: serializeUser(getUserRow(req.user!.id)!),
    transactions: rows.map(serializeTransaction),
  });
});

app.get('/api/notifications', requireAuth, (req: Request, res: Response) => {
  const rows = db
    .prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 100')
    .all(req.user!.id) as Row[];
  res.json({ notifications: rows.map(serializeNotification) });
});

app.post('/api/notifications/read-all', requireAuth, (req: Request, res: Response) => {
  db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(req.user!.id);
  res.json({ ok: true });
});

/* --------------------------------- Bets ---------------------------------- */

/**
 * Odds model (decimal ratio > 1.00):
 *  BACK: liability = stake,              profit = stake * (ratio - 1)
 *  LAY:  liability = stake * (ratio - 1), profit = stake
 * Session (fancy) markets carry an admin-set runs line: BACK wins when the
 * innings total reaches the runs line, LAY wins when it stays below it.
 * The client sends the ratio it saw (ratio / requestedRatio) and, for
 * sessions, the runs line it saw (runsLine). A stale runs line, or a
 * requested ratio more favourable than the current market ratio, is
 * rejected; a lower requested ratio is accepted at that ratio. The bet
 * preserves the accepted ratio and runs line.
 * Liability is deducted at placement. PASS credits liability + profit,
 * FAIL credits 0. All amounts are integer paise, rounded.
 */
app.post('/api/bets', requireAuth, (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Row;
  const marketId = body.marketId;
  const selectionKey = asString(body.selectionKey);
  const side = asString(body.side).toUpperCase();
  const stakePaise = body.stakePaise;
  const requestedRatio = body.requestedRatio ?? body.ratio ?? body.expectedRatio;
  const expectedRunsLine = body.runsLine ?? body.expectedRunsLine;
  const idempotencyKey = asString(body.idempotencyKey);
  const userId = req.user!.id;

  if (!isInt(marketId)) return res.status(400).json({ error: 'Invalid market.' });
  if (!selectionKey) return res.status(400).json({ error: 'Please choose a selection.' });
  if (!['BACK', 'LAY'].includes(side)) return res.status(400).json({ error: 'Invalid bet side. Choose BACK or LAY.' });
  if (requestedRatio !== undefined && (typeof requestedRatio !== 'number' || !Number.isFinite(requestedRatio) || requestedRatio <= 1)) {
    return res.status(400).json({ error: 'Invalid ratio.' });
  }
  if (expectedRunsLine !== undefined && expectedRunsLine !== null && !isInt(expectedRunsLine)) {
    return res.status(400).json({ error: 'Invalid runs line.' });
  }
  if (!isInt(stakePaise) || stakePaise <= 0) return res.status(400).json({ error: 'Stake must be a positive amount.' });
  if (!idempotencyKey || idempotencyKey.length > 128) {
    return res.status(400).json({ error: 'Missing idempotency key.' });
  }

  // Idempotent replay: return the original bet without charging again.
  const existing = db
    .prepare('SELECT * FROM bets WHERE user_id = ? AND idempotency_key = ?')
    .get(userId, idempotencyKey) as Row | undefined;
  if (existing) {
    return res.json({ bet: serializeBet(existing), duplicate: true, user: serializeUser(getUserRow(userId)!) });
  }

  const settings = getSettings();
  if (stakePaise < settings.minStakePaise) {
    return res.status(400).json({ error: `Minimum stake is ${inr(settings.minStakePaise)}.` });
  }
  if (stakePaise > settings.maxStakePaise) {
    return res.status(400).json({ error: `Maximum stake is ${inr(settings.maxStakePaise)}.` });
  }

  try {
    const bet = tx(() => {
      const dupe = db
        .prepare('SELECT * FROM bets WHERE user_id = ? AND idempotency_key = ?')
        .get(userId, idempotencyKey) as Row | undefined;
      if (dupe) return { row: dupe, duplicate: true };

      const market = db.prepare('SELECT * FROM markets WHERE id = ?').get(marketId) as Row | undefined;
      if (!market) throw new HttpError(404, 'Market not found.');
      if (market.status !== 'active') throw new HttpError(400, 'This market is not open for betting.');

      const match = db.prepare('SELECT * FROM matches WHERE id = ?').get(market.match_id) as Row | undefined;
      if (!match || match.active !== 1 || match.visible !== 1) {
        throw new HttpError(400, 'This match is not open for betting.');
      }
      if (match.status === 'Completed') throw new HttpError(400, 'This match has completed.');

      const selections = parseJson<Selection[]>(market.selections, []);
      let selection: Selection | undefined;
      let marketRatio: number | null | undefined;
      let runsLine: number | null = null;
      if (market.type === 'fancy') {
        selection = selections.find((s) => s.key === selectionKey) ?? selections[0];
        if (!selection) throw new HttpError(400, 'Selection not found.');
        marketRatio = side === 'BACK' ? (selection.back ?? selection.yes) : (selection.lay ?? selection.no);
        runsLine = market.runs_line ?? null;
        if (expectedRunsLine !== undefined && expectedRunsLine !== null && expectedRunsLine !== runsLine) {
          throw new HttpError(409, 'Session runs have changed. Please check the new runs line and try again.');
        }
      } else {
        selection = selections.find((s) => s.key === selectionKey);
        if (!selection) throw new HttpError(400, 'Selection not found.');
        marketRatio = side === 'BACK' ? selection.back : selection.lay;
      }
      if (typeof marketRatio !== 'number' || !(marketRatio > 1)) {
        throw new HttpError(400, 'This selection is not available at the moment.');
      }
      let ratio = marketRatio;
      if (typeof requestedRatio === 'number') {
        if (requestedRatio > marketRatio + 1e-9) {
          throw new HttpError(409, 'Ratio has changed. Please check the new ratio and try again.');
        }
        ratio = Math.round(requestedRatio * 100) / 100;
        if (!(ratio > 1)) throw new HttpError(400, 'Invalid ratio.');
      }

      let liabilityPaise: number;
      let potentialProfitPaise: number;
      if (side === 'BACK') {
        liabilityPaise = stakePaise;
        potentialProfitPaise = Math.round(stakePaise * (ratio - 1));
      } else {
        liabilityPaise = Math.round(stakePaise * (ratio - 1));
        potentialProfitPaise = stakePaise;
      }

      const user = getUserRow(userId)!;
      if (user.balance_paise < liabilityPaise) {
        throw new HttpError(400, 'Insufficient balance for this bet.');
      }

      const matchLabel = `${match.team_a} v ${match.team_b}`;
      const selectionLabel = market.type === 'fancy'
        ? `${market.milestone} Over · ${runsLine} Runs`
        : selection.label;
      const info = db
        .prepare(
          `INSERT INTO bets (user_id, match_id, market_id, selection_key, selection_label,
            match_label, market_name, side, ratio, runs_line, stake_paise, liability_paise,
            potential_profit_paise, status, idempotency_key, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?, ?)`,
        )
        .run(
          userId,
          match.id,
          market.id,
          selection.key,
          selectionLabel,
          matchLabel,
          market.name,
          side,
          ratio,
          runsLine,
          stakePaise,
          liabilityPaise,
          potentialProfitPaise,
          idempotencyKey,
          nowIso(),
        );
      const betId = Number(info.lastInsertRowid);
      applyLedger(userId, 'BET', -liabilityPaise, {
        reference: `BET-${betId}`,
        note: `${side} ${selectionLabel} · ${market.name} · ${matchLabel}`,
      });
      const row = db.prepare('SELECT * FROM bets WHERE id = ?').get(betId) as Row;
      return { row, duplicate: false };
    });

    if (!bet.duplicate) broadcastToUser(userId, { type: 'wallet' });
    res.status(bet.duplicate ? 200 : 201).json({
      bet: serializeBet(bet.row),
      ...(bet.duplicate ? { duplicate: true } : {}),
      user: serializeUser(getUserRow(userId)!),
    });
  } catch (err) {
    handleError(res, err);
  }
});

/* ------------------------------ Withdrawals ------------------------------ */

app.post('/api/withdrawals', requireAuth, (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Row;
  const amountPaise = body.amountPaise;
  const method = asString(body.method).toUpperCase();
  const settings = getSettings();
  const userId = req.user!.id;

  if (!isInt(amountPaise) || amountPaise <= 0) {
    return res.status(400).json({ error: 'Enter a valid withdrawal amount.' });
  }
  if (amountPaise < settings.minWithdrawalPaise) {
    return res.status(400).json({ error: `Minimum withdrawal is ${inr(settings.minWithdrawalPaise)}.` });
  }
  if (amountPaise > settings.maxWithdrawalPaise) {
    return res.status(400).json({ error: `Maximum withdrawal is ${inr(settings.maxWithdrawalPaise)}.` });
  }
  if (!['UPI', 'BANK'].includes(method)) {
    return res.status(400).json({ error: 'Choose UPI or Bank as the withdrawal method.' });
  }

  let upiId: string | null = null;
  let holder: string | null = null;
  let bank: string | null = null;
  let accountNumber: string | null = null;
  let ifsc: string | null = null;

  if (method === 'UPI') {
    upiId = asString(body.upiId);
    const validUpi = /^[\w.\-]{2,}@[a-zA-Z][a-zA-Z0-9.\-]*$/.test(upiId);
    const validMobile = /^\d{10}$/.test(upiId);
    if (!validUpi && !validMobile) {
      return res.status(400).json({ error: 'Enter a valid UPI ID or 10-digit mobile number.' });
    }
  } else {
    holder = asString(body.holder);
    bank = asString(body.bank);
    accountNumber = asString(body.accountNumber);
    ifsc = asString(body.ifsc).toUpperCase();
    if (holder.length < 2) return res.status(400).json({ error: 'Enter the account holder name.' });
    if (bank.length < 2) return res.status(400).json({ error: 'Enter the bank name.' });
    if (!/^\d{9,18}$/.test(accountNumber)) {
      return res.status(400).json({ error: 'Account number must be 9 to 18 digits.' });
    }
    if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) {
      return res.status(400).json({ error: 'Enter a valid 11-character IFSC code.' });
    }
  }

  try {
    const withdrawal = tx(() => {
      const user = getUserRow(userId)!;
      if (user.balance_paise < amountPaise) throw new HttpError(400, 'Insufficient balance.');
      const info = db
        .prepare(
          `INSERT INTO withdrawals (user_id, amount_paise, method, upi_id, holder, bank,
            account_number, ifsc, status, note, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', '', ?)`,
        )
        .run(userId, amountPaise, method, upiId, holder, bank, accountNumber, ifsc, nowIso());
      const id = Number(info.lastInsertRowid);
      applyLedger(userId, 'WITHDRAWAL', -amountPaise, {
        reference: `WD-${id}`,
        note: `Withdrawal request via ${method}`,
      });
      notifyAdmins(
        'New withdrawal request',
        `${user.full_name} requested ${inr(amountPaise)} via ${method}.`,
      );
      logActivity(null, 'withdrawal_requested', `${user.full_name} requested ${inr(amountPaise)} via ${method} (WD-${id})`);
      return db.prepare('SELECT * FROM withdrawals WHERE id = ?').get(id) as Row;
    });

    broadcastToUser(userId, { type: 'withdrawal' });
    broadcastToUser(userId, { type: 'wallet' });
    res.status(201).json({
      withdrawal: serializeWithdrawal(withdrawal),
      user: serializeUser(getUserRow(userId)!),
    });
  } catch (err) {
    handleError(res, err);
  }
});

function listMyWithdrawals(req: Request, res: Response): void {
  const rows = db
    .prepare('SELECT * FROM withdrawals WHERE user_id = ? ORDER BY id DESC LIMIT 100')
    .all(req.user!.id) as Row[];
  res.json({ withdrawals: rows.map(serializeWithdrawal) });
}

app.get('/api/withdrawals', requireAuth, listMyWithdrawals);
app.get('/api/withdrawals/mine', requireAuth, listMyWithdrawals);

/* ---------------------------------- SSE ---------------------------------- */

app.get('/api/events', (req: Request, res: Response) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write(`data: ${JSON.stringify({ type: 'sync' })}\n\n`);
  addClient(res, req.user?.id ?? null, req.user?.role ?? null);
});

/* ------------------------------- Admin API ------------------------------- */

app.get('/api/admin/dashboard', requireAdmin, (_req: Request, res: Response) => {
  const one = (sql: string): number => (db.prepare(sql).get() as Row).c as number;
  const wallet = db
    .prepare("SELECT COALESCE(SUM(balance_paise), 0) AS c FROM users WHERE role = 'user'")
    .get() as Row;
  const recent = db
    .prepare(
      `SELECT l.*, u.full_name AS admin_name FROM activity_logs l
       LEFT JOIN users u ON u.id = l.admin_id ORDER BY l.id DESC LIMIT 20`,
    )
    .all() as Row[];
  res.json({
    totalUsers: one("SELECT COUNT(*) AS c FROM users WHERE role = 'user'"),
    activeUsers: one("SELECT COUNT(*) AS c FROM users WHERE role = 'user' AND active = 1"),
    inactiveUsers: one("SELECT COUNT(*) AS c FROM users WHERE role = 'user' AND active = 0"),
    totalWalletPaise: wallet.c,
    pendingWithdrawals: one("SELECT COUNT(*) AS c FROM withdrawals WHERE status = 'PENDING'"),
    totalBets: one('SELECT COUNT(*) AS c FROM bets'),
    activeMatches: one('SELECT COUNT(*) AS c FROM matches WHERE active = 1'),
    recentActivity: recent.map(serializeLog),
  });
});

function serializeLog(row: Row): Row {
  return {
    id: row.id,
    adminId: row.admin_id,
    adminName: row.admin_name ?? undefined,
    action: row.action,
    details: row.details,
    createdAt: row.created_at,
  };
}

app.get('/api/admin/users', requireAdmin, (req: Request, res: Response) => {
  const search = asString(req.query.search as string | undefined);
  const rows = (
    search
      ? db
          .prepare(
            `SELECT * FROM users WHERE role = 'user'
             AND (full_name LIKE ? OR mobile LIKE ?) ORDER BY id DESC`,
          )
          .all(`%${search}%`, `%${search}%`)
      : db.prepare("SELECT * FROM users WHERE role = 'user' ORDER BY id DESC").all()
  ) as Row[];
  res.json({ users: rows.map(serializeUser) });
});

app.get('/api/admin/users/:id', requireAdmin, (req: Request, res: Response) => {
  const user = getUserRow(Number(req.params.id));
  if (!user || user.role !== 'user') return res.status(404).json({ error: 'User not found.' });
  const bets = db.prepare('SELECT * FROM bets WHERE user_id = ? ORDER BY id DESC LIMIT 200').all(user.id) as Row[];
  const transactions = db
    .prepare('SELECT * FROM transactions WHERE user_id = ? ORDER BY id DESC LIMIT 200')
    .all(user.id) as Row[];
  res.json({
    user: serializeUser(user),
    bets: bets.map(serializeBet),
    transactions: transactions.map(serializeTransaction),
  });
});

app.patch('/api/admin/users/:id', requireAdmin, (req: Request, res: Response) => {
  const user = getUserRow(Number(req.params.id));
  if (!user || user.role !== 'user') return res.status(404).json({ error: 'User not found.' });
  const body = (req.body ?? {}) as Row;
  const updates: string[] = [];
  const values: unknown[] = [];
  const changes: string[] = [];

  if (body.active !== undefined) {
    if (typeof body.active !== 'boolean') return res.status(400).json({ error: 'active must be true or false.' });
    updates.push('active = ?');
    values.push(body.active ? 1 : 0);
    changes.push(body.active ? 'activated' : 'deactivated');
  }
  if (body.kycStatus !== undefined) {
    if (!['not_started', 'pending', 'approved', 'rejected'].includes(body.kycStatus)) {
      return res.status(400).json({ error: 'Invalid KYC status.' });
    }
    updates.push('kyc_status = ?');
    values.push(body.kycStatus);
    changes.push(`KYC ${body.kycStatus}`);
  }
  if (updates.length === 0) return res.status(400).json({ error: 'Nothing to update.' });

  tx(() => {
    db.prepare(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`).run(...(values as any[]), user.id);
    if (body.kycStatus !== undefined && body.kycStatus !== user.kyc_status) {
      notify(user.id, 'KYC update', `Your KYC status is now: ${body.kycStatus}.`);
    }
    logActivity(req.user!.id, 'user_updated', `${user.full_name} (${user.mobile}): ${changes.join(', ')}`);
  });
  broadcastToUser(user.id, { type: 'wallet' });
  res.json({ user: serializeUser(getUserRow(user.id)!) });
});

app.post('/api/admin/users/:id/wallet', requireAdmin, (req: Request, res: Response) => {
  const user = getUserRow(Number(req.params.id));
  if (!user || user.role !== 'user') return res.status(404).json({ error: 'User not found.' });
  const body = (req.body ?? {}) as Row;
  const action = asString(body.action).toLowerCase();
  const amountPaise = body.amountPaise;
  const reason = asString(body.reason);

  if (!['add', 'deduct', 'set', 'reset'].includes(action)) {
    return res.status(400).json({ error: 'Action must be add, deduct, set or reset.' });
  }
  if (action !== 'reset' && (!isInt(amountPaise) || amountPaise < 0)) {
    return res.status(400).json({ error: 'Enter a valid amount.' });
  }
  if ((action === 'add' || action === 'deduct') && amountPaise === 0) {
    return res.status(400).json({ error: 'Amount must be greater than zero.' });
  }

  try {
    const balance = tx(() => {
      const fresh = getUserRow(user.id)!;
      let delta: number;
      let type: string;
      if (action === 'add') {
        delta = amountPaise;
        type = 'CREDIT';
      } else if (action === 'deduct') {
        if (fresh.balance_paise < amountPaise) throw new HttpError(400, 'Deduction exceeds the user balance.');
        delta = -amountPaise;
        type = 'DEBIT';
      } else if (action === 'set') {
        delta = amountPaise - fresh.balance_paise;
        type = 'ADJUSTMENT';
      } else {
        delta = -fresh.balance_paise;
        type = 'ADJUSTMENT';
      }
      const note = reason || `Admin ${action}`;
      const newBalance =
        delta === 0
          ? fresh.balance_paise
          : applyLedger(user.id, type, delta, { reference: 'ADMIN', note, adminId: req.user!.id });
      if (delta > 0) notify(user.id, 'Wallet credited', `${inr(delta)} was added to your wallet. ${reason}`.trim());
      if (delta < 0) notify(user.id, 'Wallet debited', `${inr(-delta)} was deducted from your wallet. ${reason}`.trim());
      logActivity(
        req.user!.id,
        'wallet_adjusted',
        `${action} ${inr(Math.abs(delta))} for ${user.full_name} (${user.mobile})${reason ? `: ${reason}` : ''}`,
      );
      return newBalance;
    });
    broadcastToUser(user.id, { type: 'wallet' });
    res.json({ ok: true, balancePaise: balance, user: serializeUser(getUserRow(user.id)!) });
  } catch (err) {
    handleError(res, err);
  }
});

app.post('/api/admin/users/:id/reset-password', requireAdmin, (req: Request, res: Response) => {
  const user = getUserRow(Number(req.params.id));
  if (!user || user.role !== 'user') return res.status(404).json({ error: 'User not found.' });
  const newPassword = typeof (req.body ?? {}).newPassword === 'string' ? req.body.newPassword : '';
  if (newPassword.length < 6) {
    return res.status(400).json({ error: 'New password must be at least 6 characters.' });
  }
  tx(() => {
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(newPassword), user.id);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id);
    db.prepare("UPDATE password_reset_requests SET status = 'resolved' WHERE user_id = ? AND status = 'pending'")
      .run(user.id);
    notify(user.id, 'Password reset', 'Your password was reset by the support team. Please log in with your new password.');
    logActivity(req.user!.id, 'user_password_reset', `Password reset for ${user.full_name} (${user.mobile})`);
  });
  res.json({ ok: true });
});

app.get('/api/admin/reset-requests', requireAdmin, (_req: Request, res: Response) => {
  const rows = db
    .prepare(
      `SELECT r.*, u.full_name AS user_name FROM password_reset_requests r
       JOIN users u ON u.id = r.user_id ORDER BY r.id DESC LIMIT 100`,
    )
    .all() as Row[];
  res.json({
    requests: rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      userName: r.user_name,
      mobile: r.mobile,
      status: r.status,
      createdAt: r.created_at,
    })),
  });
});

/* --------------------------- Admin: matches ------------------------------ */

function validateMatchInput(body: Row, partial: boolean): Row | string {
  const out: Row = {};
  const check = (field: string, value: unknown, valid: boolean, message: string): boolean => {
    if (value === undefined) {
      if (!partial) return false;
      return true;
    }
    if (!valid) throw new Error(message);
    out[field] = value;
    return true;
  };
  try {
    if (!check('league', body.league === undefined ? undefined : asString(body.league),
      asString(body.league).length >= 2, 'League is required.') && !partial) return 'League is required.';
    if (!check('teamA', body.teamA === undefined ? undefined : asString(body.teamA),
      asString(body.teamA).length >= 2, 'Team A is required.') && !partial) return 'Team A is required.';
    if (!check('teamB', body.teamB === undefined ? undefined : asString(body.teamB),
      asString(body.teamB).length >= 2, 'Team B is required.') && !partial) return 'Team B is required.';
    if (body.category !== undefined) {
      if (!['Fancy', 'Fixed', 'Both'].includes(body.category)) return 'Category must be Fancy, Fixed or Both.';
      out.category = body.category;
    }
    if (body.status !== undefined) {
      if (!['In-Play', 'Upcoming', 'Completed'].includes(body.status)) return 'Invalid match status.';
      out.status = body.status;
    }
    if (body.tags !== undefined) {
      if (!Array.isArray(body.tags) || body.tags.some((t: unknown) => typeof t !== 'string')) {
        return 'Tags must be a list of text labels.';
      }
      out.tags = body.tags.map((t: string) => t.trim()).filter(Boolean).slice(0, 10);
    }
    if (body.active !== undefined) {
      if (typeof body.active !== 'boolean') return 'active must be true or false.';
      out.active = body.active;
    }
    if (body.visible !== undefined) {
      if (typeof body.visible !== 'boolean') return 'visible must be true or false.';
      out.visible = body.visible;
    }
    if (body.innings !== undefined) {
      if (!isInt(body.innings) || ![1, 2].includes(body.innings)) return 'Innings must be 1 or 2.';
      out.innings = body.innings;
    }
  } catch (err) {
    return (err as Error).message;
  }
  return out;
}

function validateSessionRuns(raw: unknown): Record<number, Record<number, number>> | null | undefined {
  if (raw === undefined) return undefined;
  if (!raw || typeof raw !== 'object') return null;
  const out: Record<number, Record<number, number>> = {};
  // Accept { first: [runs x5], second: [runs x5] } or { 1: {1:8,6:48,...}, 2: {...} }.
  const milestones = [1, 6, 10, 15, 20];
  for (const [innKey, inn] of [['first', 1], ['second', 2], ['1', 1], ['2', 2]] as const) {
    const value = (raw as Row)[innKey];
    if (value === undefined) continue;
    out[inn] = out[inn] || {};
    if (Array.isArray(value)) {
      if (value.length !== milestones.length) return null;
      value.forEach((runs, i) => { out[inn][milestones[i]] = runs; });
    } else if (value && typeof value === 'object') {
      for (const milestone of milestones) {
        if (value[milestone] !== undefined) out[inn][milestone] = value[milestone];
        else if (value[String(milestone)] !== undefined) out[inn][milestone] = value[String(milestone)];
      }
    } else return null;
  }
  for (const inn of Object.values(out)) {
    for (const runs of Object.values(inn)) {
      if (!isInt(runs) || runs < 1 || runs > 1000) return null;
    }
  }
  return out;
}

app.post('/api/admin/matches', requireAdmin, (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Row;
  const input = validateMatchInput(body, false);
  if (typeof input === 'string') return res.status(400).json({ error: input });
  const scoreA = validateScore(body.scoreA, { runs: 0, wickets: 0, overs: 0 });
  const scoreB = validateScore(body.scoreB, { runs: 0, wickets: 0, overs: 0 });
  if (!scoreA || !scoreB) return res.status(400).json({ error: 'Invalid score.' });
  const sessionRuns = validateSessionRuns(body.sessionRuns);
  if (sessionRuns === null) {
    return res.status(400).json({ error: 'Session runs must be whole numbers between 1 and 1000 for each over milestone.' });
  }

  const matchId = tx(() => {
    const id = createMatchWithMarkets({
      league: input.league,
      teamA: input.teamA,
      teamB: input.teamB,
      category: input.category ?? 'Both',
      tags: input.tags ?? [],
      status: input.status ?? 'Upcoming',
      active: input.active ?? true,
      visible: input.visible ?? true,
      scoreA,
      scoreB,
      innings: input.innings ?? 1,
      sessionRuns,
    });
    logActivity(req.user!.id, 'match_created', `${input.teamA} v ${input.teamB} (${input.league})`);
    return id;
  });
  broadcastPublic({ type: 'matches' });
  const row = db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId) as Row;
  res.status(201).json({ match: serializeMatch(row) });
});

app.patch('/api/admin/matches/:id', requireAdmin, (req: Request, res: Response) => {
  const match = db.prepare('SELECT * FROM matches WHERE id = ?').get(Number(req.params.id)) as Row | undefined;
  if (!match) return res.status(404).json({ error: 'Match not found.' });
  const body = (req.body ?? {}) as Row;
  const input = validateMatchInput(body, true);
  if (typeof input === 'string') return res.status(400).json({ error: input });

  const columnMap: Record<string, string> = {
    league: 'league', teamA: 'team_a', teamB: 'team_b', category: 'category',
    status: 'status', innings: 'innings',
  };
  const updates: string[] = [];
  const values: unknown[] = [];
  for (const [field, column] of Object.entries(columnMap)) {
    if (input[field] !== undefined) {
      updates.push(`${column} = ?`);
      values.push(input[field]);
    }
  }
  if (input.tags !== undefined) {
    updates.push('tags = ?');
    values.push(JSON.stringify(input.tags));
  }
  if (input.active !== undefined) {
    updates.push('active = ?');
    values.push(input.active ? 1 : 0);
  }
  if (input.visible !== undefined) {
    updates.push('visible = ?');
    values.push(input.visible ? 1 : 0);
  }
  const scoreA = validateScore(body.scoreA, parseJson(match.score_a, { runs: 0, wickets: 0, overs: 0 }));
  const scoreB = validateScore(body.scoreB, parseJson(match.score_b, { runs: 0, wickets: 0, overs: 0 }));
  if (!scoreA || !scoreB) return res.status(400).json({ error: 'Invalid score.' });
  if (body.scoreA !== undefined) {
    updates.push('score_a = ?');
    values.push(JSON.stringify(scoreA));
  }
  if (body.scoreB !== undefined) {
    updates.push('score_b = ?');
    values.push(JSON.stringify(scoreB));
  }
  if (updates.length === 0) return res.status(400).json({ error: 'Nothing to update.' });

  tx(() => {
    db.prepare(`UPDATE matches SET ${updates.join(', ')} WHERE id = ?`).run(...(values as any[]), match.id);
    logActivity(req.user!.id, 'match_updated', `${match.team_a} v ${match.team_b}`);
  });
  broadcastPublic({ type: 'matches' });
  const row = db.prepare('SELECT * FROM matches WHERE id = ?').get(match.id) as Row;
  res.json({ match: serializeMatch(row) });
});

app.delete('/api/admin/matches/:id', requireAdmin, (req: Request, res: Response) => {
  const match = db.prepare('SELECT * FROM matches WHERE id = ?').get(Number(req.params.id)) as Row | undefined;
  if (!match) return res.status(404).json({ error: 'Match not found.' });
  tx(() => {
    db.prepare('DELETE FROM matches WHERE id = ?').run(match.id);
    logActivity(req.user!.id, 'match_deleted', `${match.team_a} v ${match.team_b} (${match.league})`);
  });
  broadcastPublic({ type: 'matches' });
  res.json({ ok: true });
});

app.post('/api/admin/matches/:id/score', requireAdmin, (req: Request, res: Response) => {
  const match = db.prepare('SELECT * FROM matches WHERE id = ?').get(Number(req.params.id)) as Row | undefined;
  if (!match) return res.status(404).json({ error: 'Match not found.' });
  const body = (req.body ?? {}) as Row;
  const scoreA = validateScore(body.scoreA, parseJson(match.score_a, { runs: 0, wickets: 0, overs: 0 }));
  const scoreB = validateScore(body.scoreB, parseJson(match.score_b, { runs: 0, wickets: 0, overs: 0 }));
  if (!scoreA || !scoreB) return res.status(400).json({ error: 'Invalid score.' });
  const innings = body.innings === undefined ? match.innings : body.innings;
  if (!isInt(innings) || ![1, 2].includes(innings)) {
    return res.status(400).json({ error: 'Innings must be 1 or 2.' });
  }
  const status = body.status === undefined ? match.status : body.status;
  if (!['In-Play', 'Upcoming', 'Completed'].includes(status)) {
    return res.status(400).json({ error: 'Invalid match status.' });
  }

  const suspended = tx(() => {
    db.prepare('UPDATE matches SET score_a = ?, score_b = ?, innings = ?, status = ? WHERE id = ?')
      .run(JSON.stringify(scoreA), JSON.stringify(scoreB), innings, status, match.id);
    // Fancy markets whose milestone over has been reached are suspended.
    const overs = innings === 1 ? scoreA.overs : scoreB.overs;
    const info = db
      .prepare(
        `UPDATE markets SET status = 'suspended'
         WHERE match_id = ? AND type = 'fancy' AND innings = ? AND milestone <= ? AND status = 'active'`,
      )
      .run(match.id, innings, overs);
    const count = Number(info.changes);
    logActivity(
      req.user!.id,
      'score_updated',
      `${match.team_a} ${scoreA.runs}/${scoreA.wickets} (${scoreA.overs}) · ${match.team_b} ${scoreB.runs}/${scoreB.wickets} (${scoreB.overs})` +
        (count > 0 ? ` · ${count} fancy market(s) suspended` : ''),
    );
    return count;
  });
  broadcastPublic({ type: 'matches' });
  const row = db.prepare('SELECT * FROM matches WHERE id = ?').get(match.id) as Row;
  res.json({ match: serializeMatch(row), suspendedMarkets: suspended });
});

/* --------------------------- Admin: markets ------------------------------ */

app.patch('/api/admin/markets/:id', requireAdmin, (req: Request, res: Response) => {
  const market = db.prepare('SELECT * FROM markets WHERE id = ?').get(Number(req.params.id)) as Row | undefined;
  if (!market) return res.status(404).json({ error: 'Market not found.' });
  if (market.status === 'settled') return res.status(400).json({ error: 'This market is already settled.' });
  const body = (req.body ?? {}) as Row;
  const updates: string[] = [];
  const values: unknown[] = [];

  if (body.status !== undefined) {
    if (!['active', 'suspended', 'locked'].includes(body.status)) {
      return res.status(400).json({ error: 'Status must be active, suspended or locked. Use settle to settle a market.' });
    }
    updates.push('status = ?');
    values.push(body.status);
  }
  if (body.selections !== undefined) {
    const selections = validateSelections(body.selections);
    if (!selections) return res.status(400).json({ error: 'All ratios must be greater than 1.00.' });
    updates.push('selections = ?');
    values.push(JSON.stringify(selections));
  }
  if (body.runsLine !== undefined) {
    if (market.type !== 'fancy') return res.status(400).json({ error: 'Runs line applies to session markets only.' });
    if (!isInt(body.runsLine) || body.runsLine < 1 || body.runsLine > 1000) {
      return res.status(400).json({ error: 'Runs line must be a whole number between 1 and 1000.' });
    }
    updates.push('runs_line = ?');
    values.push(body.runsLine);
  }
  if (updates.length === 0) return res.status(400).json({ error: 'Nothing to update.' });

  tx(() => {
    db.prepare(`UPDATE markets SET ${updates.join(', ')} WHERE id = ?`).run(...(values as any[]), market.id);
    logActivity(req.user!.id, 'market_updated', `${market.name} (market ${market.id})`);
  });
  broadcastPublic({ type: 'matches' });
  const row = db.prepare('SELECT * FROM markets WHERE id = ?').get(market.id) as Row;
  res.json({ market: serializeMarket(row) });
});

app.post('/api/admin/markets/bulk-ratios', requireAdmin, (req: Request, res: Response) => {
  const updates = (req.body ?? {}).updates;
  if (!Array.isArray(updates) || updates.length === 0) {
    return res.status(400).json({ error: 'Provide a list of market ratio updates.' });
  }
  try {
    tx(() => {
      for (const update of updates) {
        if (!update || !isInt(update.marketId)) throw new HttpError(400, 'Each update needs a marketId.');
        const market = db.prepare('SELECT * FROM markets WHERE id = ?').get(update.marketId) as Row | undefined;
        if (!market) throw new HttpError(404, `Market ${update.marketId} not found.`);
        if (market.status === 'settled') throw new HttpError(400, `Market ${update.marketId} is already settled.`);
        const selections = validateSelections(update.selections);
        if (!selections) throw new HttpError(400, 'All ratios must be greater than 1.00.');
        if (update.runsLine !== undefined) {
          if (market.type !== 'fancy') throw new HttpError(400, 'Runs line applies to session markets only.');
          if (!isInt(update.runsLine) || update.runsLine < 1 || update.runsLine > 1000) {
            throw new HttpError(400, 'Runs line must be a whole number between 1 and 1000.');
          }
          db.prepare('UPDATE markets SET selections = ?, runs_line = ? WHERE id = ?')
            .run(JSON.stringify(selections), update.runsLine, market.id);
        } else {
          db.prepare('UPDATE markets SET selections = ? WHERE id = ?')
            .run(JSON.stringify(selections), market.id);
        }
      }
      logActivity(req.user!.id, 'ratios_bulk_updated', `${updates.length} market(s) updated`);
    });
  } catch (err) {
    return handleError(res, err);
  }
  broadcastPublic({ type: 'matches' });
  res.json({ ok: true, updated: updates.length });
});

app.post('/api/admin/markets/:id/settle', requireAdmin, (req: Request, res: Response) => {
  const market = db.prepare('SELECT * FROM markets WHERE id = ?').get(Number(req.params.id)) as Row | undefined;
  if (!market) return res.status(404).json({ error: 'Market not found.' });
  if (market.status === 'settled') return res.status(400).json({ error: 'This market is already settled.' });
  const body = (req.body ?? {}) as Row;
  const outcomeKey = asString(body.outcomeKey);
  const result = asString(body.result).toUpperCase();
  if (!outcomeKey && !['PASS', 'FAIL'].includes(result)) {
    return res.status(400).json({ error: 'Provide outcomeKey (winning selection) or result PASS/FAIL.' });
  }
  if (outcomeKey && market.type === 'fancy' && !['BACK', 'LAY', 'YES', 'NO'].includes(outcomeKey.toUpperCase())) {
    return res.status(400).json({ error: 'Session outcome must be BACK (runs line reached) or LAY (below the runs line).' });
  }
  if (outcomeKey && market.type !== 'fancy') {
    const selections = parseJson<Selection[]>(market.selections, []);
    if (!selections.some((s) => s.key === outcomeKey)) {
      return res.status(400).json({ error: 'Outcome selection not found in this market.' });
    }
  }

  const betPasses = (bet: Row): boolean => {
    if (!outcomeKey) return result === 'PASS';
    if (market.type === 'fancy') {
      const outcomeSide = outcomeKey.toUpperCase() === 'YES' ? 'BACK'
        : outcomeKey.toUpperCase() === 'NO' ? 'LAY' : outcomeKey.toUpperCase();
      const betSide = bet.side === 'YES' ? 'BACK' : bet.side === 'NO' ? 'LAY' : bet.side;
      return betSide === outcomeSide;
    }
    const onOutcome = bet.selection_key === outcomeKey;
    return onOutcome ? bet.side === 'BACK' : bet.side === 'LAY';
  };

  const summary = tx(() => {
    const bets = db
      .prepare("SELECT * FROM bets WHERE market_id = ? AND status = 'PENDING'")
      .all(market.id) as Row[];
    let totalCredited = 0;
    const affectedUsers = new Set<number>();
    for (const bet of bets) {
      const pass = betPasses(bet);
      const credit = pass ? bet.liability_paise + bet.potential_profit_paise : 0;
      db.prepare('UPDATE bets SET status = ?, settled_at = ? WHERE id = ?')
        .run(pass ? 'PASS' : 'FAIL', nowIso(), bet.id);
      applyLedger(bet.user_id, 'SETTLEMENT', credit, {
        reference: `BET-${bet.id}`,
        note: `${pass ? 'PASS' : 'FAIL'} · ${bet.side} ${bet.selection_label} · ${bet.market_name} · ${bet.match_label}`,
        adminId: req.user!.id,
      });
      notify(
        bet.user_id,
        pass ? 'Bet passed' : 'Bet failed',
        pass
          ? `${bet.market_name} (${bet.match_label}) passed. ${inr(credit)} credited to your wallet.`
          : `${bet.market_name} (${bet.match_label}) did not pass.`,
      );
      totalCredited += credit;
      affectedUsers.add(bet.user_id);
    }
    db.prepare("UPDATE markets SET status = 'settled' WHERE id = ?").run(market.id);
    logActivity(
      req.user!.id,
      'market_settled',
      `${market.name} settled (${outcomeKey ? `outcome ${outcomeKey}` : result}): ${bets.length} bet(s), ${inr(totalCredited)} credited`,
    );
    return { settledBets: bets.length, totalCreditedPaise: totalCredited, affectedUsers: [...affectedUsers] };
  });

  for (const userId of summary.affectedUsers) broadcastToUser(userId, { type: 'wallet' });
  broadcastPublic({ type: 'matches' });
  const row = db.prepare('SELECT * FROM markets WHERE id = ?').get(market.id) as Row;
  res.json({
    ok: true,
    market: serializeMarket(row),
    settledBets: summary.settledBets,
    totalCreditedPaise: summary.totalCreditedPaise,
  });
});

/* ------------------------- Admin: withdrawals ---------------------------- */

app.get('/api/admin/withdrawals', requireAdmin, (_req: Request, res: Response) => {
  const rows = db
    .prepare(
      `SELECT w.*, u.full_name AS user_name, u.mobile AS user_mobile
       FROM withdrawals w JOIN users u ON u.id = w.user_id ORDER BY w.id DESC LIMIT 200`,
    )
    .all() as Row[];
  res.json({ withdrawals: rows.map(serializeWithdrawal) });
});

app.post('/api/admin/withdrawals/:id/decision', requireAdmin, (req: Request, res: Response) => {
  const withdrawal = db
    .prepare('SELECT * FROM withdrawals WHERE id = ?')
    .get(Number(req.params.id)) as Row | undefined;
  if (!withdrawal) return res.status(404).json({ error: 'Withdrawal not found.' });
  const body = (req.body ?? {}) as Row;
  const decision = asString(body.decision).toLowerCase();
  const note = asString(body.note);
  if (!['approve', 'reject'].includes(decision)) {
    return res.status(400).json({ error: 'Decision must be approve or reject.' });
  }
  if (withdrawal.status !== 'PENDING') {
    return res.status(400).json({ error: 'This withdrawal has already been decided.' });
  }

  tx(() => {
    if (decision === 'approve') {
      db.prepare("UPDATE withdrawals SET status = 'APPROVED', note = ?, decided_by = ?, decided_at = ? WHERE id = ?")
        .run(note, req.user!.id, nowIso(), withdrawal.id);
      notify(
        withdrawal.user_id,
        'Withdrawal approved',
        `Your withdrawal of ${inr(withdrawal.amount_paise)} was approved. Payout is pending with the payment provider.`,
      );
    } else {
      db.prepare("UPDATE withdrawals SET status = 'REJECTED', note = ?, decided_by = ?, decided_at = ? WHERE id = ?")
        .run(note, req.user!.id, nowIso(), withdrawal.id);
      applyLedger(withdrawal.user_id, 'REFUND', withdrawal.amount_paise, {
        reference: `WD-${withdrawal.id}`,
        note: note || 'Withdrawal rejected — amount refunded',
        adminId: req.user!.id,
      });
      notify(
        withdrawal.user_id,
        'Withdrawal rejected',
        `Your withdrawal of ${inr(withdrawal.amount_paise)} was rejected and refunded to your wallet.${note ? ` ${note}` : ''}`,
      );
    }
    logActivity(
      req.user!.id,
      decision === 'approve' ? 'withdrawal_approved' : 'withdrawal_rejected',
      `WD-${withdrawal.id} ${inr(withdrawal.amount_paise)}${note ? `: ${note}` : ''}`,
    );
  });
  broadcastToUser(withdrawal.user_id, { type: 'withdrawal' });
  broadcastToUser(withdrawal.user_id, { type: 'wallet' });
  const row = db
    .prepare(
      `SELECT w.*, u.full_name AS user_name, u.mobile AS user_mobile
       FROM withdrawals w JOIN users u ON u.id = w.user_id WHERE w.id = ?`,
    )
    .get(withdrawal.id) as Row;
  res.json({ withdrawal: serializeWithdrawal(row) });
});

/* --------------------- Admin: transactions / logs ------------------------ */

app.get('/api/admin/transactions', requireAdmin, (req: Request, res: Response) => {
  const search = asString(req.query.search as string | undefined);
  const type = asString(req.query.type as string | undefined).toUpperCase();
  const clauses: string[] = [];
  const values: unknown[] = [];
  if (type) {
    if (!['CREDIT', 'DEBIT', 'BET', 'SETTLEMENT', 'WITHDRAWAL', 'REFUND', 'ADJUSTMENT'].includes(type)) {
      return res.status(400).json({ error: 'Invalid transaction type.' });
    }
    clauses.push('t.type = ?');
    values.push(type);
  }
  if (search) {
    clauses.push('(u.full_name LIKE ? OR u.mobile LIKE ? OR t.reference LIKE ? OR t.note LIKE ?)');
    values.push(`%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`);
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const rows = db
    .prepare(
      `SELECT t.*, u.full_name AS user_name, u.mobile AS user_mobile
       FROM transactions t JOIN users u ON u.id = t.user_id ${where}
       ORDER BY t.id DESC LIMIT 200`,
    )
    .all(...(values as any[])) as Row[];
  res.json({ transactions: rows.map(serializeTransaction) });
});

app.get('/api/admin/logs', requireAdmin, (_req: Request, res: Response) => {
  const rows = db
    .prepare(
      `SELECT l.*, u.full_name AS admin_name FROM activity_logs l
       LEFT JOIN users u ON u.id = l.admin_id ORDER BY l.id DESC LIMIT 200`,
    )
    .all() as Row[];
  res.json({ logs: rows.map(serializeLog) });
});

/* ------------------------- Admin: settings etc. -------------------------- */

app.get('/api/admin/settings', requireAdmin, (_req: Request, res: Response) => {
  res.json({ settings: getSettings() });
});

app.put('/api/admin/settings', requireAdmin, (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Row;
  const current = getSettings();
  const next: Partial<Settings> = {};
  const intFields: (keyof Settings)[] = [
    'minWithdrawalPaise', 'maxWithdrawalPaise', 'welcomeBalancePaise',
    'kycThresholdPaise', 'minStakePaise', 'maxStakePaise',
  ];
  for (const field of intFields) {
    if (body[field] !== undefined) {
      if (!isInt(body[field]) || body[field] < 0) {
        return res.status(400).json({ error: `${field} must be a non-negative amount in paise.` });
      }
      (next as Row)[field] = body[field];
    }
  }
  if (body.announcement !== undefined) {
    if (typeof body.announcement !== 'string' || body.announcement.length > 500) {
      return res.status(400).json({ error: 'Announcement must be text up to 500 characters.' });
    }
    next.announcement = body.announcement.trim();
  }
  const merged = { ...current, ...next };
  if (merged.minWithdrawalPaise > merged.maxWithdrawalPaise) {
    return res.status(400).json({ error: 'Minimum withdrawal cannot exceed maximum withdrawal.' });
  }
  if (merged.minStakePaise > merged.maxStakePaise) {
    return res.status(400).json({ error: 'Minimum stake cannot exceed maximum stake.' });
  }
  const settings = tx(() => {
    const saved = saveSettings(next);
    logActivity(req.user!.id, 'settings_updated', Object.keys(next).join(', ') || 'no changes');
    return saved;
  });
  broadcastPublic({ type: 'settings' });
  if (next.announcement !== undefined) broadcastPublic({ type: 'announcement' });
  res.json({ settings });
});

app.post('/api/admin/announce', requireAdmin, (req: Request, res: Response) => {
  const message = asString((req.body ?? {}).message);
  if (!message || message.length > 500) {
    return res.status(400).json({ error: 'Announcement message is required (max 500 characters).' });
  }
  tx(() => {
    const users = db.prepare("SELECT id FROM users WHERE role = 'user'").all() as Row[];
    for (const user of users) notify(user.id, 'Announcement', message);
    saveSettings({ announcement: message });
    logActivity(req.user!.id, 'announcement_sent', message);
  });
  broadcastPublic({ type: 'announcement' });
  broadcastPublic({ type: 'settings' });
  res.json({ ok: true });
});

app.post('/api/admin/password', requireAdmin, (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Row;
  const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
  const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
  if (newPassword.length < 4) {
    return res.status(400).json({ error: 'New password must be at least 4 characters.' });
  }
  if (!verifyPassword(currentPassword, req.user!.password_hash)) {
    return res.status(400).json({ error: 'Current password is incorrect.' });
  }
  tx(() => {
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(newPassword), req.user!.id);
    logActivity(req.user!.id, 'admin_password_changed', 'Admin changed own password');
  });
  res.json({ ok: true });
});

/* ------------------------- Static frontend / 404 ------------------------- */

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distDir = path.join(rootDir, 'dist');
const distIndex = path.join(distDir, 'index.html');

if (fs.existsSync(distIndex)) {
  app.use(express.static(distDir));
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.method === 'GET' && !req.path.startsWith('/api/')) {
      return res.sendFile(distIndex);
    }
    next();
  });
} else {
  app.get('/', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      service: 'MEGA BOOK API',
      message: 'Frontend build not found. Run npm run build, or use npm run dev for development.',
    });
  });
}

app.use('/api', (_req: Request, res: Response) => {
  res.status(404).json({ error: 'Not found.' });
});

// eslint-disable-next-line @typescript-eslint/no-unused-vars
app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  if ((err as Row).type === 'entity.parse.failed' || err instanceof SyntaxError) {
    return res.status(400).json({ error: 'Invalid JSON body.' });
  }
  console.error(err);
  res.status(500).json({ error: 'Something went wrong. Please try again.' });
});

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function handleError(res: Response, err: unknown): void {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  console.error(err);
  res.status(500).json({ error: 'Something went wrong. Please try again.' });
}

app.listen(PORT, '0.0.0.0', () => {
  console.log(`MEGA BOOK server listening on http://0.0.0.0:${PORT}`);
});
