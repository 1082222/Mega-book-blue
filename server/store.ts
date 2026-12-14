import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import type {
  AdminActivityLog,
  AppNotification,
  BetRecord,
  CricketMatch,
  ExchangeMarket,
  FancySession,
  InningsNumber,
  League,
  MatchCategory,
  MatchStatus,
  MatchWithMarkets,
  OverMilestone,
  PlatformSettings,
  UserRole,
  WalletRecord,
  WalletTransaction,
  WithdrawalRequest,
} from '../src/shared/types.ts';
import { generateId, hashPassword } from './security.ts';

export interface StoredUser {
  id: string;
  role: 'user';
  fullName: string;
  countryCode: string;
  mobileNumber: string;
  passwordHash: string;
  ageVerified: boolean;
  kycStatus: 'NOT_REQUIRED_DEMO' | 'PENDING' | 'VERIFIED';
  active: boolean;
}

export interface StoredAdmin {
  id: string;
  role: 'admin';
  loginId: string;
  fullName: string;
  passwordHash: string;
  active: boolean;
}

export interface StoredAuthSession {
  tokenHash: string;
  principalId: string;
  role: UserRole;
  expiresAt: number;
}

export interface DatabaseSchema {
  users: StoredUser[];
  admins: StoredAdmin[];
  authSessions: StoredAuthSession[];
  leagues: League[];
  matches: CricketMatch[];
  markets: ExchangeMarket[];
  sessions: FancySession[];
  bets: BetRecord[];
  wallets: WalletRecord[];
  transactions: WalletTransaction[];
  withdrawals: WithdrawalRequest[];
  notifications: AppNotification[];
  adminActivityLogs: AdminActivityLog[];
  settings: PlatformSettings;
  idempotencyKeys: string[];
}

export const exchangeEvents = new EventEmitter();
exchangeEvents.setMaxListeners(100);

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'megabook-db.json');

const OVER_MILESTONES: OverMilestone[] = [1, 6, 10, 15, 20];

export function buildDefaultFancySessions(
  matchId: string,
  teamAName: string,
  teamBName: string
): FancySession[] {
  const baseValues: Record<OverMilestone, number> = {
    1: 8,
    6: 48,
    10: 82,
    15: 126,
    20: 174,
  };

  const makeInningsSessions = (innings: InningsNumber): FancySession[] => {
    const labelPrefix = innings === 1 ? '1st Innings' : '2nd Innings';
    const teamTag = innings === 1 ? teamAName : teamBName;
    return OVER_MILESTONES.map((over) => {
      const suffix = over === 1 ? '1st' : `${over}th`;
      const base = baseValues[over] + (innings === 2 ? 2 : 0);
      return {
        id: generateId(`FS${innings}O${over}`),
        matchId,
        innings,
        overMilestone: over,
        sessionName: `${suffix} Over Fancy (${teamTag})`,
        currentScore: 0,
        currentOver: '0.0',
        sessionValue: base,
        yesValue: base,
        noValue: Math.max(1, base - 1),
        yesRatio: 100,
        noRatio: 100,
        status: innings === 1 ? 'OPEN' : 'OPEN',
        result: 'PENDING',
      };
    });
  };

  return [...makeInningsSessions(1), ...makeInningsSessions(2)];
}

export function buildMatchMarkets(
  matchId: string,
  teamAName: string,
  teamBName: string,
  ratios?: {
    mwABack?: number;
    mwALay?: number;
    mwBBack?: number;
    mwBLay?: number;
    twABack?: number;
    twALay?: number;
    twBBack?: number;
    twBLay?: number;
  }
): { matchWinner: ExchangeMarket; tossWinner: ExchangeMarket } {
  const matchWinner: ExchangeMarket = {
    id: generateId('MW'),
    matchId,
    kind: 'MATCH_WINNER',
    name: 'Match Winner',
    status: 'OPEN',
    locked: false,
    teamA: {
      teamKey: 'A',
      teamName: teamAName,
      backRatio: ratios?.mwABack ?? 1.86,
      layRatio: ratios?.mwALay ?? 1.9,
      status: 'ACTIVE',
      result: 'PENDING',
    },
    teamB: {
      teamKey: 'B',
      teamName: teamBName,
      backRatio: ratios?.mwBBack ?? 2.08,
      layRatio: ratios?.mwBLay ?? 2.14,
      status: 'ACTIVE',
      result: 'PENDING',
    },
    winningTeamKey: null,
    result: 'PENDING',
  };

  const tossWinner: ExchangeMarket = {
    id: generateId('TW'),
    matchId,
    kind: 'TOSS_WINNER',
    name: 'Toss Winner',
    status: 'OPEN',
    locked: false,
    teamA: {
      teamKey: 'A',
      teamName: teamAName,
      backRatio: ratios?.twABack ?? 1.95,
      layRatio: ratios?.twALay ?? 2.0,
      status: 'ACTIVE',
      result: 'PENDING',
    },
    teamB: {
      teamKey: 'B',
      teamName: teamBName,
      backRatio: ratios?.twBBack ?? 1.95,
      layRatio: ratios?.twBLay ?? 2.0,
      status: 'ACTIVE',
      result: 'PENDING',
    },
    winningTeamKey: null,
    result: 'PENDING',
  };

  return { matchWinner, tossWinner };
}

function createInitialDatabase(): DatabaseSchema {
  // Protected server-side Admin bootstrap (never sent to frontend or public endpoints)
  const adminLoginId = '6281';
  const adminPassword = '1082';

  const defaultAdmin: StoredAdmin = {
    id: 'ADMIN-ROOT-1',
    role: 'admin',
    loginId: adminLoginId,
    fullName: 'MEGA BOOK Operations Admin',
    passwordHash: hashPassword(adminPassword),
    active: true,
  };

  const leagues: League[] = [
    { id: 'LG-INTL', name: 'International Cricket', order: 1, active: true },
    { id: 'LG-T20', name: 'T20 Leagues', order: 2, active: true },
    { id: 'LG-TEST', name: 'Test Matches', order: 3, active: true },
    { id: 'LG-ODI', name: 'One Day Matches', order: 4, active: true },
    { id: 'LG-DOM', name: 'Domestic Cricket', order: 5, active: true },
  ];

  const seedFixtures: Array<{
    id: string;
    leagueId: string;
    leagueName: string;
    teamAName: string;
    teamBName: string;
    teamADisplay: string;
    teamBDisplay: string;
    category: MatchCategory;
    status: MatchStatus;
    teamAScore: number;
    teamAWickets: number;
    teamBScore: number;
    teamBWickets: number;
    currentInnings: InningsNumber;
    currentOver: string;
    ratios: {
      mwABack: number;
      mwALay: number;
      mwBBack: number;
      mwBLay: number;
    };
  }> = [
    {
      id: 'MCH-IND-AUS',
      leagueId: 'LG-INTL',
      leagueName: 'International Cricket',
      teamAName: 'India',
      teamBName: 'Australia',
      teamADisplay: 'IND',
      teamBDisplay: 'AUS',
      category: 'In-Play',
      status: 'ACTIVE',
      teamAScore: 142,
      teamAWickets: 3,
      teamBScore: 0,
      teamBWickets: 0,
      currentInnings: 1,
      currentOver: '15.4',
      ratios: { mwABack: 1.68, mwALay: 1.71, mwBBack: 2.38, mwBLay: 2.44 },
    },
    {
      id: 'MCH-ENG-NZ',
      leagueId: 'LG-INTL',
      leagueName: 'International Cricket',
      teamAName: 'England',
      teamBName: 'New Zealand',
      teamADisplay: 'ENG',
      teamBDisplay: 'NZ',
      category: 'In-Play',
      status: 'ACTIVE',
      teamAScore: 168,
      teamAWickets: 6,
      teamBScore: 94,
      teamBWickets: 2,
      currentInnings: 2,
      currentOver: '11.2',
      ratios: { mwABack: 1.92, mwALay: 1.96, mwBBack: 2.02, mwBLay: 2.08 },
    },
    {
      id: 'MCH-MI-CSK',
      leagueId: 'LG-T20',
      leagueName: 'T20 Leagues',
      teamAName: 'Mumbai Challengers',
      teamBName: 'Chennai Super Kings',
      teamADisplay: 'MUM',
      teamBDisplay: 'CSK',
      category: 'Today',
      status: 'ACTIVE',
      teamAScore: 0,
      teamAWickets: 0,
      teamBScore: 0,
      teamBWickets: 0,
      currentInnings: 1,
      currentOver: '0.0',
      ratios: { mwABack: 1.84, mwALay: 1.88, mwBBack: 2.12, mwBLay: 2.16 },
    },
    {
      id: 'MCH-RCB-KKR',
      leagueId: 'LG-T20',
      leagueName: 'T20 Leagues',
      teamAName: 'Royal Challengers',
      teamBName: 'Kolkata Knights',
      teamADisplay: 'RCB',
      teamBDisplay: 'KKR',
      category: 'Champion',
      status: 'ACTIVE',
      teamAScore: 88,
      teamAWickets: 2,
      teamBScore: 0,
      teamBWickets: 0,
      currentInnings: 1,
      currentOver: '9.3',
      ratios: { mwABack: 1.76, mwALay: 1.8, mwBBack: 2.24, mwBLay: 2.3 },
    },
    {
      id: 'MCH-SA-PAK',
      leagueId: 'LG-ODI',
      leagueName: 'One Day Matches',
      teamAName: 'South Africa',
      teamBName: 'Pakistan',
      teamADisplay: 'SA',
      teamBDisplay: 'PAK',
      category: 'Early',
      status: 'ACTIVE',
      teamAScore: 0,
      teamAWickets: 0,
      teamBScore: 0,
      teamBWickets: 0,
      currentInnings: 1,
      currentOver: '0.0',
      ratios: { mwABack: 1.78, mwALay: 1.82, mwBBack: 2.2, mwBLay: 2.26 },
    },
    {
      id: 'MCH-IND-ENG-TEST',
      leagueId: 'LG-TEST',
      leagueName: 'Test Matches',
      teamAName: 'India XI',
      teamBName: 'England XI',
      teamADisplay: 'IND XI',
      teamBDisplay: 'ENG XI',
      category: 'Champion',
      status: 'ACTIVE',
      teamAScore: 312,
      teamAWickets: 5,
      teamBScore: 184,
      teamBWickets: 4,
      currentInnings: 2,
      currentOver: '58.0',
      ratios: { mwABack: 1.54, mwALay: 1.58, mwBBack: 2.72, mwBLay: 2.8 },
    },
    {
      id: 'MCH-DOM-MUM-DEL',
      leagueId: 'LG-DOM',
      leagueName: 'Domestic Cricket',
      teamAName: 'Mumbai Ranji',
      teamBName: 'Delhi Capitals XI',
      teamADisplay: 'MUM',
      teamBDisplay: 'DEL',
      category: 'Other Competitions',
      status: 'ACTIVE',
      teamAScore: 118,
      teamAWickets: 4,
      teamBScore: 0,
      teamBWickets: 0,
      currentInnings: 1,
      currentOver: '14.1',
      ratios: { mwABack: 1.9, mwALay: 1.95, mwBBack: 2.04, mwBLay: 2.1 },
    },
  ];

  const matches: CricketMatch[] = [];
  const markets: ExchangeMarket[] = [];
  const sessions: FancySession[] = [];

  for (const fixture of seedFixtures) {
    matches.push({
      id: fixture.id,
      leagueId: fixture.leagueId,
      leagueName: fixture.leagueName,
      teamAName: fixture.teamAName,
      teamBName: fixture.teamBName,
      teamADisplay: fixture.teamADisplay,
      teamBDisplay: fixture.teamBDisplay,
      category: fixture.category,
      status: fixture.status,
      locked: false,
      teamAScore: fixture.teamAScore,
      teamAWickets: fixture.teamAWickets,
      teamBScore: fixture.teamBScore,
      teamBWickets: fixture.teamBWickets,
      currentInnings: fixture.currentInnings,
      currentOver: fixture.currentOver,
    });

    const { matchWinner, tossWinner } = buildMatchMarkets(
      fixture.id,
      fixture.teamAName,
      fixture.teamBName,
      fixture.ratios
    );
    markets.push(matchWinner, tossWinner);

    const matchSessions = buildDefaultFancySessions(
      fixture.id,
      fixture.teamAName,
      fixture.teamBName
    ).map((session) => ({
      ...session,
      currentScore:
        session.innings === 1 ? fixture.teamAScore : fixture.teamBScore,
      currentOver:
        session.innings === fixture.currentInnings ? fixture.currentOver : '0.0',
    }));
    sessions.push(...matchSessions);
  }

  // Seed one demo player account for immediate testing & Admin wallet demo
  const demoUser: StoredUser = {
    id: 'USR-DEMO-1',
    role: 'user',
    fullName: 'Aarav Patel',
    countryCode: '+91',
    mobileNumber: '9876543210',
    passwordHash: hashPassword('player123'),
    ageVerified: true,
    kycStatus: 'NOT_REQUIRED_DEMO',
    active: true,
  };

  const demoWallet: WalletRecord = {
    userId: demoUser.id,
    availableBalance: 0,
    totalCredits: 0,
    totalWithdrawals: 0,
  };

  const initialNotifications: AppNotification[] = [
    {
      id: generateId('NTF'),
      userId: 'ALL',
      category: 'ANNOUNCEMENT',
      title: 'Welcome to MEGA BOOK Cricket Exchange',
      message:
        'Unified Wallet is active (1 PTS = ₹1). Explore Match Winner Back/Lay, Toss Winner, and First & Second Innings Fancy Sessions.',
      readBy: [],
    },
    {
      id: generateId('NTF'),
      userId: 'ALL',
      category: 'MATCH',
      title: 'In-Play Cricket Markets Open',
      message: 'India vs Australia and England vs New Zealand live markets are open for trading.',
      readBy: [],
    },
  ];

  const initialLog: AdminActivityLog = {
    id: generateId('LOG'),
    logCode: 'LOG-1001',
    adminId: defaultAdmin.id,
    action: 'SYSTEM_INIT',
    section: 'Dashboard',
    target: 'MEGA BOOK Exchange',
    summary: 'Initialized cricket leagues, active fixtures, and unified wallet configuration (1 PTS = ₹1).',
  };

  return {
    users: [demoUser],
    admins: [defaultAdmin],
    authSessions: [],
    leagues,
    matches,
    markets,
    sessions,
    bets: [],
    wallets: [demoWallet],
    transactions: [],
    withdrawals: [],
    notifications: initialNotifications,
    adminActivityLogs: [initialLog],
    settings: {
      minWithdrawal: 100,
      maxWithdrawal: 100000,
      defaultWelcomeCredits: 0,
      demoModeOnly: false,
      kycVerificationThreshold: 50000,
      platformAnnouncement:
        'Welcome to MEGA BOOK Cricket Exchange — Single Unified Wallet active (1 PTS = ₹1).',
    },
    idempotencyKeys: [],
  };
}

class MegaBookStore {
  private data: DatabaseSchema;
  private txChain: Promise<unknown> = Promise.resolve();
  private activeDataDir: string = DATA_DIR;

  constructor() {
    this.data = this.loadFromDisk();
    this.ensureAdminCredentialsSynced();
    this.ensureUnifiedWalletMigration();
  }

  private loadFromDisk(): DatabaseSchema {
    const candidateDirs = [DATA_DIR, path.join(os.tmpdir(), 'megabook-data')];
    for (const dir of candidateDirs) {
      try {
        const candidateFile = path.join(dir, 'megabook-db.json');
        if (fs.existsSync(candidateFile)) {
          const raw = fs.readFileSync(candidateFile, 'utf-8');
          const parsed = JSON.parse(raw) as DatabaseSchema;
          if (parsed && Array.isArray(parsed.matches) && Array.isArray(parsed.admins)) {
            this.activeDataDir = dir;
            return parsed;
          }
        }
      } catch {
        // Try next candidate directory
      }
    }
    const fresh = createInitialDatabase();
    this.persistSync(fresh);
    return fresh;
  }

  private ensureAdminCredentialsSynced(): void {
    if (this.data.admins.length === 0) {
      this.data.admins.push({
        id: 'ADMIN-ROOT-1',
        role: 'admin',
        loginId: '6281',
        fullName: 'MEGA BOOK Operations Admin',
        passwordHash: hashPassword('1082'),
        active: true,
      });
      this.persistSync(this.data);
      return;
    }

    const rootAdmin = this.data.admins[0];
    if (rootAdmin.loginId !== '6281' || !rootAdmin.active) {
      rootAdmin.loginId = '6281';
      rootAdmin.passwordHash = hashPassword('1082');
      rootAdmin.active = true;
      this.persistSync(this.data);
    }
  }

  private ensureUnifiedWalletMigration(): void {
    let changed = false;

    if (this.data.settings.demoModeOnly !== false) {
      this.data.settings.demoModeOnly = false;
      changed = true;
    }

    if (
      typeof this.data.settings.platformAnnouncement === 'string' &&
      /demo points mode/i.test(this.data.settings.platformAnnouncement)
    ) {
      this.data.settings.platformAnnouncement =
        'Welcome to MEGA BOOK Cricket Exchange — Single Unified Wallet active (1 PTS = ₹1).';
      changed = true;
    }

    for (const n of this.data.notifications) {
      if (/demo credits added/i.test(n.title)) {
        n.title = 'Wallet Credits Added';
        changed = true;
      } else if (/demo/i.test(n.title)) {
        n.title = n.title.replace(/demo\s*/gi, '').trim();
        changed = true;
      }

      if (/demo points mode/i.test(n.message)) {
        n.message =
          'Unified Wallet is active (1 PTS = ₹1). Explore Match Winner Back/Lay, Toss Winner, and First & Second Innings Fancy Sessions.';
        changed = true;
      } else if (/until Admin adds demo credits/i.test(n.message)) {
        n.message = n.message
          .replace(/0\.00 PTS until Admin adds demo credits\./gi, '₹0.00 (1 PTS = ₹1).');
        changed = true;
      } else if (/demo/i.test(n.message)) {
        n.message = n.message.replace(/demo\s*/gi, '').replace(/\s{2,}/g, ' ').trim();
        changed = true;
      }
    }

    for (const t of this.data.transactions) {
      if (t.isSimulatedDemo) {
        t.isSimulatedDemo = false;
        changed = true;
      }
      if (/demo/i.test(t.reference)) {
        t.reference = t.reference.replace(/demo\s*/gi, '').replace(/\s{2,}/g, ' ').trim();
        changed = true;
      }
    }

    for (const log of this.data.adminActivityLogs) {
      if (/demo wallet configuration/i.test(log.summary)) {
        log.summary =
          'Initialized cricket leagues, active fixtures, and unified wallet configuration (1 PTS = ₹1).';
        changed = true;
      }
    }

    if (changed) {
      this.persistSync(this.data);
    }
  }

  private persistSync(snapshot: DatabaseSchema): void {
    const writeToDir = (dir: string) => {
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      const dbFile = path.join(dir, 'megabook-db.json');
      const tmpFile = `${dbFile}.tmp`;
      fs.writeFileSync(tmpFile, JSON.stringify(snapshot, null, 2), 'utf-8');
      fs.renameSync(tmpFile, dbFile);
    };

    try {
      writeToDir(this.activeDataDir);
    } catch {
      const fallbackDir = path.join(os.tmpdir(), 'megabook-data');
      try {
        writeToDir(fallbackDir);
        this.activeDataDir = fallbackDir;
      } catch {
        // Keep running in-memory if filesystem is read-only
      }
    }
  }

  public read<T>(fn: (db: Readonly<DatabaseSchema>) => T): T {
    return fn(this.data);
  }

  /**
   * Executes a mutation atomically inside a serialized transaction lock.
   * Rolls back to a deep clone if an exception is thrown.
   */
  public async runTransaction<T>(
    fn: (db: DatabaseSchema) => T,
    emitTopic?: string
  ): Promise<T> {
    const execution = this.txChain.then(() => {
      const backup = JSON.stringify(this.data);
      try {
        const result = fn(this.data);
        // Keep idempotency list bounded
        if (this.data.idempotencyKeys.length > 2000) {
          this.data.idempotencyKeys = this.data.idempotencyKeys.slice(-1000);
        }
        this.persistSync(this.data);
        if (emitTopic) {
          exchangeEvents.emit('update', { topic: emitTopic });
        }
        return result;
      } catch (err) {
        this.data = JSON.parse(backup) as DatabaseSchema;
        throw err;
      }
    });

    this.txChain = execution.catch(() => undefined);
    return execution;
  }

  public getMatchesWithMarkets(includeInactive = false): MatchWithMarkets[] {
    const db = this.data;
    const filteredMatches = includeInactive
      ? db.matches
      : db.matches.filter((m) => m.status !== 'INACTIVE');

    return filteredMatches
      .map((match) => {
        const matchWinner = db.markets.find(
          (mk) => mk.matchId === match.id && mk.kind === 'MATCH_WINNER'
        );
        const tossWinner = db.markets.find(
          (mk) => mk.matchId === match.id && mk.kind === 'TOSS_WINNER'
        );
        if (!matchWinner || !tossWinner) return null;

        const firstInningsSessions = db.sessions
          .filter((s) => s.matchId === match.id && s.innings === 1)
          .sort((a, b) => a.overMilestone - b.overMilestone);

        const secondInningsSessions = db.sessions
          .filter((s) => s.matchId === match.id && s.innings === 2)
          .sort((a, b) => a.overMilestone - b.overMilestone);

        return {
          ...match,
          matchWinner,
          tossWinner,
          firstInningsSessions,
          secondInningsSessions,
        };
      })
      .filter((item): item is MatchWithMarkets => item !== null);
  }
}

export const store = new MegaBookStore();
