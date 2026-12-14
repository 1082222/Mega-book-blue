export type UserRole = 'user' | 'admin';

export type MatchCategory =
  | 'In-Play'
  | 'Today'
  | 'Early'
  | 'Champion'
  | 'Other Competitions';

export type MatchStatus = 'ACTIVE' | 'INACTIVE' | 'COMPLETED';

export type MarketStatus = 'OPEN' | 'SUSPENDED' | 'LOCKED' | 'SETTLED';

export type ResultStatus = 'PENDING' | 'PASS' | 'FAIL';

export type MarketKind = 'MATCH_WINNER' | 'TOSS_WINNER';

export type BetSide = 'BACK' | 'LAY' | 'YES' | 'NO';

export type InningsNumber = 1 | 2;

export type OverMilestone = 1 | 6 | 10 | 15 | 20;

export interface League {
  id: string;
  name: string;
  order: number;
  active: boolean;
}

export interface SelectionOdds {
  teamKey: 'A' | 'B';
  teamName: string;
  backRatio: number;
  layRatio: number;
  status: 'ACTIVE' | 'SUSPENDED';
  result: ResultStatus;
}

export interface ExchangeMarket {
  id: string;
  matchId: string;
  kind: MarketKind;
  name: string;
  status: MarketStatus;
  locked: boolean;
  teamA: SelectionOdds;
  teamB: SelectionOdds;
  winningTeamKey: 'A' | 'B' | null;
  result: ResultStatus;
}

export interface FancySession {
  id: string;
  matchId: string;
  innings: InningsNumber;
  overMilestone: OverMilestone;
  sessionName: string;
  currentScore: number;
  currentOver: string;
  sessionValue: number;
  yesValue: number;
  noValue: number;
  yesRatio: number;
  noRatio: number;
  status: MarketStatus;
  result: ResultStatus;
}

export interface CricketMatch {
  id: string;
  leagueId: string;
  leagueName: string;
  teamAName: string;
  teamBName: string;
  teamADisplay: string;
  teamBDisplay: string;
  category: MatchCategory;
  status: MatchStatus;
  locked: boolean;
  teamAScore: number;
  teamAWickets: number;
  teamBScore: number;
  teamBWickets: number;
  currentInnings: InningsNumber;
  currentOver: string;
}

export interface MatchWithMarkets extends CricketMatch {
  matchWinner: ExchangeMarket;
  tossWinner: ExchangeMarket;
  firstInningsSessions: FancySession[];
  secondInningsSessions: FancySession[];
}

export interface BetRecord {
  id: string;
  userId: string;
  userName?: string;
  matchId: string;
  matchName: string;
  marketId: string;
  marketName: string;
  marketKind: 'MATCH_WINNER' | 'TOSS_WINNER' | 'FANCY_FIRST' | 'FANCY_SECOND';
  selectionKey: string;
  selectedTeam: string;
  side: BetSide;
  acceptedRatio: number;
  acceptedLine?: number;
  stake: number;
  liability: number;
  potentialReturn: number;
  settledReturn: number;
  result: ResultStatus;
  isDemo: boolean;
}

export interface WalletRecord {
  userId: string;
  availableBalance: number;
  totalCredits: number;
  totalWithdrawals: number;
}

export type TransactionType =
  | 'ADMIN_CREDIT'
  | 'ADMIN_ADJUSTMENT'
  | 'BET_STAKE'
  | 'BET_WIN'
  | 'WITHDRAWAL'
  | 'WITHDRAWAL_REFUND'
  | 'DEMO_WELCOME';

export type TransactionStatus = 'COMPLETED' | 'PENDING' | 'REJECTED';

export interface WalletTransaction {
  id: string;
  transactionId: string;
  userId: string;
  userName?: string;
  amount: number;
  type: TransactionType;
  status: TransactionStatus;
  reference: string;
  isSimulatedDemo: boolean;
}

export type WithdrawalMethod = 'UPI' | 'BANK';

export type WithdrawalStatus = 'PROCESSING' | 'COMPLETED' | 'REJECTED';

export interface WithdrawalRequest {
  id: string;
  transactionId: string;
  userId: string;
  userName?: string;
  method: WithdrawalMethod;
  amount: number;
  status: WithdrawalStatus;
  reference: string;
  maskedDestination: string;
  upiId?: string;
  accountHolderName?: string;
  bankName?: string;
  accountNumber?: string;
  ifscCode?: string;
  isSimulatedDemo: boolean;
}

export interface AppNotification {
  id: string;
  userId: string; // 'ALL' or specific userId
  category: 'MATCH' | 'MARKET' | 'RESULT' | 'TRANSACTION' | 'WITHDRAWAL' | 'ANNOUNCEMENT';
  title: string;
  message: string;
  readBy: string[];
}

export interface AdminActivityLog {
  id: string;
  logCode: string;
  adminId: string;
  action: string;
  section: string;
  target: string;
  summary: string;
}

export interface PlatformSettings {
  minWithdrawal: number;
  maxWithdrawal: number;
  defaultWelcomeCredits: number;
  demoModeOnly: boolean;
  kycVerificationThreshold: number;
  platformAnnouncement: string;
}

export interface PublicUserProfile {
  id: string;
  role: UserRole;
  fullName: string;
  countryCode: string;
  mobileNumber: string;
  ageVerified: boolean;
  kycStatus: 'NOT_REQUIRED_DEMO' | 'PENDING' | 'VERIFIED';
  active: boolean;
  wallet: WalletRecord;
}

export interface AdminUserSummary {
  id: string;
  fullName: string;
  countryCode: string;
  mobileNumber: string;
  ageVerified: boolean;
  kycStatus: 'NOT_REQUIRED_DEMO' | 'PENDING' | 'VERIFIED';
  active: boolean;
  wallet: WalletRecord;
  totalBets: number;
}

export interface AdminDashboardMetrics {
  totalUsers: number;
  activeUsers: number;
  totalMatches: number;
  activeMarkets: number;
  totalWalletCredits: number;
  withdrawalRequests: number;
  completedTransactions: number;
}
