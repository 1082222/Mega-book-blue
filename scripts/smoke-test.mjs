/**
 * MEGA BOOK smoke test.
 * Spawns the server on a test port with a temporary database and exercises
 * the core flows end to end. Requires ADMIN_LOGIN_ID and ADMIN_PASSWORD
 * in the environment (the values the test server will be seeded with).
 *
 * Usage: ADMIN_LOGIN_ID=... ADMIN_PASSWORD=... npm test
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 3107;
const BASE = `http://127.0.0.1:${PORT}`;

const adminLoginId = process.env.ADMIN_LOGIN_ID;
const adminPassword = process.env.ADMIN_PASSWORD;
if (!adminLoginId || !adminPassword) {
  console.error('FAIL  ADMIN_LOGIN_ID and ADMIN_PASSWORD must be set in the environment to run the smoke test.');
  process.exit(1);
}

let passed = 0;
let failed = 0;
function check(name, condition, detail = '') {
  if (condition) {
    passed += 1;
    console.log(`PASS  ${name}`);
  } else {
    failed += 1;
    console.log(`FAIL  ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

/** Tiny cookie-aware HTTP client. */
function makeClient() {
  const jar = new Map();
  let csrfToken = null;
  async function request(method, urlPath, body) {
    const headers = {};
    if (jar.size > 0) {
      headers.cookie = [...jar.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
    }
    if (method !== 'GET' && csrfToken) headers['x-csrf-token'] = csrfToken;
    if (body !== undefined) headers['content-type'] = 'application/json';
    const res = await fetch(`${BASE}${urlPath}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    for (const setCookie of res.headers.getSetCookie()) {
      const [pair] = setCookie.split(';');
      const eq = pair.indexOf('=');
      if (eq > 0) jar.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
    }
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      /* non-JSON response */
    }
    return { status: res.status, json, text };
  }
  return {
    get: (p) => request('GET', p),
    post: (p, b) => request('POST', p, b ?? {}),
    patch: (p, b) => request('PATCH', p, b ?? {}),
    async bootstrap() {
      const res = await request('GET', '/api/bootstrap');
      csrfToken = res.json?.csrfToken ?? null;
      return res;
    },
    cookieHeader() {
      return [...jar.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
    },
  };
}

function startServer(dbPath) {
  const tsxBin = path.join(rootDir, 'node_modules', '.bin', 'tsx');
  const child = spawn(tsxBin, ['server/index.ts'], {
    cwd: rootDir,
    env: {
      ...process.env,
      PORT: String(PORT),
      DB_PATH: dbPath,
      ADMIN_LOGIN_ID: adminLoginId,
      ADMIN_PASSWORD: adminPassword,
      NODE_ENV: 'production',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', () => {});
  child.stderr.on('data', (chunk) => process.stderr.write(`[server] ${chunk}`));
  return child;
}

async function waitForHealth(timeoutMs = 30_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${BASE}/api/health`);
      if (res.ok) return true;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

async function stopServer(child) {
  if (!child || child.exitCode !== null) return;
  child.kill('SIGTERM');
  await Promise.race([
    new Promise((r) => child.once('exit', r)),
    new Promise((r) => setTimeout(r, 5_000)).then(() => child.kill('SIGKILL')),
  ]);
}

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mega-book-smoke-'));
const dbPath = path.join(tmpDir, 'smoke.db');
let server = null;

try {
  server = startServer(dbPath);
  check('server boots and health responds', await waitForHealth());

  const health = await fetch(`${BASE}/api/health`).then((r) => r.json());
  check('health returns ok', health.ok === true);

  const user = makeClient();
  const boot = await user.bootstrap();
  check('bootstrap returns csrf token', typeof boot.json?.csrfToken === 'string' && boot.json.csrfToken.length >= 32);
  check('bootstrap settings present', typeof boot.json?.settings?.minWithdrawalPaise === 'number');

  const mobile = '9876543210';
  const signup = await user.post('/api/auth/signup', {
    fullName: 'Smoke Tester',
    countryCode: '+91',
    mobile,
    password: 'secret123',
    confirmPassword: 'secret123',
    ageConfirmed: true,
  });
  check('signup succeeds and auto-logs in', signup.status === 201 && signup.json?.user?.mobile === mobile, `status ${signup.status}`);
  const userId = signup.json?.user?.id;

  const dupe = await makeClient().bootstrap().then(async () => {
    const c = makeClient();
    await c.bootstrap();
    return c.post('/api/auth/signup', {
      fullName: 'Copy Cat',
      mobile,
      password: 'secret123',
      confirmPassword: 'secret123',
      ageConfirmed: true,
    });
  });
  check('duplicate signup rejected', dupe.status === 400, `status ${dupe.status}`);

  const badLoginClient = makeClient();
  await badLoginClient.bootstrap();
  const badLogin = await badLoginClient.post('/api/auth/login', { loginId: mobile, password: 'wrong-password' });
  check('wrong password rejected', badLogin.status === 401, `status ${badLogin.status}`);

  const loginClient = makeClient();
  await loginClient.bootstrap();
  const login = await loginClient.post('/api/auth/login', { loginId: mobile, password: 'secret123' });
  check('login by mobile succeeds', login.status === 200 && login.json?.user?.id === userId);

  const forbidden = await loginClient.get('/api/admin/dashboard');
  check('non-admin blocked from admin API (403)', forbidden.status === 403, `status ${forbidden.status}`);

  const admin = makeClient();
  await admin.bootstrap();
  const adminLogin = await admin.post('/api/auth/login', { loginId: adminLoginId, password: adminPassword });
  check('admin login succeeds', adminLogin.status === 200 && adminLogin.json?.user?.role === 'admin', `status ${adminLogin.status}`);

  const credit = await admin.post(`/api/admin/users/${userId}/wallet`, {
    action: 'add',
    amountPaise: 100_000,
    reason: 'Smoke test credit',
  });
  check('admin wallet add', credit.status === 200 && credit.json?.balancePaise === 100_000, JSON.stringify(credit.json));

  const matchesRes = await user.get('/api/matches');
  check('seeded matches listed', matchesRes.status === 200 && matchesRes.json?.matches?.length >= 4);
  check('seeded match has 12 markets', matchesRes.json?.matches?.[0]?.markets?.length === 12);

  const created = await admin.post('/api/admin/matches', {
    league: 'International Cricket',
    teamA: 'India',
    teamB: 'England',
    category: 'Both',
    tags: ['Today'],
    status: 'In-Play',
    sessionRuns: { first: [8, 10, 81, 118, 162], second: [8, 48, 78, 118, 162] },
  });
  check('admin creates match', created.status === 201, `status ${created.status}`);
  check('created match auto-creates 12 markets', created.json?.match?.markets?.length === 12,
    `got ${created.json?.match?.markets?.length}`);
  const matchWinner = created.json.match.markets.find((m) => m.type === 'match_winner');
  const session6 = created.json.match.markets.find(
    (m) => m.type === 'fancy' && m.innings === 1 && m.milestone === 6,
  );
  const session10 = created.json.match.markets.find(
    (m) => m.type === 'fancy' && m.innings === 1 && m.milestone === 10,
  );
  check('session markets carry admin-entered runs lines',
    session6?.runsLine === 10 && session10?.runsLine === 81,
    `6ov=${session6?.runsLine} 10ov=${session10?.runsLine}`);
  check('session selections use BACK/LAY ratios',
    typeof session6?.selections?.[0]?.back === 'number'
      && typeof session6?.selections?.[0]?.lay === 'number');

  // BACK India at 1.85, stake ₹100 -> liability ₹100, profit ₹85.
  const bet = await user.post('/api/bets', {
    marketId: matchWinner.id,
    selectionKey: 'teamA',
    side: 'BACK',
    stakePaise: 10_000,
    idempotencyKey: 'smoke-bet-1',
  });
  check('bet placed', bet.status === 201 && bet.json?.bet?.status === 'PENDING', `status ${bet.status} ${bet.text}`);
  check('liability deducted from balance', bet.json?.user?.balancePaise === 90_000,
    `balance ${bet.json?.user?.balancePaise}`);
  check('potential profit correct (stake*(ratio-1))', bet.json?.bet?.potentialProfitPaise === 8_500,
    `profit ${bet.json?.bet?.potentialProfitPaise}`);

  const dupeBet = await user.post('/api/bets', {
    marketId: matchWinner.id,
    selectionKey: 'teamA',
    side: 'BACK',
    stakePaise: 10_000,
    idempotencyKey: 'smoke-bet-1',
  });
  check('duplicate idempotency returns existing bet', dupeBet.status === 200 && dupeBet.json?.duplicate === true);
  check('duplicate bet does not double charge', dupeBet.json?.user?.balancePaise === 90_000,
    `balance ${dupeBet.json?.user?.balancePaise}`);

  const tooBig = await user.post('/api/bets', {
    marketId: matchWinner.id,
    selectionKey: 'teamA',
    side: 'BACK',
    stakePaise: 1_000_000,
    idempotencyKey: 'smoke-bet-2',
  });
  check('insufficient balance bet rejected', tooBig.status === 400, `status ${tooBig.status}`);

  const suspend = await admin.patch(`/api/admin/markets/${matchWinner.id}`, { status: 'suspended' });
  check('admin suspends market', suspend.status === 200 && suspend.json?.market?.status === 'suspended');
  const suspendedBet = await user.post('/api/bets', {
    marketId: matchWinner.id,
    selectionKey: 'teamB',
    side: 'BACK',
    stakePaise: 1_000,
    idempotencyKey: 'smoke-bet-3',
  });
  check('bet on suspended market rejected', suspendedBet.status === 400, `status ${suspendedBet.status}`);
  await admin.patch(`/api/admin/markets/${matchWinner.id}`, { status: 'active' });

  const settle = await admin.post(`/api/admin/markets/${matchWinner.id}/settle`, { outcomeKey: 'teamA' });
  check('market settled', settle.status === 200 && settle.json?.settledBets === 1, settle.text);
  check('settlement credits liability + profit', settle.json?.totalCreditedPaise === 18_500,
    `credited ${settle.json?.totalCreditedPaise}`);

  const walletAfterSettle = await user.get('/api/wallet');
  check('balance after settlement is ₹1,085', walletAfterSettle.json?.user?.balancePaise === 108_500,
    `balance ${walletAfterSettle.json?.user?.balancePaise}`);

  const settleAgain = await admin.post(`/api/admin/markets/${matchWinner.id}/settle`, { outcomeKey: 'teamA' });
  check('double settle rejected', settleAgain.status === 400, `status ${settleAgain.status}`);
  const walletAfterDouble = await user.get('/api/wallet');
  check('double settle does not double credit', walletAfterDouble.json?.user?.balancePaise === 108_500);

  // Session bet: stale runs line and over-favourable ratio are rejected;
  // a stepped-down ratio is accepted and the runs line is preserved.
  const staleRuns = await user.post('/api/bets', {
    marketId: session6.id, selectionKey: 'session', side: 'BACK',
    stakePaise: 10_000, ratio: 1.9, runsLine: 48, idempotencyKey: 'smoke-session-stale-runs',
  });
  check('stale session runs bet rejected', staleRuns.status === 409, `status ${staleRuns.status} ${staleRuns.text}`);
  const staleRatio = await user.post('/api/bets', {
    marketId: session6.id, selectionKey: 'session', side: 'BACK',
    stakePaise: 10_000, ratio: 1.95, runsLine: 10, idempotencyKey: 'smoke-session-stale-ratio',
  });
  check('ratio more favourable than market rejected', staleRatio.status === 409, `status ${staleRatio.status}`);
  const sessionBet = await user.post('/api/bets', {
    marketId: session6.id, selectionKey: 'session', side: 'BACK',
    stakePaise: 10_000, ratio: 1.89, runsLine: 10, idempotencyKey: 'smoke-session-1',
  });
  check('session BACK bet placed at stepped ratio with runs line',
    sessionBet.status === 201 && sessionBet.json?.bet?.runsLine === 10
      && sessionBet.json?.bet?.ratio === 1.89
      && sessionBet.json?.bet?.potentialProfitPaise === 8_900,
    sessionBet.text);
  check('session liability deducted', sessionBet.json?.user?.balancePaise === 98_500,
    `balance ${sessionBet.json?.user?.balancePaise}`);

  const runsChange = await admin.patch(`/api/admin/markets/${session6.id}`, { runsLine: 12 });
  check('admin changes session runs line', runsChange.status === 200 && runsChange.json?.market?.runsLine === 12);
  const myBets = await user.get('/api/bets/mine');
  const placedSessionBet = myBets.json?.bets?.find((b) => b.id === sessionBet.json.bet.id);
  check('placed bet preserves original runs line', placedSessionBet?.runsLine === 10,
    `runsLine ${placedSessionBet?.runsLine}`);
  const staleAfterChange = await user.post('/api/bets', {
    marketId: session6.id, selectionKey: 'session', side: 'LAY',
    stakePaise: 1_000, ratio: 1.9, runsLine: 10, idempotencyKey: 'smoke-session-stale-2',
  });
  check('bet with old runs line rejected after admin change', staleAfterChange.status === 409,
    `status ${staleAfterChange.status}`);
  const bulkRuns = await admin.post('/api/admin/markets/bulk-ratios', {
    updates: [{ marketId: session6.id, selections: session6.selections, runsLine: 10 }],
  });
  check('bulk ratio update can change session runs', bulkRuns.status === 200, bulkRuns.text);

  const sessionSettle = await admin.post(`/api/admin/markets/${session6.id}/settle`, { outcomeKey: 'BACK' });
  check('session settled BACK', sessionSettle.status === 200 && sessionSettle.json?.settledBets === 1,
    sessionSettle.text);
  check('session settlement credits liability + profit at accepted ratio',
    sessionSettle.json?.totalCreditedPaise === 18_900,
    `credited ${sessionSettle.json?.totalCreditedPaise}`);
  const walletAfterSession = await user.get('/api/wallet');
  check('balance after session settlement is ₹1,174',
    walletAfterSession.json?.user?.balancePaise === 117_400,
    `balance ${walletAfterSession.json?.user?.balancePaise}`);

  const withdrawal = await user.post('/api/withdrawals', {
    amountPaise: 20_000,
    method: 'UPI',
    upiId: 'smoketester@okhdfc',
  });
  check('withdrawal request accepted', withdrawal.status === 201 && withdrawal.json?.withdrawal?.status === 'PENDING',
    withdrawal.text);
  check('withdrawal deducts balance', withdrawal.json?.user?.balancePaise === 97_400,
    `balance ${withdrawal.json?.user?.balancePaise}`);
  check('withdrawal destination masked in API', !withdrawal.text.includes('smoketester@okhdfc')
    && withdrawal.json?.withdrawal?.destinationMasked?.includes('***'),
    withdrawal.json?.withdrawal?.destinationMasked);
  const withdrawalId = withdrawal.json.withdrawal.id;

  const reject = await admin.post(`/api/admin/withdrawals/${withdrawalId}/decision`, {
    decision: 'reject',
    note: 'Smoke test rejection',
  });
  check('admin rejects withdrawal', reject.status === 200 && reject.json?.withdrawal?.status === 'REJECTED');
  const walletAfterReject = await user.get('/api/wallet');
  check('rejection refunds balance', walletAfterReject.json?.user?.balancePaise === 117_400,
    `balance ${walletAfterReject.json?.user?.balancePaise}`);

  const withdrawal2 = await user.post('/api/withdrawals', {
    amountPaise: 10_000,
    method: 'UPI',
    upiId: '9876543210',
  });
  const approve = await admin.post(`/api/admin/withdrawals/${withdrawal2.json.withdrawal.id}/decision`, {
    decision: 'approve',
    note: '',
  });
  check('admin approves withdrawal', approve.status === 200 && approve.json?.withdrawal?.status === 'APPROVED');
  const doubleDecision = await admin.post(`/api/admin/withdrawals/${withdrawal2.json.withdrawal.id}/decision`, {
    decision: 'reject',
    note: '',
  });
  check('double withdrawal decision rejected', doubleDecision.status === 400, `status ${doubleDecision.status}`);

  // SSE: connect as the user, then trigger an announcement as admin.
  const sseController = new AbortController();
  const sseRes = await fetch(`${BASE}/api/events`, {
    headers: { cookie: user.cookieHeader() },
    signal: sseController.signal,
  });
  check('SSE connects', sseRes.status === 200);
  const reader = sseRes.body.getReader();
  const decoder = new TextDecoder();
  let sseBuffer = '';
  const readUntil = async (needle, timeoutMs) => {
    const deadline = Date.now() + timeoutMs;
    while (!sseBuffer.includes(needle) && Date.now() < deadline) {
      const read = reader.read();
      const timeout = new Promise((r) => setTimeout(() => r({ done: true }), deadline - Date.now()));
      const { value, done } = await Promise.race([read, timeout]);
      if (done && !value) break;
      if (value) sseBuffer += decoder.decode(value, { stream: true });
    }
    return sseBuffer.includes(needle);
  };
  check('SSE sends initial sync event', await readUntil('"sync"', 5_000));
  await admin.post('/api/admin/announce', { message: 'Smoke test announcement' });
  check('SSE receives announcement event', await readUntil('"announcement"', 5_000), sseBuffer.slice(-200));
  sseController.abort();

  // Restart with the same database: balance must persist (₹1,074).
  await stopServer(server);
  server = startServer(dbPath);
  check('server restarts', await waitForHealth());
  const reloginClient = makeClient();
  await reloginClient.bootstrap();
  const relogin = await reloginClient.post('/api/auth/login', { loginId: mobile, password: 'secret123' });
  check('balance persists across restart', relogin.json?.user?.balancePaise === 107_400,
    `balance ${relogin.json?.user?.balancePaise}`);
} catch (err) {
  failed += 1;
  console.error('FAIL  unexpected error:', err);
} finally {
  await stopServer(server);
  fs.rmSync(tmpDir, { recursive: true, force: true });
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
