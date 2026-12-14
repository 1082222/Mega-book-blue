import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import express, { type Request, type Response, type NextFunction } from 'express';
import {
  calculateBetFinancials,
  evaluateBetSettlement,
  maskAccountNumber,
  maskUpiId,
  normalizeMobile,
  roundCurrency,
  validateBankWithdrawal,
  validatePassword,
  validateRegistrationInput,
  validateUpiWithdrawal,
} from './src/lib/exchangeEngine.ts';
import type {
  AdminDashboardMetrics,
  AdminUserSummary,
  BetSide,
  InningsNumber,
  MatchCategory,
  MatchStatus,
  MarketStatus,
  OverMilestone,
  PublicUserProfile,
  ResultStatus,
  UserRole,
  WithdrawalMethod,
} from './src/shared/types.ts';
import {
  clearSessionCookie,
  createRateLimiter,
  csrfGuard,
  extractRequestToken,
  generateId,
  generateSessionToken,
  hashPassword,
  hashToken,
  setSessionCookie,
  verifyPassword,
} from './server/security.ts';
import {
  buildDefaultFancySessions,
  buildMatchMarkets,
  exchangeEvents,
  store,
  type DatabaseSchema,
} from './server/store.ts';

interface AuthenticatedPrincipal {
  id: string;
  role: UserRole;
  fullName: string;
}

interface AuthedRequest extends Request {
  principal?: AuthenticatedPrincipal;
}

function logAdminAction(
  db: DatabaseSchema,
  adminId: string,
  section: string,
  action: string,
  target: string,
  summary: string
): void {
  const nextNumber = 1001 + db.adminActivityLogs.length;
  db.adminActivityLogs.unshift({
    id: generateId('LOG'),
    logCode: `LOG-${nextNumber}`,
    adminId,
    action,
    section,
    target,
    summary,
  });
}

function pushNotification(
  db: DatabaseSchema,
  userId: string,
  category: 'MATCH' | 'MARKET' | 'RESULT' | 'TRANSACTION' | 'WITHDRAWAL' | 'ANNOUNCEMENT',
  title: string,
  message: string
): void {
  db.notifications.unshift({
    id: generateId('NTF'),
    userId,
    category,
    title,
    message,
    readBy: [],
  });
  if (db.notifications.length > 250) {
    db.notifications = db.notifications.slice(0, 250);
  }
}

function buildPublicProfile(db: Readonly<DatabaseSchema>, principal: AuthenticatedPrincipal): PublicUserProfile | null {
  if (principal.role === 'admin') {
    const admin = db.admins.find((a) => a.id === principal.id);
    if (!admin) return null;
    return {
      id: admin.id,
      role: 'admin',
      fullName: admin.fullName,
      countryCode: '+91',
      mobileNumber: 'Protected',
      ageVerified: true,
      kycStatus: 'VERIFIED',
      active: admin.active,
      wallet: {
        userId: admin.id,
        availableBalance: 0,
        totalCredits: 0,
        totalWithdrawals: 0,
      },
    };
  }

  const user = db.users.find((u) => u.id === principal.id);
  if (!user) return null;
  const wallet = db.wallets.find((w) => w.userId === user.id) ?? {
    userId: user.id,
    availableBalance: 0,
    totalCredits: 0,
    totalWithdrawals: 0,
  };

  return {
    id: user.id,
    role: 'user',
    fullName: user.fullName,
    countryCode: user.countryCode,
    mobileNumber: user.mobileNumber,
    ageVerified: user.ageVerified,
    kycStatus: user.kycStatus,
    active: user.active,
    wallet,
  };
}

function resolvePrincipal(req: Request): AuthenticatedPrincipal | null {
  const token = extractRequestToken(req);
  if (!token) return null;
  const hashed = hashToken(token);
  const now = Date.now();

  return store.read((db) => {
    const session = db.authSessions.find(
      (s) => s.tokenHash === hashed && s.expiresAt > now
    );
    if (!session) return null;

    if (session.role === 'admin') {
      const admin = db.admins.find((a) => a.id === session.principalId && a.active);
      if (!admin) return null;
      return { id: admin.id, role: 'admin', fullName: admin.fullName };
    }

    const user = db.users.find((u) => u.id === session.principalId && u.active);
    if (!user) return null;
    return { id: user.id, role: 'user', fullName: user.fullName };
  });
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const principal = resolvePrincipal(req);
  if (!principal) {
    res.status(401).json({ error: 'Authentication required. Please log in.' });
    return;
  }
  req.principal = principal;
  next();
}

function requireUser(req: AuthedRequest, res: Response, next: NextFunction): void {
  const principal = resolvePrincipal(req);
  if (!principal) {
    res.status(401).json({ error: 'Please log in to continue.' });
    return;
  }
  if (principal.role !== 'user') {
    res.status(403).json({ error: 'This action is reserved for registered user accounts.' });
    return;
  }
  req.principal = principal;
  next();
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  const principal = resolvePrincipal(req);
  if (!principal) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  if (principal.role !== 'admin') {
    res.status(403).json({ error: 'Forbidden. Admin authorization required.' });
    return;
  }
  req.principal = principal;
  next();
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '512kb' }));

  // Basic hardening headers without blocking iframe preview
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  const authRateLimit = createRateLimiter({ windowMs: 60_000, maxRequests: 40 });
  const mutationRateLimit = createRateLimiter({ windowMs: 60_000, maxRequests: 160 });

  app.get('/api/health', (_req, res) => {
    res.status(200).json({ status: 'ok' });
  });

  app.use('/api', csrfGuard);

  // Real-time Server-Sent Events stream for instant Admin -> User updates
  app.get('/api/stream', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();
    res.write(`data: ${JSON.stringify({ topic: 'connected' })}\n\n`);

    const onUpdate = (payload: { topic: string }) => {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    };

    exchangeEvents.on('update', onUpdate);
    const keepAlive = setInterval(() => {
      res.write(': keepalive\n\n');
    }, 25_000);

    req.on('close', () => {
      clearInterval(keepAlive);
      exchangeEvents.off('update', onUpdate);
    });
  });

  // ======================================================
  // AUTH ROUTES (COMMON LOGIN FOR ADMIN & USERS)
  // ======================================================

  app.get('/api/auth/me', (req, res) => {
    const principal = resolvePrincipal(req);
    if (!principal) {
      res.json({ authenticated: false, user: null });
      return;
    }
    const profile = store.read((db) => buildPublicProfile(db, principal));
    if (!profile) {
      res.json({ authenticated: false, user: null });
      return;
    }
    res.json({ authenticated: true, user: profile });
  });

  app.post('/api/auth/login', async (req, res, next) => {
    const loginIdRaw = typeof req.body?.loginId === 'string' ? req.body.loginId.trim() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!loginIdRaw || !password) {
      res.status(400).json({ error: 'Please enter both Login ID / Phone Number and Password.' });
      return;
    }

    const normalizedDigits = normalizeMobile(loginIdRaw);

    // Check Admin login first with zero format/length/rate-limit restrictions
    const compactRaw = loginIdRaw.replace(/\s+/g, '');
    const adminMatch = store.read((db) => {
      const admin = db.admins.find(
        (a) =>
          a.loginId === loginIdRaw ||
          a.loginId === normalizedDigits ||
          compactRaw === `+91${a.loginId}` ||
          compactRaw === `91${a.loginId}`
      );
      if (admin && (verifyPassword(password, admin.passwordHash) || verifyPassword(password.trim(), admin.passwordHash))) {
        return { id: admin.id, role: 'admin' as const, fullName: admin.fullName };
      }
      return null;
    });

    if (adminMatch) {
      const token = generateSessionToken();
      const tokenHash = hashToken(token);
      const expiresAt = Date.now() + 1000 * 60 * 60 * 24 * 30; // 30-day persistent Admin session

      const profile = await store.runTransaction((db) => {
        db.authSessions = db.authSessions.filter((s) => s.expiresAt > Date.now());
        db.authSessions.push({
          tokenHash,
          principalId: adminMatch.id,
          role: 'admin',
          expiresAt,
        });
        return buildPublicProfile(db, adminMatch);
      });

      setSessionCookie(req, res, token);
      res.json({ authenticated: true, token, user: profile });
      return;
    }

    // Apply rate limit to customer logins
    authRateLimit(req, res, async () => {
      const matched = store.read((db) => {
        const user = db.users.find(
          (u) =>
            u.mobileNumber === normalizedDigits ||
            `${u.countryCode}${u.mobileNumber}` === loginIdRaw.replace(/\s+/g, '')
        );
        if (user) {
          if (!user.active) {
            return { disabled: true as const };
          }
          if (verifyPassword(password, user.passwordHash)) {
            return { id: user.id, role: 'user' as const, fullName: user.fullName };
          }
        }
        return null;
      });

      if (!matched) {
        res.status(401).json({ error: 'Invalid Login ID / Phone Number or Password.' });
        return;
      }
      if ('disabled' in matched) {
        res.status(403).json({ error: 'This account has been deactivated by Admin.' });
        return;
      }

      const token = generateSessionToken();
      const tokenHash = hashToken(token);
      const expiresAt = Date.now() + 1000 * 60 * 60 * 24 * 7; // 7 days

      const profile = await store.runTransaction((db) => {
        db.authSessions = db.authSessions.filter((s) => s.expiresAt > Date.now());
        db.authSessions.push({
          tokenHash,
          principalId: matched.id,
          role: matched.role,
          expiresAt,
        });
        return buildPublicProfile(db, matched);
      });

      setSessionCookie(req, res, token);
      res.json({ authenticated: true, token, user: profile });
    });
    void next;
  });

  app.post('/api/auth/register', authRateLimit, async (req, res) => {
    const fullName = typeof req.body?.fullName === 'string' ? req.body.fullName.trim() : '';
    const countryCode = typeof req.body?.countryCode === 'string' ? req.body.countryCode.trim() : '+91';
    const mobileNumber = typeof req.body?.mobileNumber === 'string' ? normalizeMobile(req.body.mobileNumber) : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const confirmPassword = typeof req.body?.confirmPassword === 'string' ? req.body.confirmPassword : '';
    const ageVerified = Boolean(req.body?.ageVerified);

    const check = validateRegistrationInput({
      fullName,
      countryCode,
      mobileNumber,
      password,
      confirmPassword,
      ageVerified,
    });
    if (!check.valid) {
      res.status(400).json({ error: check.error });
      return;
    }

    try {
      const token = generateSessionToken();
      const tokenHash = hashToken(token);
      const expiresAt = Date.now() + 1000 * 60 * 60 * 24 * 7;

      const profile = await store.runTransaction((db) => {
        const duplicateUser = db.users.find((u) => u.mobileNumber === mobileNumber);
        const clashesAdmin = db.admins.find((a) => a.loginId === mobileNumber);
        if (duplicateUser || clashesAdmin) {
          throw new Error('DUPLICATE_MOBILE');
        }

        const userId = generateId('USR');
        db.users.push({
          id: userId,
          role: 'user',
          fullName,
          countryCode,
          mobileNumber,
          passwordHash: hashPassword(password),
          ageVerified: true,
          kycStatus: 'NOT_REQUIRED_DEMO',
          active: true,
        });

        const rawWelcome = Number(db.settings.defaultWelcomeCredits ?? 0);
        const welcomeCredits = Number.isFinite(rawWelcome) ? Math.max(0, roundCurrency(rawWelcome)) : 0;
        db.wallets.push({
          userId,
          availableBalance: welcomeCredits,
          totalCredits: welcomeCredits,
          totalWithdrawals: 0,
        });

        if (welcomeCredits > 0) {
          db.transactions.unshift({
            id: generateId('TR'),
            transactionId: generateId('TXN'),
            userId,
            userName: fullName,
            amount: welcomeCredits,
            type: 'DEMO_WELCOME',
            status: 'COMPLETED',
            reference: 'Registration Opening Balance Credit',
            isSimulatedDemo: false,
          });
        }

        pushNotification(
          db,
          userId,
          'TRANSACTION',
          'Registration Successful',
          welcomeCredits > 0
            ? `Welcome ${fullName}. ₹${welcomeCredits.toLocaleString('en-IN')} (${welcomeCredits.toLocaleString('en-IN')} PTS) has been credited to your wallet.`
            : `Welcome ${fullName}. Your wallet balance starts at ₹0.00 (1 PTS = ₹1).`
        );

        db.authSessions.push({
          tokenHash,
          principalId: userId,
          role: 'user',
          expiresAt,
        });

        return buildPublicProfile(db, { id: userId, role: 'user', fullName });
      }, 'users');

      setSessionCookie(req, res, token);
      res.status(201).json({
        authenticated: true,
        token,
        user: profile,
        message: 'Account created successfully.',
      });
    } catch (err) {
      if (err instanceof Error && err.message === 'DUPLICATE_MOBILE') {
        res.status(409).json({ error: 'An account with this mobile number is already registered.' });
        return;
      }
      res.status(500).json({ error: 'Unable to complete registration right now.' });
    }
  });

  app.post('/api/auth/forgot-password', authRateLimit, async (req, res) => {
    const mobileNumber = typeof req.body?.mobileNumber === 'string' ? normalizeMobile(req.body.mobileNumber) : '';
    const fullName = typeof req.body?.fullName === 'string' ? req.body.fullName.trim().toLowerCase() : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
    const confirmPassword = typeof req.body?.confirmPassword === 'string' ? req.body.confirmPassword : '';

    if (mobileNumber.length !== 10 || fullName.length < 2) {
      res.status(400).json({ error: 'Enter your registered 10-digit mobile number and full name.' });
      return;
    }
    const pwCheck = validatePassword(newPassword);
    if (!pwCheck.valid) {
      res.status(400).json({ error: pwCheck.error });
      return;
    }
    if (newPassword !== confirmPassword) {
      res.status(400).json({ error: 'New Password and Confirm Password do not match.' });
      return;
    }

    try {
      await store.runTransaction((db) => {
        const user = db.users.find(
          (u) => u.mobileNumber === mobileNumber && u.fullName.trim().toLowerCase() === fullName
        );
        if (!user) {
          throw new Error('NOT_FOUND');
        }
        user.passwordHash = hashPassword(newPassword);
        db.authSessions = db.authSessions.filter((s) => s.principalId !== user.id);
      });

      res.json({ success: true, message: 'Password updated successfully. You can now log in.' });
    } catch (err) {
      if (err instanceof Error && err.message === 'NOT_FOUND') {
        res.status(400).json({ error: 'Registered details did not match. Contact Admin if you need account recovery.' });
        return;
      }
      res.status(500).json({ error: 'Unable to reset password right now.' });
    }
  });

  app.post('/api/auth/change-password', authRateLimit, requireAuth, async (req: AuthedRequest, res) => {
    const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
    const confirmPassword = typeof req.body?.confirmPassword === 'string' ? req.body.confirmPassword : '';

    const principal = req.principal!;
    if (principal.role === 'admin') {
      if (!newPassword) {
        res.status(400).json({ error: 'Enter a new password.' });
        return;
      }
    } else {
      const pwCheck = validatePassword(newPassword);
      if (!pwCheck.valid) {
        res.status(400).json({ error: pwCheck.error });
        return;
      }
    }
    if (newPassword !== confirmPassword) {
      res.status(400).json({ error: 'New Password and Confirm Password do not match.' });
      return;
    }
    try {
      await store.runTransaction((db) => {
        if (principal.role === 'admin') {
          const admin = db.admins.find((a) => a.id === principal.id);
          if (!admin || !verifyPassword(currentPassword, admin.passwordHash)) {
            throw new Error('BAD_PASSWORD');
          }
          admin.passwordHash = hashPassword(newPassword);
          logAdminAction(db, admin.id, 'Settings', 'CHANGE_PASSWORD', 'Admin Account', 'Updated admin password.');
        } else {
          const user = db.users.find((u) => u.id === principal.id);
          if (!user || !verifyPassword(currentPassword, user.passwordHash)) {
            throw new Error('BAD_PASSWORD');
          }
          user.passwordHash = hashPassword(newPassword);
        }
      });

      res.json({ success: true, message: 'Password changed successfully.' });
    } catch (err) {
      if (err instanceof Error && err.message === 'BAD_PASSWORD') {
        res.status(400).json({ error: 'Current password is incorrect.' });
        return;
      }
      res.status(500).json({ error: 'Could not update password.' });
    }
  });

  app.post('/api/auth/logout', async (req, res) => {
    const token = extractRequestToken(req);
    if (token) {
      const tokenHash = hashToken(token);
      await store.runTransaction((db) => {
        db.authSessions = db.authSessions.filter((s) => s.tokenHash !== tokenHash);
      });
    }
    clearSessionCookie(req, res);
    res.json({ success: true });
  });

  // ======================================================
  // PUBLIC EXCHANGE DATA (ZERO USER PII)
  // ======================================================

  app.get('/api/exchange', (_req, res) => {
    const payload = store.read((db) => ({
      leagues: db.leagues.filter((l) => l.active).sort((a, b) => a.order - b.order),
      matches: store.getMatchesWithMarkets(false),
      settings: {
        minWithdrawal: db.settings.minWithdrawal,
        maxWithdrawal: db.settings.maxWithdrawal,
        demoModeOnly: db.settings.demoModeOnly,
        kycVerificationThreshold: db.settings.kycVerificationThreshold,
        platformAnnouncement: db.settings.platformAnnouncement,
      },
    }));
    res.json(payload);
  });

  app.get('/api/matches/:matchId', (req, res) => {
    const match = store.getMatchesWithMarkets(false).find((m) => m.id === req.params.matchId);
    if (!match) {
      res.status(404).json({ error: 'Match not found.' });
      return;
    }
    res.json({ match });
  });

  // ======================================================
  // USER BETTING, WALLET, WITHDRAWALS & NOTIFICATIONS
  // ======================================================

  app.post('/api/bets', mutationRateLimit, requireUser, async (req: AuthedRequest, res) => {
    const principal = req.principal!;
    const matchId = typeof req.body?.matchId === 'string' ? req.body.matchId : '';
    const marketId = typeof req.body?.marketId === 'string' ? req.body.marketId : '';
    const marketKind = req.body?.marketKind as 'MATCH_WINNER' | 'TOSS_WINNER' | 'FANCY_FIRST' | 'FANCY_SECOND';
    const selectionKey = typeof req.body?.selectionKey === 'string' ? req.body.selectionKey : '';
    const side = req.body?.side as BetSide;
    const stake = Number(req.body?.stake);
    const idempotencyKey = typeof req.body?.idempotencyKey === 'string' ? req.body.idempotencyKey : '';

    if (!matchId || !marketId || !['BACK', 'LAY', 'YES', 'NO'].includes(side)) {
      res.status(400).json({ error: 'Invalid bet selection.' });
      return;
    }
    if (!Number.isFinite(stake) || stake < 10 || stake > 1_000_000) {
      res.status(400).json({ error: 'Stake must be between ₹10 and ₹10,00,000 (1 PTS = ₹1).' });
      return;
    }

    try {
      const result = await store.runTransaction((db) => {
        if (idempotencyKey) {
          if (db.idempotencyKeys.includes(idempotencyKey)) {
            throw new Error('DUPLICATE_REQUEST');
          }
          db.idempotencyKeys.push(idempotencyKey);
        }

        const match = db.matches.find((m) => m.id === matchId);
        if (!match || match.status !== 'ACTIVE' || match.locked) {
          throw new Error('MATCH_LOCKED');
        }

        const wallet = db.wallets.find((w) => w.userId === principal.id);
        if (!wallet) throw new Error('WALLET_MISSING');

        let acceptedRatio = 0;
        let acceptedLine: number | undefined;
        let marketName = '';
        let selectedTeam = '';

        if (marketKind === 'MATCH_WINNER' || marketKind === 'TOSS_WINNER') {
          const market = db.markets.find(
            (mk) => mk.id === marketId && mk.matchId === matchId && mk.kind === marketKind
          );
          if (!market || market.locked || market.status !== 'OPEN' || market.result !== 'PENDING') {
            throw new Error('MARKET_SUSPENDED');
          }
          const sel = selectionKey === 'A' ? market.teamA : selectionKey === 'B' ? market.teamB : null;
          if (!sel || sel.status !== 'ACTIVE' || sel.result !== 'PENDING') {
            throw new Error('SELECTION_SUSPENDED');
          }
          if (side !== 'BACK' && side !== 'LAY') {
            throw new Error('INVALID_SIDE');
          }
          acceptedRatio = side === 'BACK' ? sel.backRatio : sel.layRatio;
          marketName = market.name;
          selectedTeam = sel.teamName;
        } else if (marketKind === 'FANCY_FIRST' || marketKind === 'FANCY_SECOND') {
          const expectedInnings: InningsNumber = marketKind === 'FANCY_FIRST' ? 1 : 2;
          const session = db.sessions.find(
            (s) => s.id === marketId && s.matchId === matchId && s.innings === expectedInnings
          );
          if (!session || session.status !== 'OPEN' || session.result !== 'PENDING') {
            throw new Error('MARKET_SUSPENDED');
          }
          if (side !== 'YES' && side !== 'NO') {
            throw new Error('INVALID_SIDE');
          }
          acceptedRatio = side === 'YES' ? session.yesRatio : session.noRatio;
          acceptedLine = side === 'YES' ? session.yesValue : session.noValue;
          marketName = `${expectedInnings === 1 ? '1st Innings' : '2nd Innings'} - ${session.sessionName}`;
          selectedTeam = `${session.sessionName} (${side} @ ${acceptedLine})`;
        } else {
          throw new Error('INVALID_MARKET');
        }

        const financials = calculateBetFinancials(side, stake, acceptedRatio);
        if (wallet.availableBalance < financials.liability) {
          throw new Error('INSUFFICIENT_BALANCE');
        }

        wallet.availableBalance = roundCurrency(wallet.availableBalance - financials.liability);

        const betId = generateId('BET');
        const betRecord = {
          id: betId,
          userId: principal.id,
          userName: principal.fullName,
          matchId: match.id,
          matchName: `${match.teamAName} vs ${match.teamBName}`,
          marketId,
          marketName,
          marketKind,
          selectionKey: selectionKey || side,
          selectedTeam,
          side,
          acceptedRatio,
          acceptedLine,
          stake: roundCurrency(stake),
          liability: financials.liability,
          potentialReturn: financials.potentialReturn,
          settledReturn: 0,
          result: 'PENDING' as const,
          isDemo: true,
        };
        db.bets.unshift(betRecord);

        const txnId = generateId('TXN');
        db.transactions.unshift({
          id: generateId('TR'),
          transactionId: txnId,
          userId: principal.id,
          userName: principal.fullName,
          amount: -financials.liability,
          type: 'BET_STAKE',
          status: 'COMPLETED',
          reference: `${betRecord.matchName} · ${marketName} (${side} @ ${acceptedRatio})`,
          isSimulatedDemo: true,
        });

        pushNotification(
          db,
          principal.id,
          'TRANSACTION',
          'Bet Accepted',
          `${selectedTeam} (${side} @ ${acceptedRatio}) placed for ₹${financials.liability.toLocaleString('en-IN')}.`
        );

        return { bet: betRecord, wallet: { ...wallet } };
      }, 'bets');

      res.status(201).json(result);
    } catch (err) {
      const code = err instanceof Error ? err.message : 'ERROR';
      const messages: Record<string, [number, string]> = {
        DUPLICATE_REQUEST: [409, 'Duplicate bet submission blocked.'],
        MATCH_LOCKED: [400, 'This match is currently locked or inactive.'],
        MARKET_SUSPENDED: [400, 'This market is currently suspended or settled.'],
        SELECTION_SUSPENDED: [400, 'This selection is currently suspended.'],
        INSUFFICIENT_BALANCE: [400, 'Insufficient wallet balance for this stake/liability.'],
        INVALID_SIDE: [400, 'Invalid side for this market.'],
        INVALID_MARKET: [400, 'Unsupported market type.'],
      };
      const [status, msg] = messages[code] ?? [500, 'Failed to place bet.'];
      res.status(status).json({ error: msg });
    }
  });

  app.get('/api/bets/my', requireAuth, (req: AuthedRequest, res) => {
    const principal = req.principal!;
    const bets = store.read((db) =>
      principal.role === 'admin'
        ? db.bets
        : db.bets.filter((b) => b.userId === principal.id)
    );
    res.json({ bets });
  });

  app.get('/api/wallet', requireUser, (req: AuthedRequest, res) => {
    const principal = req.principal!;
    const payload = store.read((db) => {
      const wallet = db.wallets.find((w) => w.userId === principal.id) ?? {
        userId: principal.id,
        availableBalance: 0,
        totalCredits: 0,
        totalWithdrawals: 0,
      };
      const transactions = db.transactions.filter((t) => t.userId === principal.id);
      const withdrawals = db.withdrawals
        .filter((w) => w.userId === principal.id)
        .map((w) => ({
          id: w.id,
          transactionId: w.transactionId,
          userId: w.userId,
          method: w.method,
          amount: w.amount,
          status: w.status,
          reference: w.reference,
          maskedDestination: w.maskedDestination,
          isSimulatedDemo: w.isSimulatedDemo,
        }));
      return {
        wallet,
        transactions,
        withdrawals,
        limits: {
          minWithdrawal: db.settings.minWithdrawal,
          maxWithdrawal: db.settings.maxWithdrawal,
          demoModeOnly: db.settings.demoModeOnly,
        },
      };
    });
    res.json(payload);
  });

  app.post('/api/withdrawals', mutationRateLimit, requireUser, async (req: AuthedRequest, res) => {
    const principal = req.principal!;
    const method = req.body?.method as WithdrawalMethod;
    const amount = roundCurrency(Number(req.body?.amount));
    const idempotencyKey = typeof req.body?.idempotencyKey === 'string' ? req.body.idempotencyKey : '';

    if (method !== 'UPI' && method !== 'BANK') {
      res.status(400).json({ error: 'Select either UPI or Bank withdrawal method.' });
      return;
    }

    const preCheck = store.read((db) => {
      const wallet = db.wallets.find((w) => w.userId === principal.id);
      return {
        availableBalance: wallet?.availableBalance ?? 0,
        minWithdrawal: db.settings.minWithdrawal,
        maxWithdrawal: db.settings.maxWithdrawal,
      };
    });

    let maskedDestination = '';
    let upiId: string | undefined;
    let accountHolderName: string | undefined;
    let bankName: string | undefined;
    let accountNumber: string | undefined;
    let ifscCode: string | undefined;

    if (method === 'UPI') {
      const cleanUpi = typeof req.body?.upiId === 'string' ? req.body.upiId.trim() : '';
      const v = validateUpiWithdrawal({
        upiId: cleanUpi,
        amount,
        ...preCheck,
      });
      if (!v.valid) {
        res.status(400).json({ error: v.error });
        return;
      }
      upiId = cleanUpi;
      maskedDestination = `UPI · ${maskUpiId(cleanUpi)}`;
    } else {
      const cleanHolder = typeof req.body?.accountHolderName === 'string' ? req.body.accountHolderName.trim() : '';
      const cleanBank = typeof req.body?.bankName === 'string' ? req.body.bankName.trim() : '';
      const cleanAccount = typeof req.body?.accountNumber === 'string' ? req.body.accountNumber.replace(/\s+/g, '') : '';
      const cleanIfsc = typeof req.body?.ifscCode === 'string' ? req.body.ifscCode.trim().toUpperCase() : '';
      const v = validateBankWithdrawal({
        accountHolderName: cleanHolder,
        bankName: cleanBank,
        accountNumber: cleanAccount,
        ifscCode: cleanIfsc,
        amount,
        ...preCheck,
      });
      if (!v.valid) {
        res.status(400).json({ error: v.error });
        return;
      }
      accountHolderName = cleanHolder;
      bankName = cleanBank;
      accountNumber = cleanAccount;
      ifscCode = cleanIfsc;
      maskedDestination = `${cleanBank} · ${maskAccountNumber(cleanAccount)}`;
    }

    try {
      const created = await store.runTransaction((db) => {
        if (idempotencyKey) {
          if (db.idempotencyKeys.includes(idempotencyKey)) {
            throw new Error('DUPLICATE_REQUEST');
          }
          db.idempotencyKeys.push(idempotencyKey);
        }

        const wallet = db.wallets.find((w) => w.userId === principal.id);
        if (!wallet || wallet.availableBalance < amount) {
          throw new Error('INSUFFICIENT_BALANCE');
        }

        wallet.availableBalance = roundCurrency(wallet.availableBalance - amount);
        wallet.totalWithdrawals = roundCurrency(wallet.totalWithdrawals + amount);

        const wdId = generateId('WD');
        const transactionId = generateId('TXN');
        const reference = `DEMO-${method}-${generateId('REF').slice(4)}`;

        const withdrawal = {
          id: wdId,
          transactionId,
          userId: principal.id,
          userName: principal.fullName,
          method,
          amount,
          status: 'PROCESSING' as const,
          reference,
          maskedDestination,
          upiId,
          accountHolderName,
          bankName,
          accountNumber,
          ifscCode,
          isSimulatedDemo: true,
        };
        db.withdrawals.unshift(withdrawal);

        db.transactions.unshift({
          id: generateId('TR'),
          transactionId,
          userId: principal.id,
          userName: principal.fullName,
          amount: -amount,
          type: 'WITHDRAWAL',
          status: 'PENDING',
          reference: `${maskedDestination} · ${reference}`,
          isSimulatedDemo: true,
        });

        return {
          withdrawal: {
            id: withdrawal.id,
            transactionId: withdrawal.transactionId,
            method: withdrawal.method,
            amount: withdrawal.amount,
            status: withdrawal.status,
            reference: withdrawal.reference,
            maskedDestination: withdrawal.maskedDestination,
            isSimulatedDemo: withdrawal.isSimulatedDemo,
          },
          wallet: { ...wallet },
        };
      }, 'withdrawals');

      res.status(201).json(created);
    } catch (err) {
      const code = err instanceof Error ? err.message : 'ERROR';
      if (code === 'DUPLICATE_REQUEST') {
        res.status(409).json({ error: 'Duplicate withdrawal request prevented.' });
        return;
      }
      if (code === 'INSUFFICIENT_BALANCE') {
        res.status(400).json({ error: 'Insufficient wallet balance.' });
        return;
      }
      res.status(500).json({ error: 'Could not submit withdrawal request.' });
    }
  });

  // Server-verified withdrawal confirmation endpoint
  app.post('/api/withdrawals/:id/verify', mutationRateLimit, requireUser, async (req: AuthedRequest, res) => {
    const principal = req.principal!;
    const wdId = req.params.id;

    try {
      const verified = await store.runTransaction((db) => {
        const wd = db.withdrawals.find((w) => w.id === wdId && w.userId === principal.id);
        if (!wd) throw new Error('NOT_FOUND');

        if (wd.status === 'PROCESSING') {
          wd.status = 'COMPLETED';
          const txn = db.transactions.find((t) => t.transactionId === wd.transactionId);
          if (txn) txn.status = 'COMPLETED';

          pushNotification(
            db,
            principal.id,
            'WITHDRAWAL',
            'Withdrawal Processed',
            `${wd.method} withdrawal of ₹${wd.amount.toLocaleString('en-IN')} (${wd.amount.toLocaleString('en-IN')} PTS) confirmed (${wd.transactionId}).`
          );
        }

        return {
          id: wd.id,
          transactionId: wd.transactionId,
          method: wd.method,
          amount: wd.amount,
          status: wd.status,
          reference: wd.reference,
          maskedDestination: wd.maskedDestination,
          isSimulatedDemo: false,
          verified: wd.status === 'COMPLETED',
        };
      }, 'withdrawals');

      res.json({ withdrawal: verified });
    } catch {
      res.status(404).json({ error: 'Withdrawal record not found.' });
    }
  });

  app.get('/api/notifications', requireAuth, (req: AuthedRequest, res) => {
    const principal = req.principal!;
    const list = store.read((db) =>
      db.notifications
        .filter((n) => n.userId === 'ALL' || n.userId === principal.id)
        .slice(0, 60)
        .map((n) => ({
          id: n.id,
          category: n.category,
          title: n.title,
          message: n.message,
          read: n.readBy.includes(principal.id),
        }))
    );
    res.json({ notifications: list });
  });

  app.post('/api/notifications/mark-read', requireAuth, async (req: AuthedRequest, res) => {
    const principal = req.principal!;
    await store.runTransaction((db) => {
      for (const n of db.notifications) {
        if ((n.userId === 'ALL' || n.userId === principal.id) && !n.readBy.includes(principal.id)) {
          n.readBy.push(principal.id);
        }
      }
    });
    res.json({ success: true });
  });

  app.post('/api/profile/kyc', requireUser, async (req: AuthedRequest, res) => {
    const principal = req.principal!;
    const profile = await store.runTransaction((db) => {
      const user = db.users.find((u) => u.id === principal.id);
      if (user && user.kycStatus !== 'VERIFIED') {
        user.kycStatus = 'PENDING';
      }
      return buildPublicProfile(db, principal);
    }, 'users');
    res.json({ user: profile, message: 'KYC verification request submitted for Admin review.' });
  });

  // ======================================================
  // ADMIN-ONLY ROUTES (STRICT SERVER-SIDE AUTHORIZATION)
  // ======================================================

  app.get('/api/admin/overview', requireAdmin, (_req, res) => {
    const payload = store.read((db) => {
      const matches = store.getMatchesWithMarkets(true);
      const activeMarkets =
        db.markets.filter((m) => m.status === 'OPEN' && !m.locked).length +
        db.sessions.filter((s) => s.status === 'OPEN').length;

      const totalWalletCredits = roundCurrency(
        db.wallets.reduce((sum, w) => sum + w.availableBalance, 0)
      );

      const metrics: AdminDashboardMetrics = {
        totalUsers: db.users.length,
        activeUsers: db.users.filter((u) => u.active).length,
        totalMatches: db.matches.length,
        activeMarkets,
        totalWalletCredits,
        withdrawalRequests: db.withdrawals.length,
        completedTransactions: db.transactions.filter((t) => t.status === 'COMPLETED').length,
      };

      const users: AdminUserSummary[] = db.users.map((u) => {
        const wallet = db.wallets.find((w) => w.userId === u.id) ?? {
          userId: u.id,
          availableBalance: 0,
          totalCredits: 0,
          totalWithdrawals: 0,
        };
        const totalBets = db.bets.filter((b) => b.userId === u.id).length;
        return {
          id: u.id,
          fullName: u.fullName,
          countryCode: u.countryCode,
          mobileNumber: u.mobileNumber,
          ageVerified: u.ageVerified,
          kycStatus: u.kycStatus,
          active: u.active,
          wallet,
          totalBets,
        };
      });

      return {
        metrics,
        leagues: db.leagues.sort((a, b) => a.order - b.order),
        matches,
        users,
        bets: db.bets,
        withdrawals: db.withdrawals,
        transactions: db.transactions,
        activityLogs: db.adminActivityLogs,
        settings: db.settings,
      };
    });

    res.json(payload);
  });

  // ADD MATCH
  app.post('/api/admin/matches', mutationRateLimit, requireAdmin, async (req: AuthedRequest, res) => {
    const admin = req.principal!;
    const leagueName = typeof req.body?.leagueName === 'string' ? req.body.leagueName.trim() : '';
    const teamAName = typeof req.body?.teamAName === 'string' ? req.body.teamAName.trim() : '';
    const teamBName = typeof req.body?.teamBName === 'string' ? req.body.teamBName.trim() : '';
    const teamADisplay =
      typeof req.body?.teamADisplay === 'string' && req.body.teamADisplay.trim()
        ? req.body.teamADisplay.trim()
        : teamAName.slice(0, 6).toUpperCase();
    const teamBDisplay =
      typeof req.body?.teamBDisplay === 'string' && req.body.teamBDisplay.trim()
        ? req.body.teamBDisplay.trim()
        : teamBName.slice(0, 6).toUpperCase();
    const category = (req.body?.category as MatchCategory) || 'Today';
    const status = (req.body?.status as MatchStatus) || 'ACTIVE';

    if (!leagueName || !teamAName || !teamBName) {
      res.status(400).json({ error: 'League Name, Team A Name, and Team B Name are required.' });
      return;
    }

    const match = await store.runTransaction((db) => {
      let league = db.leagues.find(
        (l) => l.name.toLowerCase() === leagueName.toLowerCase()
      );
      if (!league) {
        league = {
          id: generateId('LG'),
          name: leagueName,
          order: db.leagues.length + 1,
          active: true,
        };
        db.leagues.push(league);
      }

      const matchId = generateId('MCH');
      const newMatch = {
        id: matchId,
        leagueId: league.id,
        leagueName: league.name,
        teamAName,
        teamBName,
        teamADisplay,
        teamBDisplay,
        category,
        status,
        locked: false,
        teamAScore: 0,
        teamAWickets: 0,
        teamBScore: 0,
        teamBWickets: 0,
        currentInnings: 1 as InningsNumber,
        currentOver: '0.0',
      };
      db.matches.unshift(newMatch);

      const { matchWinner, tossWinner } = buildMatchMarkets(matchId, teamAName, teamBName);
      db.markets.push(matchWinner, tossWinner);

      const fancySessions = buildDefaultFancySessions(matchId, teamAName, teamBName);
      db.sessions.push(...fancySessions);

      pushNotification(
        db,
        'ALL',
        'MATCH',
        'New Cricket Match Added',
        `${teamAName} vs ${teamBName} (${league.name}) is now available on MEGA BOOK.`
      );

      logAdminAction(
        db,
        admin.id,
        'Add Match',
        'CREATE_MATCH',
        `${teamAName} vs ${teamBName}`,
        `Added fixture under ${league.name} (${category}, ${status}).`
      );

      return newMatch;
    }, 'matches');

    res.status(201).json({ match });
  });

  // EDIT MATCH / SCORE / STATUS / LOCK
  app.patch('/api/admin/matches/:matchId', mutationRateLimit, requireAdmin, async (req: AuthedRequest, res) => {
    const admin = req.principal!;
    const matchId = req.params.matchId;

    try {
      const updated = await store.runTransaction((db) => {
        const match = db.matches.find((m) => m.id === matchId);
        if (!match) throw new Error('NOT_FOUND');

        const body = req.body ?? {};
        if (typeof body.leagueName === 'string' && body.leagueName.trim()) {
          const cleanLeague = body.leagueName.trim();
          let league = db.leagues.find((l) => l.name.toLowerCase() === cleanLeague.toLowerCase());
          if (!league) {
            league = {
              id: generateId('LG'),
              name: cleanLeague,
              order: db.leagues.length + 1,
              active: true,
            };
            db.leagues.push(league);
          }
          match.leagueId = league.id;
          match.leagueName = league.name;
        }

        if (typeof body.teamAName === 'string' && body.teamAName.trim()) {
          match.teamAName = body.teamAName.trim();
          db.markets
            .filter((mk) => mk.matchId === match.id)
            .forEach((mk) => {
              mk.teamA.teamName = match.teamAName;
            });
        }
        if (typeof body.teamBName === 'string' && body.teamBName.trim()) {
          match.teamBName = body.teamBName.trim();
          db.markets
            .filter((mk) => mk.matchId === match.id)
            .forEach((mk) => {
              mk.teamB.teamName = match.teamBName;
            });
        }
        if (typeof body.teamADisplay === 'string' && body.teamADisplay.trim()) {
          match.teamADisplay = body.teamADisplay.trim();
        }
        if (typeof body.teamBDisplay === 'string' && body.teamBDisplay.trim()) {
          match.teamBDisplay = body.teamBDisplay.trim();
        }
        if (typeof body.category === 'string') {
          match.category = body.category as MatchCategory;
        }
        if (typeof body.status === 'string') {
          match.status = body.status as MatchStatus;
        }
        if (typeof body.locked === 'boolean') {
          match.locked = body.locked;
          db.markets
            .filter((mk) => mk.matchId === match.id)
            .forEach((mk) => {
              mk.locked = body.locked;
              if (mk.status !== 'SETTLED') {
                mk.status = body.locked ? 'LOCKED' : 'OPEN';
              }
            });
          db.sessions
            .filter((s) => s.matchId === match.id && s.status !== 'SETTLED')
            .forEach((s) => {
              s.status = body.locked ? 'LOCKED' : 'OPEN';
            });
        }

        const scoreUpdated =
          body.teamAScore !== undefined ||
          body.teamAWickets !== undefined ||
          body.teamBScore !== undefined ||
          body.teamBWickets !== undefined ||
          body.currentInnings !== undefined ||
          body.currentOver !== undefined;

        if (body.teamAScore !== undefined) match.teamAScore = Math.max(0, Number(body.teamAScore) || 0);
        if (body.teamAWickets !== undefined) match.teamAWickets = Math.min(10, Math.max(0, Number(body.teamAWickets) || 0));
        if (body.teamBScore !== undefined) match.teamBScore = Math.max(0, Number(body.teamBScore) || 0);
        if (body.teamBWickets !== undefined) match.teamBWickets = Math.min(10, Math.max(0, Number(body.teamBWickets) || 0));
        if (body.currentInnings === 1 || body.currentInnings === 2) {
          match.currentInnings = body.currentInnings;
        }
        if (typeof body.currentOver === 'string') {
          match.currentOver = body.currentOver.trim() || '0.0';
        }

        if (scoreUpdated) {
          db.sessions
            .filter((s) => s.matchId === match.id)
            .forEach((s) => {
              s.currentScore = s.innings === 1 ? match.teamAScore : match.teamBScore;
              if (s.innings === match.currentInnings) {
                s.currentOver = match.currentOver;
              }
            });
        }

        const actionLabel = scoreUpdated
          ? 'UPDATE_SCORE'
          : typeof body.locked === 'boolean'
            ? body.locked
              ? 'LOCK_MARKETS'
              : 'UNLOCK_MARKETS'
            : 'UPDATE_MATCH';

        logAdminAction(
          db,
          admin.id,
          scoreUpdated ? 'Score Management' : 'Match Management',
          actionLabel,
          `${match.teamAName} vs ${match.teamBName}`,
          scoreUpdated
            ? `Score updated: ${match.teamADisplay} ${match.teamAScore}/${match.teamAWickets}, ${match.teamBDisplay} ${match.teamBScore}/${match.teamBWickets} (Inn ${match.currentInnings}, Ov ${match.currentOver}).`
            : `Match details/state updated (${match.status}, Locked: ${match.locked ? 'Yes' : 'No'}).`
        );

        return { ...match };
      }, 'matches');

      res.json({ match: updated });
    } catch {
      res.status(404).json({ error: 'Match not found.' });
    }
  });

  // DELETE MATCH
  app.delete('/api/admin/matches/:matchId', mutationRateLimit, requireAdmin, async (req: AuthedRequest, res) => {
    const admin = req.principal!;
    const matchId = req.params.matchId;

    try {
      await store.runTransaction((db) => {
        const idx = db.matches.findIndex((m) => m.id === matchId);
        if (idx === -1) throw new Error('NOT_FOUND');
        const [removed] = db.matches.splice(idx, 1);
        db.markets = db.markets.filter((mk) => mk.matchId !== matchId);
        db.sessions = db.sessions.filter((s) => s.matchId !== matchId);

        logAdminAction(
          db,
          admin.id,
          'Match Management',
          'DELETE_MATCH',
          `${removed.teamAName} vs ${removed.teamBName}`,
          `Removed fixture and its associated markets.`
        );
      }, 'matches');

      res.json({ success: true });
    } catch {
      res.status(404).json({ error: 'Match not found.' });
    }
  });

  // UPDATE MARKET RATIOS / AVAILABILITY (Match Winner & Toss Winner)
  // Previously accepted ratios in db.bets are NEVER modified!
  app.patch('/api/admin/markets/:marketId', mutationRateLimit, requireAdmin, async (req: AuthedRequest, res) => {
    const admin = req.principal!;
    const marketId = req.params.marketId;

    try {
      const updated = await store.runTransaction((db) => {
        const market = db.markets.find((mk) => mk.id === marketId);
        if (!market) throw new Error('NOT_FOUND');
        const match = db.matches.find((m) => m.id === market.matchId);
        const body = req.body ?? {};

        if (body.teamABackRatio !== undefined) {
          market.teamA.backRatio = Math.max(1.01, roundCurrency(Number(body.teamABackRatio)));
        }
        if (body.teamALayRatio !== undefined) {
          market.teamA.layRatio = Math.max(1.01, roundCurrency(Number(body.teamALayRatio)));
        }
        if (body.teamBBackRatio !== undefined) {
          market.teamB.backRatio = Math.max(1.01, roundCurrency(Number(body.teamBBackRatio)));
        }
        if (body.teamBLayRatio !== undefined) {
          market.teamB.layRatio = Math.max(1.01, roundCurrency(Number(body.teamBLayRatio)));
        }
        if (body.teamAStatus === 'ACTIVE' || body.teamAStatus === 'SUSPENDED') {
          market.teamA.status = body.teamAStatus;
        }
        if (body.teamBStatus === 'ACTIVE' || body.teamBStatus === 'SUSPENDED') {
          market.teamB.status = body.teamBStatus;
        }
        if (typeof body.locked === 'boolean') {
          market.locked = body.locked;
          if (market.status !== 'SETTLED') {
            market.status = body.locked ? 'LOCKED' : 'OPEN';
          }
        }
        if (typeof body.status === 'string') {
          market.status = body.status as MarketStatus;
          market.locked = market.status === 'LOCKED';
        }

        const label = match ? `${match.teamAName} vs ${match.teamBName}` : market.matchId;
        pushNotification(
          db,
          'ALL',
          'MARKET',
          `${market.name} Market Updated`,
          `${label}: ${market.teamA.teamName} (${market.teamA.backRatio}/${market.teamA.layRatio}) · ${market.teamB.teamName} (${market.teamB.backRatio}/${market.teamB.layRatio}).`
        );

        logAdminAction(
          db,
          admin.id,
          market.kind === 'TOSS_WINNER' ? 'Toss Winner' : 'Ratio Management',
          'UPDATE_MARKET_RATIOS',
          `${label} · ${market.name}`,
          `Updated ratios A(${market.teamA.backRatio}/${market.teamA.layRatio}) B(${market.teamB.backRatio}/${market.teamB.layRatio}) Status:${market.status}.`
        );

        return { ...market };
      }, 'markets');

      res.json({ market: updated });
    } catch {
      res.status(404).json({ error: 'Market not found.' });
    }
  });

  // ADD CUSTOM FANCY SESSION TO FIRST OR SECOND INNINGS
  app.post('/api/admin/matches/:matchId/sessions', mutationRateLimit, requireAdmin, async (req: AuthedRequest, res) => {
    const admin = req.principal!;
    const matchId = req.params.matchId;
    const innings: InningsNumber = Number(req.body?.innings) === 2 ? 2 : 1;
    const overMilestone = ([1, 6, 10, 15, 20].includes(Number(req.body?.overMilestone))
      ? Number(req.body?.overMilestone)
      : 6) as OverMilestone;
    const sessionName = typeof req.body?.sessionName === 'string' ? req.body.sessionName.trim() : '';
    const sessionValue = Math.max(0, Number(req.body?.sessionValue) || 40);
    const yesRatio = Math.max(1, Number(req.body?.yesRatio) || 100);
    const noRatio = Math.max(1, Number(req.body?.noRatio) || 100);

    if (!sessionName) {
      res.status(400).json({ error: 'Session Name is required.' });
      return;
    }

    try {
      const created = await store.runTransaction((db) => {
        const match = db.matches.find((m) => m.id === matchId);
        if (!match) throw new Error('NOT_FOUND');

        const session = {
          id: generateId(`FS${innings}C`),
          matchId,
          innings,
          overMilestone,
          sessionName,
          currentScore: innings === 1 ? match.teamAScore : match.teamBScore,
          currentOver: match.currentOver,
          sessionValue,
          yesValue: sessionValue,
          noValue: Math.max(0, sessionValue - 1),
          yesRatio,
          noRatio,
          status: 'OPEN' as MarketStatus,
          result: 'PENDING' as ResultStatus,
        };
        db.sessions.push(session);

        logAdminAction(
          db,
          admin.id,
          innings === 1 ? 'First Innings' : 'Second Innings',
          'ADD_FANCY_SESSION',
          `${match.teamAName} vs ${match.teamBName}`,
          `Added ${innings === 1 ? '1st' : '2nd'} Innings session "${sessionName}" (Line ${sessionValue}).`
        );

        return session;
      }, 'sessions');

      res.status(201).json({ session: created });
    } catch {
      res.status(404).json({ error: 'Match not found.' });
    }
  });

  // EDIT FANCY SESSION
  app.patch('/api/admin/sessions/:sessionId', mutationRateLimit, requireAdmin, async (req: AuthedRequest, res) => {
    const admin = req.principal!;
    const sessionId = req.params.sessionId;

    try {
      const updated = await store.runTransaction((db) => {
        const session = db.sessions.find((s) => s.id === sessionId);
        if (!session) throw new Error('NOT_FOUND');
        const match = db.matches.find((m) => m.id === session.matchId);
        const body = req.body ?? {};

        if (typeof body.sessionName === 'string' && body.sessionName.trim()) {
          session.sessionName = body.sessionName.trim();
        }
        if (body.currentScore !== undefined) session.currentScore = Math.max(0, Number(body.currentScore) || 0);
        if (typeof body.currentOver === 'string') session.currentOver = body.currentOver.trim() || '0.0';
        if (body.sessionValue !== undefined) {
          session.sessionValue = Math.max(0, Number(body.sessionValue) || 0);
        }
        if (body.yesValue !== undefined) session.yesValue = Math.max(0, Number(body.yesValue) || 0);
        if (body.noValue !== undefined) session.noValue = Math.max(0, Number(body.noValue) || 0);
        if (body.yesRatio !== undefined) session.yesRatio = Math.max(1, roundCurrency(Number(body.yesRatio)));
        if (body.noRatio !== undefined) session.noRatio = Math.max(1, roundCurrency(Number(body.noRatio)));
        if (typeof body.status === 'string') session.status = body.status as MarketStatus;

        logAdminAction(
          db,
          admin.id,
          session.innings === 1 ? 'First Innings' : 'Second Innings',
          'UPDATE_FANCY_SESSION',
          `${match ? `${match.teamAName} vs ${match.teamBName}` : session.matchId} · ${session.sessionName}`,
          `Updated line ${session.sessionValue}, NO ${session.noValue}/${session.noRatio}, YES ${session.yesValue}/${session.yesRatio}, Status: ${session.status}.`
        );

        return { ...session };
      }, 'sessions');

      res.json({ session: updated });
    } catch {
      res.status(404).json({ error: 'Session not found.' });
    }
  });

  app.delete('/api/admin/sessions/:sessionId', mutationRateLimit, requireAdmin, async (req: AuthedRequest, res) => {
    const admin = req.principal!;
    const sessionId = req.params.sessionId;
    try {
      await store.runTransaction((db) => {
        const idx = db.sessions.findIndex((s) => s.id === sessionId);
        if (idx === -1) throw new Error('NOT_FOUND');
        const [removed] = db.sessions.splice(idx, 1);
        logAdminAction(
          db,
          admin.id,
          'Fancy Sessions',
          'DELETE_SESSION',
          removed.sessionName,
          `Deleted fancy session from Innings ${removed.innings}.`
        );
      }, 'sessions');
      res.json({ success: true });
    } catch {
      res.status(404).json({ error: 'Session not found.' });
    }
  });

  // PUBLISH RESULT FOR MATCH WINNER OR TOSS WINNER & ATOMICALLY SETTLE DEMO BETS
  app.post('/api/admin/results/market/:marketId', mutationRateLimit, requireAdmin, async (req: AuthedRequest, res) => {
    const admin = req.principal!;
    const marketId = req.params.marketId;
    const teamAResult = req.body?.teamAResult as ResultStatus;
    const teamBResult = req.body?.teamBResult as ResultStatus;
    const idempotencyKey = typeof req.body?.idempotencyKey === 'string' ? req.body.idempotencyKey : '';

    if (
      !['PASS', 'FAIL', 'PENDING'].includes(teamAResult) ||
      !['PASS', 'FAIL', 'PENDING'].includes(teamBResult)
    ) {
      res.status(400).json({ error: 'Result must be PASS, FAIL, or PENDING.' });
      return;
    }

    try {
      const outcome = await store.runTransaction((db) => {
        if (idempotencyKey) {
          if (db.idempotencyKeys.includes(idempotencyKey)) {
            throw new Error('DUPLICATE_REQUEST');
          }
          db.idempotencyKeys.push(idempotencyKey);
        }

        const market = db.markets.find((mk) => mk.id === marketId);
        if (!market) throw new Error('NOT_FOUND');
        const match = db.matches.find((m) => m.id === market.matchId);
        const matchTitle = match ? `${match.teamAName} vs ${match.teamBName}` : market.matchId;

        market.teamA.result = teamAResult;
        market.teamB.result = teamBResult;

        if (teamAResult === 'PASS') {
          market.winningTeamKey = 'A';
          market.result = 'PASS';
          market.status = 'SETTLED';
        } else if (teamBResult === 'PASS') {
          market.winningTeamKey = 'B';
          market.result = 'PASS';
          market.status = 'SETTLED';
        } else if (teamAResult === 'FAIL' && teamBResult === 'FAIL') {
          market.winningTeamKey = null;
          market.result = 'FAIL';
          market.status = 'SETTLED';
        } else {
          market.winningTeamKey = null;
          market.result = 'PENDING';
          market.status = market.locked ? 'LOCKED' : 'OPEN';
        }

        let settledCount = 0;
        let totalPayout = 0;

        // Settle only PENDING bets on this market to strictly prevent duplicate settlements
        for (const bet of db.bets) {
          if (bet.marketId !== market.id || bet.result !== 'PENDING') continue;
          const selResult = bet.selectionKey === 'A' ? teamAResult : teamBResult;
          if (selResult === 'PENDING') continue;

          const { betResult, payout } = evaluateBetSettlement({
            side: bet.side,
            stake: bet.stake,
            acceptedRatio: bet.acceptedRatio,
            marketOutcome: selResult,
          });

          bet.result = betResult;
          bet.settledReturn = payout;
          settledCount += 1;

          if (payout > 0) {
            totalPayout = roundCurrency(totalPayout + payout);
            const wallet = db.wallets.find((w) => w.userId === bet.userId);
            if (wallet) {
              wallet.availableBalance = roundCurrency(wallet.availableBalance + payout);
              wallet.totalCredits = roundCurrency(wallet.totalCredits + payout);
            }
            db.transactions.unshift({
              id: generateId('TR'),
              transactionId: generateId('TXN'),
              userId: bet.userId,
              userName: bet.userName,
              amount: payout,
              type: 'BET_WIN',
              status: 'COMPLETED',
              reference: `Settled ${bet.matchName} · ${bet.marketName} (${bet.selectedTeam} @ ${bet.acceptedRatio})`,
              isSimulatedDemo: true,
            });
          }

          pushNotification(
            db,
            bet.userId,
            'RESULT',
            `${market.name} Result: ${betResult}`,
            `${matchTitle} · Your ${bet.side} selection on ${bet.selectedTeam} (@ ${bet.acceptedRatio}) settled as ${betResult}.${payout > 0 ? ` Credited ₹${payout.toLocaleString('en-IN')}.` : ''}`
          );
        }

        pushNotification(
          db,
          'ALL',
          'RESULT',
          `Result Published: ${market.name}`,
          `${matchTitle} — ${market.teamA.teamName}: ${teamAResult}, ${market.teamB.teamName}: ${teamBResult}.`
        );

        logAdminAction(
          db,
          admin.id,
          'Result Management',
          'PUBLISH_MARKET_RESULT',
          `${matchTitle} · ${market.name}`,
          `Set ${market.teamA.teamName}=${teamAResult}, ${market.teamB.teamName}=${teamBResult}. Auto-settled ${settledCount} bet(s) (₹${totalPayout.toLocaleString('en-IN')} credited).`
        );

        return { market: { ...market }, settledCount, totalPayout };
      }, 'results');

      res.json(outcome);
    } catch (err) {
      if (err instanceof Error && err.message === 'DUPLICATE_REQUEST') {
        res.status(409).json({ error: 'Duplicate settlement prevented.' });
        return;
      }
      res.status(404).json({ error: 'Market not found.' });
    }
  });

  // PUBLISH RESULT FOR FANCY SESSION (1ST / 2ND INNINGS) & ATOMICALLY SETTLE DEMO BETS
  app.post('/api/admin/results/session/:sessionId', mutationRateLimit, requireAdmin, async (req: AuthedRequest, res) => {
    const admin = req.principal!;
    const sessionId = req.params.sessionId;
    const result = req.body?.result as ResultStatus;
    const idempotencyKey = typeof req.body?.idempotencyKey === 'string' ? req.body.idempotencyKey : '';

    if (!['PASS', 'FAIL', 'PENDING'].includes(result)) {
      res.status(400).json({ error: 'Result must be PASS, FAIL, or PENDING.' });
      return;
    }

    try {
      const outcome = await store.runTransaction((db) => {
        if (idempotencyKey) {
          if (db.idempotencyKeys.includes(idempotencyKey)) {
            throw new Error('DUPLICATE_REQUEST');
          }
          db.idempotencyKeys.push(idempotencyKey);
        }

        const session = db.sessions.find((s) => s.id === sessionId);
        if (!session) throw new Error('NOT_FOUND');
        const match = db.matches.find((m) => m.id === session.matchId);
        const matchTitle = match ? `${match.teamAName} vs ${match.teamBName}` : session.matchId;

        session.result = result;
        session.status = result === 'PENDING' ? 'OPEN' : 'SETTLED';

        let settledCount = 0;
        let totalPayout = 0;

        for (const bet of db.bets) {
          if (bet.marketId !== session.id || bet.result !== 'PENDING') continue;
          if (result === 'PENDING') continue;

          const { betResult, payout } = evaluateBetSettlement({
            side: bet.side,
            stake: bet.stake,
            acceptedRatio: bet.acceptedRatio,
            marketOutcome: result,
          });

          bet.result = betResult;
          bet.settledReturn = payout;
          settledCount += 1;

          if (payout > 0) {
            totalPayout = roundCurrency(totalPayout + payout);
            const wallet = db.wallets.find((w) => w.userId === bet.userId);
            if (wallet) {
              wallet.availableBalance = roundCurrency(wallet.availableBalance + payout);
              wallet.totalCredits = roundCurrency(wallet.totalCredits + payout);
            }
            db.transactions.unshift({
              id: generateId('TR'),
              transactionId: generateId('TXN'),
              userId: bet.userId,
              userName: bet.userName,
              amount: payout,
              type: 'BET_WIN',
              status: 'COMPLETED',
              reference: `Settled ${bet.matchName} · ${bet.marketName} (${bet.side} @ ${bet.acceptedRatio})`,
              isSimulatedDemo: true,
            });
          }

          pushNotification(
            db,
            bet.userId,
            'RESULT',
            `Fancy Session Settled: ${betResult}`,
            `${matchTitle} · ${session.innings === 1 ? '1st' : '2nd'} Innings ${session.sessionName} settled ${result}. Your ${bet.side} bet is ${betResult}.${payout > 0 ? ` Credited ₹${payout.toLocaleString('en-IN')}.` : ''}`
          );
        }

        pushNotification(
          db,
          'ALL',
          'RESULT',
          `${session.innings === 1 ? '1st' : '2nd'} Innings Fancy Result`,
          `${matchTitle} · ${session.sessionName}: ${result}.`
        );

        logAdminAction(
          db,
          admin.id,
          'Result Management',
          'PUBLISH_SESSION_RESULT',
          `${matchTitle} · Inn ${session.innings} ${session.sessionName}`,
          `Published ${result}. Auto-settled ${settledCount} bet(s) (₹${totalPayout.toLocaleString('en-IN')} credited).`
        );

        return { session: { ...session }, settledCount, totalPayout };
      }, 'results');

      res.json(outcome);
    } catch (err) {
      if (err instanceof Error && err.message === 'DUPLICATE_REQUEST') {
        res.status(409).json({ error: 'Duplicate settlement prevented.' });
        return;
      }
      res.status(404).json({ error: 'Fancy session not found.' });
    }
  });

  // ADMIN USER MANAGEMENT
  app.patch('/api/admin/users/:userId', mutationRateLimit, requireAdmin, async (req: AuthedRequest, res) => {
    const admin = req.principal!;
    const userId = req.params.userId;

    try {
      const updated = await store.runTransaction((db) => {
        const user = db.users.find((u) => u.id === userId);
        if (!user) throw new Error('NOT_FOUND');

        if (typeof req.body?.active === 'boolean') {
          user.active = req.body.active;
          if (!user.active) {
            db.authSessions = db.authSessions.filter((s) => s.principalId !== user.id);
          }
        }
        if (
          req.body?.kycStatus === 'NOT_REQUIRED_DEMO' ||
          req.body?.kycStatus === 'PENDING' ||
          req.body?.kycStatus === 'VERIFIED'
        ) {
          user.kycStatus = req.body.kycStatus;
        }

        logAdminAction(
          db,
          admin.id,
          'User Management',
          'UPDATE_USER',
          user.fullName,
          `Updated account status (Active: ${user.active ? 'Yes' : 'No'}, KYC: ${user.kycStatus}).`
        );

        return {
          id: user.id,
          fullName: user.fullName,
          active: user.active,
          kycStatus: user.kycStatus,
        };
      }, 'users');

      res.json({ user: updated });
    } catch {
      res.status(404).json({ error: 'User not found.' });
    }
  });

  // ADMIN WALLET CREDIT / DEBIT / DIRECT BALANCE SET
  app.post('/api/admin/wallets/adjust', mutationRateLimit, requireAdmin, async (req: AuthedRequest, res) => {
    const admin = req.principal!;
    const userId = typeof req.body?.userId === 'string' ? req.body.userId : '';
    const rawAmount = Number(req.body?.amount);
    const amount = roundCurrency(rawAmount);
    const rawMode = req.body?.mode;
    const mode: 'CREDIT' | 'DEBIT' | 'SET' =
      rawMode === 'DEBIT' ? 'DEBIT' : rawMode === 'SET' ? 'SET' : 'CREDIT';
    const reference =
      typeof req.body?.reference === 'string' && req.body.reference.trim()
        ? req.body.reference.trim()
        : mode === 'CREDIT'
          ? 'Admin Wallet Credits Added'
          : mode === 'SET'
            ? 'Admin Direct Balance Update'
            : 'Admin Wallet Debit Adjustment';
    const idempotencyKey = typeof req.body?.idempotencyKey === 'string' ? req.body.idempotencyKey : '';

    const invalidAmount =
      !Number.isFinite(rawAmount) ||
      !Number.isFinite(amount) ||
      amount > 10_000_000 ||
      (mode === 'SET' ? amount < 0 : amount <= 0);

    if (!userId || invalidAmount) {
      res.status(400).json({
        error:
          mode === 'SET'
            ? 'Select a user and enter a valid balance (0 or greater).'
            : 'Select a user and enter a valid positive amount.',
      });
      return;
    }

    try {
      const updated = await store.runTransaction((db) => {
        if (idempotencyKey) {
          if (db.idempotencyKeys.includes(idempotencyKey)) {
            throw new Error('DUPLICATE_REQUEST');
          }
          db.idempotencyKeys.push(idempotencyKey);
        }

        const user = db.users.find((u) => u.id === userId);
        if (!user) throw new Error('USER_NOT_FOUND');

        let wallet = db.wallets.find((w) => w.userId === userId);
        if (!wallet) {
          wallet = { userId, availableBalance: 0, totalCredits: 0, totalWithdrawals: 0 };
          db.wallets.push(wallet);
        }

        if (mode === 'DEBIT' && wallet.availableBalance < amount) {
          throw new Error('INSUFFICIENT_BALANCE');
        }

        const previousBalance = wallet.availableBalance;
        let delta = 0;

        if (mode === 'CREDIT') {
          delta = amount;
          wallet.availableBalance = roundCurrency(wallet.availableBalance + amount);
          wallet.totalCredits = roundCurrency(wallet.totalCredits + amount);
        } else if (mode === 'DEBIT') {
          delta = -amount;
          wallet.availableBalance = roundCurrency(wallet.availableBalance - amount);
        } else {
          delta = roundCurrency(amount - previousBalance);
          if (delta === 0) {
            return { wallet: { ...wallet }, transaction: null, unchanged: true };
          }
          wallet.availableBalance = amount;
          if (delta > 0) {
            wallet.totalCredits = roundCurrency(wallet.totalCredits + delta);
          }
        }

        const transactionId = generateId('TXN');
        const txn = {
          id: generateId('TR'),
          transactionId,
          userId,
          userName: user.fullName,
          amount: delta,
          type: delta > 0 ? ('ADMIN_CREDIT' as const) : ('ADMIN_ADJUSTMENT' as const),
          status: 'COMPLETED' as const,
          reference,
          isSimulatedDemo: false,
        };
        db.transactions.unshift(txn);

        if (mode === 'SET') {
          pushNotification(
            db,
            userId,
            'TRANSACTION',
            'Wallet Balance Updated',
            `Wallet balance set to ₹${amount.toLocaleString('en-IN')} (${delta >= 0 ? '+' : ''}₹${delta.toLocaleString('en-IN')}, ${transactionId}). ${reference}.`
          );

          logAdminAction(
            db,
            admin.id,
            'Wallet Management',
            'SET_WALLET_BALANCE',
            user.fullName,
            `Set balance from ₹${previousBalance.toLocaleString('en-IN')} to ₹${amount.toLocaleString('en-IN')} (${delta >= 0 ? '+' : ''}₹${delta.toLocaleString('en-IN')}, ${transactionId}) — ${reference}.`
          );
        } else {
          pushNotification(
            db,
            userId,
            'TRANSACTION',
            mode === 'CREDIT' ? 'Wallet Credits Added' : 'Wallet Balance Adjusted',
            `${mode === 'CREDIT' ? '+' : '-'}₹${amount.toLocaleString('en-IN')} recorded (${transactionId}). ${reference}.`
          );

          logAdminAction(
            db,
            admin.id,
            'Wallet Management',
            mode === 'CREDIT' ? 'ADD_CREDITS' : 'ADJUST_WALLET',
            user.fullName,
            `${mode === 'CREDIT' ? 'Credited' : 'Adjusted'} ₹${amount.toLocaleString('en-IN')} (${transactionId}) — ${reference}.`
          );
        }

        return { wallet: { ...wallet }, transaction: txn, unchanged: false };
      }, 'wallets');

      res.json(updated);
    } catch (err) {
      const code = err instanceof Error ? err.message : 'ERROR';
      if (code === 'DUPLICATE_REQUEST') {
        res.status(409).json({ error: 'Duplicate wallet adjustment prevented.' });
        return;
      }
      if (code === 'INSUFFICIENT_BALANCE') {
        res.status(400).json({ error: 'User balance is lower than the requested debit adjustment.' });
        return;
      }
      res.status(404).json({ error: 'User account not found.' });
    }
  });

  // ADMIN WITHDRAWAL REVIEW
  app.patch('/api/admin/withdrawals/:id', mutationRateLimit, requireAdmin, async (req: AuthedRequest, res) => {
    const admin = req.principal!;
    const wdId = req.params.id;
    const status = req.body?.status as 'COMPLETED' | 'REJECTED';

    if (status !== 'COMPLETED' && status !== 'REJECTED') {
      res.status(400).json({ error: 'Status must be COMPLETED or REJECTED.' });
      return;
    }

    try {
      const updated = await store.runTransaction((db) => {
        const wd = db.withdrawals.find((w) => w.id === wdId);
        if (!wd) throw new Error('NOT_FOUND');
        if (wd.status === status) return { ...wd };

        const previousStatus = wd.status;
        wd.status = status;

        const txn = db.transactions.find((t) => t.transactionId === wd.transactionId);
        if (txn) {
          txn.status = status === 'COMPLETED' ? 'COMPLETED' : 'REJECTED';
        }

        if (status === 'REJECTED' && previousStatus !== 'REJECTED') {
          const wallet = db.wallets.find((w) => w.userId === wd.userId);
          if (wallet) {
            wallet.availableBalance = roundCurrency(wallet.availableBalance + wd.amount);
            wallet.totalWithdrawals = roundCurrency(Math.max(0, wallet.totalWithdrawals - wd.amount));
          }
          db.transactions.unshift({
            id: generateId('TR'),
            transactionId: generateId('TXN'),
            userId: wd.userId,
            userName: wd.userName,
            amount: wd.amount,
            type: 'WITHDRAWAL_REFUND',
            status: 'COMPLETED',
            reference: `Refund for ${wd.transactionId}`,
            isSimulatedDemo: false,
          });
        }

        pushNotification(
          db,
          wd.userId,
          'WITHDRAWAL',
          status === 'COMPLETED' ? 'Withdrawal Approved' : 'Withdrawal Rejected & Refunded',
          status === 'COMPLETED'
            ? `Your ${wd.method} withdrawal of ₹${wd.amount.toLocaleString('en-IN')} (${wd.transactionId}) is marked completed.`
            : `Your withdrawal request (${wd.transactionId}) was rejected and ₹${wd.amount.toLocaleString('en-IN')} returned to your wallet.`
        );

        logAdminAction(
          db,
          admin.id,
          'Withdrawal Management',
          status === 'COMPLETED' ? 'APPROVE_WITHDRAWAL' : 'REJECT_WITHDRAWAL',
          wd.transactionId,
          `Marked ${wd.method} withdrawal of ₹${wd.amount.toLocaleString('en-IN')} for ${wd.userName ?? wd.userId} as ${status}.`
        );

        return { ...wd };
      }, 'withdrawals');

      res.json({ withdrawal: updated });
    } catch {
      res.status(404).json({ error: 'Withdrawal request not found.' });
    }
  });

  // ADMIN ANNOUNCEMENT BROADCAST
  app.post('/api/admin/announcements', mutationRateLimit, requireAdmin, async (req: AuthedRequest, res) => {
    const admin = req.principal!;
    const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
    const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    if (!title || !message) {
      res.status(400).json({ error: 'Announcement title and message are required.' });
      return;
    }

    await store.runTransaction((db) => {
      pushNotification(db, 'ALL', 'ANNOUNCEMENT', title, message);
      logAdminAction(db, admin.id, 'Settings', 'BROADCAST_ANNOUNCEMENT', title, message);
    }, 'notifications');

    res.json({ success: true });
  });

  // ADMIN SETTINGS UPDATE
  app.patch('/api/admin/settings', mutationRateLimit, requireAdmin, async (req: AuthedRequest, res) => {
    const admin = req.principal!;
    const body = req.body ?? {};

    const updated = await store.runTransaction((db) => {
      if (body.minWithdrawal !== undefined) {
        db.settings.minWithdrawal = Math.max(10, roundCurrency(Number(body.minWithdrawal) || 100));
      }
      if (body.maxWithdrawal !== undefined) {
        db.settings.maxWithdrawal = Math.max(
          db.settings.minWithdrawal,
          roundCurrency(Number(body.maxWithdrawal) || 100000)
        );
      }
      if (body.defaultWelcomeCredits !== undefined) {
        const parsedWelcome = Number(body.defaultWelcomeCredits);
        if (Number.isFinite(parsedWelcome)) {
          db.settings.defaultWelcomeCredits = Math.max(0, roundCurrency(parsedWelcome));
        }
      }
      if (body.kycVerificationThreshold !== undefined) {
        db.settings.kycVerificationThreshold = Math.max(0, roundCurrency(Number(body.kycVerificationThreshold) || 50000));
      }
      if (typeof body.platformAnnouncement === 'string') {
        db.settings.platformAnnouncement = body.platformAnnouncement.trim();
      }

      logAdminAction(
        db,
        admin.id,
        'Settings',
        'UPDATE_SETTINGS',
        'Platform Configuration',
        `Withdrawal limits set to ₹${db.settings.minWithdrawal}–₹${db.settings.maxWithdrawal}; Opening balance ₹${db.settings.defaultWelcomeCredits}.`
      );

      return { ...db.settings };
    }, 'settings');

    res.json({ settings: updated });
  });

  // ======================================================
  // VITE / STATIC SERVING
  // ======================================================
  const distPath = path.resolve(process.cwd(), 'dist');
  const isProd =
    process.env.NODE_ENV === 'production' ||
    process.env.npm_lifecycle_event === 'start';

  const mountStaticDist = () => {
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  };

  if (!isProd) {
    try {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    } catch (err) {
      if (fs.existsSync(path.join(distPath, 'index.html'))) {
        mountStaticDist();
      } else {
        throw err;
      }
    }
  } else {
    mountStaticDist();
  }

  const PORT = Number(process.env.PORT) || 3000;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`MEGA BOOK server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start MEGA BOOK server:', err);
  process.exit(1);
});
