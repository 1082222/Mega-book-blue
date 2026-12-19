export type Role = 'admin' | 'user';

export interface User {
  id: string;
  fullName: string;
  mobile: string;
  countryCode: string;
  role: Role;
  balancePaise: number;
  totalCreditsPaise: number;
  totalWithdrawalsPaise: number;
  kycStatus: string;
  active: boolean;
  createdAt: string;
}

export interface Settings {
  minWithdrawalPaise: number;
  maxWithdrawalPaise: number;
  welcomeBalancePaise: number;
  kycThresholdPaise: number;
  announcement: string;
  minStakePaise: number;
  maxStakePaise: number;
}

export interface Bootstrap {
  user: User | null;
  csrfToken: string;
  settings: Settings;
}

export interface Score {
  runs: number;
  wickets: number;
  overs: number | string;
}

export interface Selection {
  key: string;
  label: string;
  back: number;
  lay: number;
  yes: number;
  no: number;
}

export type MarketType = 'match_winner' | 'toss_winner' | 'fancy';
export type MarketStatus = 'active' | 'suspended' | 'locked' | 'settled';

export interface Market {
  id: string;
  matchId: string;
  type: MarketType;
  innings: number;
  milestone: number | null;
  name: string;
  status: MarketStatus;
  /** Admin-set session runs line (fancy markets only). */
  runsLine?: number | null;
  selections: Selection[];
}

export type MatchStatus = 'In-Play' | 'Upcoming' | 'Completed';
export type MatchCategory = 'Fancy' | 'Fixed' | 'Both';

export interface Match {
  id: string;
  league: string;
  teamA: string;
  teamB: string;
  category: MatchCategory;
  tags: string[];
  status: MatchStatus;
  active: boolean;
  visible: boolean;
  scoreA: Score;
  scoreB: Score;
  innings: number;
  markets: Market[];
}

export interface Bet {
  id: string;
  matchLabel: string;
  marketName: string;
  selectionLabel: string;
  /** tolerated alternate label fields from the API */
  match?: string;
  market?: string;
  selection?: string;
  side: string;
  ratio: number;
  /** Session runs line accepted when the bet was placed. */
  runsLine?: number | null;
  stakePaise: number;
  liabilityPaise: number;
  potentialProfitPaise: number;
  status: 'PENDING' | 'PASS' | 'FAIL';
  createdAt: string;
}

export interface Transaction {
  id: string;
  type: string;
  amountPaise: number;
  balanceAfterPaise: number;
  reference?: string;
  note?: string;
  createdAt: string;
  userName?: string;
  userMobile?: string;
}

export interface Withdrawal {
  id: string;
  amountPaise: number;
  method: string;
  destinationMasked: string;
  status: string;
  adminNote?: string;
  createdAt: string;
  userName?: string;
  userMobile?: string;
}

export interface AppNotification {
  id: string;
  title: string;
  body: string;
  isRead: boolean;
  createdAt: string;
}

export interface ActivityEntry {
  id: string;
  action: string;
  details: string;
  createdAt: string;
}

export interface AdminDashboard {
  totalUsers: number;
  activeUsers: number;
  inactiveUsers: number;
  totalWalletPaise: number;
  pendingWithdrawals: number;
  totalBets: number;
  activeMatches: number;
  recentActivity: ActivityEntry[];
}

export interface AdminUserDetail {
  user: User;
  bets: Bet[];
  transactions: Transaction[];
}

export interface ResetRequest {
  id: string;
  mobile?: string;
  userName?: string;
  fullName?: string;
  status?: string;
  createdAt: string;
}

export type ToastKind = 'success' | 'error' | 'info';
export interface Toast {
  id: number;
  message: string;
  kind: ToastKind;
}

export interface SlipSelection {
  match: Match;
  market: Market;
  selection: Selection;
  side: 'BACK' | 'LAY';
  ratio: number;
  /** Session runs line shown when the slip was opened. */
  runsLine?: number | null;
}
