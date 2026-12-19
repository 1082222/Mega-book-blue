import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { hashPassword, maskAccount, maskUpi, nowIso, parseJson } from './utils.ts';

export type Row = Record<string, any>;

export interface Settings {
  minWithdrawalPaise: number;
  maxWithdrawalPaise: number;
  welcomeBalancePaise: number;
  kycThresholdPaise: number;
  announcement: string;
  minStakePaise: number;
  maxStakePaise: number;
}

export const DEFAULT_SETTINGS: Settings = {
  minWithdrawalPaise: 10_000, // ₹100
  maxWithdrawalPaise: 10_000_000, // ₹100,000
  welcomeBalancePaise: 0,
  kycThresholdPaise: 5_000_000, // ₹50,000
  announcement: '',
  minStakePaise: 1_000, // ₹10
  maxStakePaise: 10_000_000, // ₹100,000
};

export interface Score {
  runs: number;
  wickets: number;
  overs: number;
}

export interface Selection {
  key: string;
  label: string;
  back?: number | null;
  lay?: number | null;
  yes?: number | null;
  no?: number | null;
}

const dbPath = process.env.DB_PATH || './data/mega-book.db';
fs.mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });

export const db = new DatabaseSync(dbPath);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA busy_timeout = 5000;');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  full_name TEXT NOT NULL,
  country_code TEXT NOT NULL DEFAULT '+91',
  mobile TEXT UNIQUE,
  login_id TEXT UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user','admin')),
  balance_paise INTEGER NOT NULL DEFAULT 0,
  kyc_status TEXT NOT NULL DEFAULT 'not_started'
    CHECK (kyc_status IN ('not_started','pending','approved','rejected')),
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS matches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  league TEXT NOT NULL,
  team_a TEXT NOT NULL,
  team_b TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'Both' CHECK (category IN ('Fancy','Fixed','Both')),
  tags TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'Upcoming' CHECK (status IN ('In-Play','Upcoming','Completed')),
  active INTEGER NOT NULL DEFAULT 1,
  visible INTEGER NOT NULL DEFAULT 1,
  score_a TEXT NOT NULL DEFAULT '{"runs":0,"wickets":0,"overs":0}',
  score_b TEXT NOT NULL DEFAULT '{"runs":0,"wickets":0,"overs":0}',
  innings INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS markets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  match_id INTEGER NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('match_winner','toss_winner','fancy')),
  innings INTEGER NOT NULL DEFAULT 0,
  milestone INTEGER NOT NULL DEFAULT 0,
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active','suspended','locked','settled')),
  selections TEXT NOT NULL DEFAULT '[]',
  runs_line INTEGER,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_markets_match ON markets(match_id);
CREATE TABLE IF NOT EXISTS bets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  match_id INTEGER NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  market_id INTEGER NOT NULL REFERENCES markets(id) ON DELETE CASCADE,
  selection_key TEXT NOT NULL,
  selection_label TEXT NOT NULL,
  match_label TEXT NOT NULL,
  market_name TEXT NOT NULL,
  side TEXT NOT NULL CHECK (side IN ('BACK','LAY','YES','NO')),
  ratio REAL NOT NULL,
  runs_line INTEGER,
  stake_paise INTEGER NOT NULL,
  liability_paise INTEGER NOT NULL,
  potential_profit_paise INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','PASS','FAIL')),
  idempotency_key TEXT NOT NULL,
  created_at TEXT NOT NULL,
  settled_at TEXT,
  UNIQUE (user_id, idempotency_key)
);
CREATE INDEX IF NOT EXISTS idx_bets_user ON bets(user_id);
CREATE INDEX IF NOT EXISTS idx_bets_market ON bets(market_id);
CREATE TABLE IF NOT EXISTS transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN
    ('CREDIT','DEBIT','BET','SETTLEMENT','WITHDRAWAL','REFUND','ADJUSTMENT')),
  amount_paise INTEGER NOT NULL,
  balance_after_paise INTEGER NOT NULL,
  reference TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  admin_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_tx_user ON transactions(user_id);
CREATE TABLE IF NOT EXISTS withdrawals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount_paise INTEGER NOT NULL,
  method TEXT NOT NULL CHECK (method IN ('UPI','BANK')),
  upi_id TEXT,
  holder TEXT,
  bank TEXT,
  account_number TEXT,
  ifsc TEXT,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','APPROVED','REJECTED')),
  note TEXT NOT NULL DEFAULT '',
  decided_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  decided_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_withdrawals_user ON withdrawals(user_id);
CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  is_read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id);
CREATE TABLE IF NOT EXISTS activity_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  admin_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  details TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS password_reset_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  mobile TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','resolved')),
  created_at TEXT NOT NULL
);
`);

/* Migrations for databases created before session runs lines existed. */
function addColumnIfMissing(table: string, column: string, ddl: string): void {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Row[];
  if (!cols.some((c) => c.name === column)) db.exec(ddl);
}
addColumnIfMissing('markets', 'runs_line', 'ALTER TABLE markets ADD COLUMN runs_line INTEGER');
addColumnIfMissing('bets', 'runs_line', 'ALTER TABLE bets ADD COLUMN runs_line INTEGER');

export const SESSION_DEFAULT_RUNS: Record<number, number> = {
  1: 8, 6: 48, 10: 78, 15: 118, 20: 162,
};
// Backfill runs lines for pre-existing session markets.
for (const [milestone, runs] of Object.entries(SESSION_DEFAULT_RUNS)) {
  db.prepare(
    "UPDATE markets SET runs_line = ? WHERE type = 'fancy' AND milestone = ? AND runs_line IS NULL",
  ).run(runs, Number(milestone));
}

/** Run fn inside an immediate write transaction; roll back on throw. */
export function tx<T>(fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      /* already rolled back */
    }
    throw err;
  }
}

export function getSettings(): Settings {
  const rows = db.prepare('SELECT key, value FROM settings').all() as Row[];
  const out: Settings = { ...DEFAULT_SETTINGS };
  for (const row of rows) {
    if (row.key in out) {
      (out as any)[row.key] = parseJson(row.value, (out as any)[row.key]);
    }
  }
  return out;
}

export function saveSettings(partial: Partial<Settings>): Settings {
  const stmt = db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
  );
  for (const [key, value] of Object.entries(partial)) {
    if (key in DEFAULT_SETTINGS) stmt.run(key, JSON.stringify(value));
  }
  return getSettings();
}

export function logActivity(adminId: number | null, action: string, details = ''): void {
  db.prepare('INSERT INTO activity_logs (admin_id, action, details, created_at) VALUES (?, ?, ?, ?)')
    .run(adminId, action, details, nowIso());
}

export function notify(userId: number, title: string, body = ''): void {
  db.prepare('INSERT INTO notifications (user_id, title, body, is_read, created_at) VALUES (?, ?, ?, 0, ?)')
    .run(userId, title, body, nowIso());
}

export function notifyAdmins(title: string, body = ''): void {
  const admins = db.prepare("SELECT id FROM users WHERE role = 'admin'").all() as Row[];
  for (const admin of admins) notify(admin.id, title, body);
}

/**
 * Apply a signed ledger entry and update the cached balance atomically.
 * Must be called inside tx(). Returns the new balance in paise.
 */
export function applyLedger(
  userId: number,
  type: string,
  amountPaise: number,
  opts: { reference?: string; note?: string; adminId?: number | null } = {},
): number {
  const user = db.prepare('SELECT balance_paise FROM users WHERE id = ?').get(userId) as Row | undefined;
  if (!user) throw new Error('User not found');
  const balanceAfter = user.balance_paise + amountPaise;
  if (balanceAfter < 0) throw new Error('Insufficient balance');
  db.prepare('UPDATE users SET balance_paise = ? WHERE id = ?').run(balanceAfter, userId);
  db.prepare(
    `INSERT INTO transactions (user_id, type, amount_paise, balance_after_paise, reference, note, admin_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(userId, type, amountPaise, balanceAfter, opts.reference ?? '', opts.note ?? '', opts.adminId ?? null, nowIso());
  return balanceAfter;
}

/* ------------------------------ Serializers ------------------------------ */

export function serializeUser(row: Row): Row {
  const credits = db
    .prepare(
      `SELECT COALESCE(SUM(amount_paise), 0) AS total FROM transactions
       WHERE user_id = ? AND type IN ('CREDIT','ADJUSTMENT') AND amount_paise > 0`,
    )
    .get(row.id) as Row;
  const withdrawals = db
    .prepare(
      `SELECT COALESCE(SUM(amount_paise), 0) AS total FROM withdrawals
       WHERE user_id = ? AND status != 'REJECTED'`,
    )
    .get(row.id) as Row;
  return {
    id: row.id,
    fullName: row.full_name,
    mobile: row.mobile,
    countryCode: row.country_code,
    role: row.role,
    balancePaise: row.balance_paise,
    totalCreditsPaise: credits.total,
    totalWithdrawalsPaise: withdrawals.total,
    kycStatus: row.kyc_status,
    active: row.active === 1,
    createdAt: row.created_at,
  };
}

export function getUserRow(id: number): Row | undefined {
  return db.prepare('SELECT * FROM users WHERE id = ?').get(id) as Row | undefined;
}

export function serializeMarket(row: Row): Row {
  const selections = parseJson<Selection[]>(row.selections, []).map((sel) => {
    if (row.type !== 'fancy') return sel;
    // Normalise legacy YES/NO session selections to BACK/LAY.
    return {
      key: 'session',
      label: sel.label && sel.label !== 'YES' && sel.label !== 'NO' ? sel.label : 'Session',
      back: sel.back ?? sel.yes ?? null,
      lay: sel.lay ?? sel.no ?? null,
    };
  });
  return {
    id: row.id,
    matchId: row.match_id,
    type: row.type,
    innings: row.innings,
    milestone: row.milestone,
    name: row.name,
    status: row.status,
    runsLine: row.runs_line ?? (row.type === 'fancy' ? SESSION_DEFAULT_RUNS[row.milestone] ?? null : null),
    selections,
    createdAt: row.created_at,
  };
}

export function serializeMatch(row: Row, includeMarkets = true): Row {
  const match: Row = {
    id: row.id,
    league: row.league,
    teamA: row.team_a,
    teamB: row.team_b,
    category: row.category,
    tags: parseJson<string[]>(row.tags, []),
    status: row.status,
    active: row.active === 1,
    visible: row.visible === 1,
    scoreA: parseJson<Score>(row.score_a, { runs: 0, wickets: 0, overs: 0 }),
    scoreB: parseJson<Score>(row.score_b, { runs: 0, wickets: 0, overs: 0 }),
    innings: row.innings,
    createdAt: row.created_at,
  };
  if (includeMarkets) {
    const markets = db
      .prepare('SELECT * FROM markets WHERE match_id = ? ORDER BY id')
      .all(row.id) as Row[];
    match.markets = markets.map(serializeMarket);
  }
  return match;
}

export function serializeBet(row: Row): Row {
  return {
    id: row.id,
    userId: row.user_id,
    matchId: row.match_id,
    marketId: row.market_id,
    selectionKey: row.selection_key,
    selectionLabel: row.selection_label,
    matchLabel: row.match_label,
    marketName: row.market_name,
    side: row.side,
    ratio: row.ratio,
    runsLine: row.runs_line ?? null,
    stakePaise: row.stake_paise,
    liabilityPaise: row.liability_paise,
    potentialProfitPaise: row.potential_profit_paise,
    status: row.status,
    createdAt: row.created_at,
    settledAt: row.settled_at,
  };
}

export function serializeTransaction(row: Row): Row {
  return {
    id: row.id,
    userId: row.user_id,
    userName: row.user_name ?? undefined,
    userMobile: row.user_mobile ?? undefined,
    type: row.type,
    amountPaise: row.amount_paise,
    balanceAfterPaise: row.balance_after_paise,
    reference: row.reference,
    note: row.note,
    adminId: row.admin_id,
    createdAt: row.created_at,
  };
}

/** Withdrawals are always returned with masked destination details. */
export function serializeWithdrawal(row: Row): Row {
  const destinationMasked =
    row.method === 'UPI'
      ? maskUpi(row.upi_id)
      : `${maskAccount(row.account_number)} · ${row.ifsc ?? ''}`.trim();
  return {
    id: row.id,
    userId: row.user_id,
    userName: row.user_name ?? undefined,
    userMobile: row.user_mobile ?? undefined,
    amountPaise: row.amount_paise,
    method: row.method,
    destinationMasked,
    upiIdMasked: row.method === 'UPI' ? maskUpi(row.upi_id) : null,
    accountNumberMasked: row.method === 'BANK' ? maskAccount(row.account_number) : null,
    holder: row.method === 'BANK' ? row.holder : null,
    bank: row.method === 'BANK' ? row.bank : null,
    ifsc: row.method === 'BANK' ? row.ifsc : null,
    status: row.status,
    note: row.note,
    createdAt: row.created_at,
    decidedAt: row.decided_at,
  };
}

export function serializeNotification(row: Row): Row {
  return {
    id: row.id,
    userId: row.user_id,
    title: row.title,
    body: row.body,
    isRead: row.is_read === 1,
    createdAt: row.created_at,
  };
}

/* --------------------------- Match creation ------------------------------ */

export interface NewMatch {
  league: string;
  teamA: string;
  teamB: string;
  category: string;
  tags: string[];
  status: string;
  active: boolean;
  visible: boolean;
  scoreA: Score;
  scoreB: Score;
  innings: number;
  /** Admin-entered session runs lines, keyed by innings then milestone. */
  sessionRuns?: Record<number, Record<number, number>>;
}

const FANCY_MILESTONES = [1, 6, 10, 15, 20];

/** Insert a match plus its 12 standard markets. Call inside tx(). */
export function createMatchWithMarkets(input: NewMatch): number {
  const info = db
    .prepare(
      `INSERT INTO matches (league, team_a, team_b, category, tags, status, active, visible,
        score_a, score_b, innings, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      input.league,
      input.teamA,
      input.teamB,
      input.category,
      JSON.stringify(input.tags),
      input.status,
      input.active ? 1 : 0,
      input.visible ? 1 : 0,
      JSON.stringify(input.scoreA),
      JSON.stringify(input.scoreB),
      input.innings,
      nowIso(),
    );
  const matchId = Number(info.lastInsertRowid);
  const insertMarket = db.prepare(
    `INSERT INTO markets (match_id, type, innings, milestone, name, status, selections, runs_line, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const teamSelections = (backA: number, layA: number, backB: number, layB: number): Selection[] => [
    { key: 'teamA', label: input.teamA, back: backA, lay: layA },
    { key: 'teamB', label: input.teamB, back: backB, lay: layB },
  ];
  insertMarket.run(matchId, 'match_winner', 0, 0, 'Match Winner', 'active',
    JSON.stringify(teamSelections(1.85, 1.95, 1.95, 2.05)), null, nowIso());
  insertMarket.run(matchId, 'toss_winner', 0, 0, 'Toss Winner', 'active',
    JSON.stringify(teamSelections(1.9, 2.0, 1.9, 2.0)), null, nowIso());
  for (const innings of [1, 2]) {
    const overs = innings === 1 ? input.scoreA.overs : input.scoreB.overs;
    for (const milestone of FANCY_MILESTONES) {
      const alreadyPassed = input.innings === innings && milestone <= overs;
      const selections: Selection[] = [{ key: 'session', label: 'Session', back: 1.9, lay: 1.9 }];
      const runsLine = input.sessionRuns?.[innings]?.[milestone] ?? SESSION_DEFAULT_RUNS[milestone];
      insertMarket.run(
        matchId,
        'fancy',
        innings,
        milestone,
        `${innings === 1 ? '1st' : '2nd'} Innings ${milestone} Over`,
        alreadyPassed ? 'suspended' : 'active',
        JSON.stringify(selections),
        runsLine,
        nowIso(),
      );
    }
  }
  return matchId;
}

/* -------------------------------- Seeding -------------------------------- */

function seedAdmin(): void {
  const existing = db.prepare("SELECT id FROM users WHERE role = 'admin' LIMIT 1").get() as Row | undefined;
  if (existing) return;
  const loginId = process.env.ADMIN_LOGIN_ID?.trim();
  const password = process.env.ADMIN_PASSWORD;
  const missing = [
    ...(!loginId ? ['ADMIN_LOGIN_ID'] : []),
    ...(!password ? ['ADMIN_PASSWORD'] : []),
  ];
  if (missing.length > 0) {
    throw new Error(
      `Cannot seed the admin account: missing required environment variable(s): ${missing.join(', ')}. ` +
        'Set ADMIN_LOGIN_ID and ADMIN_PASSWORD in the server environment before first boot. ' +
        'There are no default admin credentials.',
    );
  }
  db.prepare(
    `INSERT INTO users (full_name, country_code, mobile, login_id, password_hash, role,
      balance_paise, kyc_status, active, created_at)
     VALUES ('Admin', '+91', NULL, ?, ?, 'admin', 0, 'approved', 1, ?)`,
  ).run(loginId as string, hashPassword(password as string), nowIso());
}

function seedMatches(): void {
  const count = db.prepare('SELECT COUNT(*) AS c FROM matches').get() as Row;
  if (count.c > 0) return;
  const seeds: NewMatch[] = [
    {
      league: 'International Cricket',
      teamA: 'India',
      teamB: 'Australia',
      category: 'Both',
      tags: ['In-Play', 'Today'],
      status: 'In-Play',
      active: true,
      visible: true,
      scoreA: { runs: 186, wickets: 4, overs: 32.4 },
      scoreB: { runs: 0, wickets: 0, overs: 0 },
      innings: 1,
    },
    {
      league: 'T20 Leagues',
      teamA: 'Mumbai Indians',
      teamB: 'Chennai Super Kings',
      category: 'Both',
      tags: ['In-Play', 'Champion'],
      status: 'In-Play',
      active: true,
      visible: true,
      scoreA: { runs: 142, wickets: 6, overs: 16.2 },
      scoreB: { runs: 0, wickets: 0, overs: 0 },
      innings: 1,
    },
    {
      league: 'Test Matches',
      teamA: 'England',
      teamB: 'New Zealand',
      category: 'Both',
      tags: ['Early'],
      status: 'Upcoming',
      active: true,
      visible: true,
      scoreA: { runs: 0, wickets: 0, overs: 0 },
      scoreB: { runs: 0, wickets: 0, overs: 0 },
      innings: 1,
    },
    {
      league: 'One Day Matches',
      teamA: 'Pakistan',
      teamB: 'Sri Lanka',
      category: 'Both',
      tags: ['Today', 'Other Competitions'],
      status: 'Upcoming',
      active: true,
      visible: true,
      scoreA: { runs: 0, wickets: 0, overs: 0 },
      scoreB: { runs: 0, wickets: 0, overs: 0 },
      innings: 1,
    },
  ];
  tx(() => {
    for (const seed of seeds) createMatchWithMarkets(seed);
  });
}

seedAdmin();
seedMatches();
