import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Award,
  BarChart3,
  CheckCircle2,
  ClipboardList,
  Coins,
  CreditCard,
  Edit3,
  ExternalLink,
  Layers,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Menu,
  PlusCircle,
  Receipt,
  Settings,
  Sliders,
  Trophy,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import type {
  AdminActivityLog,
  AdminDashboardMetrics,
  AdminUserSummary,
  BetRecord,
  League,
  MatchWithMarkets,
  PlatformSettings,
  WalletTransaction,
  WithdrawalRequest,
} from '../../shared/types';
import { MegaBookLogo } from '../MegaBookLogo';
import { AdminMatchMarketsSections } from './AdminMatchMarketsSections';
import { AdminFinanceAndOpsSections } from './AdminFinanceAndOpsSections';

type AdminSectionId =
  | 'dashboard'
  | 'users'
  | 'add-match'
  | 'edit-matches'
  | 'match-management'
  | 'score-management'
  | 'match-winner'
  | 'toss-winner'
  | 'fancy-sessions'
  | 'first-innings'
  | 'second-innings'
  | 'ratio-management'
  | 'result-management'
  | 'wallets'
  | 'withdrawals'
  | 'transactions'
  | 'logs'
  | 'settings';

const ADMIN_SIDEBAR_ITEMS: Array<{
  id: AdminSectionId;
  label: string;
  icon: typeof LayoutDashboard;
}> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'users', label: 'User Management', icon: Users },
  { id: 'add-match', label: 'Add Match', icon: PlusCircle },
  { id: 'edit-matches', label: 'Edit Matches', icon: Edit3 },
  { id: 'match-management', label: 'Match Management', icon: ListChecks },
  { id: 'score-management', label: 'Score Management', icon: Activity },
  { id: 'match-winner', label: 'Match Winner', icon: Trophy },
  { id: 'toss-winner', label: 'Toss Winner', icon: Coins },
  { id: 'fancy-sessions', label: 'Fancy Sessions', icon: Layers },
  { id: 'first-innings', label: 'First Innings', icon: BarChart3 },
  { id: 'second-innings', label: 'Second Innings', icon: BarChart3 },
  { id: 'ratio-management', label: 'Ratio Management', icon: Sliders },
  { id: 'result-management', label: 'Result Management', icon: Award },
  { id: 'wallets', label: 'Wallet Management', icon: Wallet },
  { id: 'withdrawals', label: 'Withdrawal Management', icon: CreditCard },
  { id: 'transactions', label: 'Transaction History', icon: Receipt },
  { id: 'logs', label: 'Admin Activity Logs', icon: ClipboardList },
  { id: 'settings', label: 'Settings', icon: Settings },
];

interface AdminOverviewData {
  metrics: AdminDashboardMetrics;
  leagues: League[];
  matches: MatchWithMarkets[];
  users: AdminUserSummary[];
  bets: BetRecord[];
  withdrawals: WithdrawalRequest[];
  transactions: WalletTransaction[];
  activityLogs: AdminActivityLog[];
  settings: PlatformSettings;
}

interface AdminDashboardProps {
  onLogout: () => Promise<void>;
  onPreviewUserPanel: () => void;
}

export function AdminDashboard({ onLogout, onPreviewUserPanel }: AdminDashboardProps) {
  const [activeSection, setActiveSection] = useState<AdminSectionId>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [data, setData] = useState<AdminOverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ text: string; isError: boolean } | null>(null);

  const showFeedback = useCallback((text: string, isError = false) => {
    setFeedback({ text, isError });
    setTimeout(() => {
      setFeedback((prev) => (prev?.text === text ? null : prev));
    }, 4000);
  }, []);

  const loadOverview = useCallback(async () => {
    try {
      const res = await apiRequest<AdminOverviewData>('/api/admin/overview');
      setData(res);
    } catch (err) {
      showFeedback(err instanceof Error ? err.message : 'Unable to load admin data.', true);
    } finally {
      setLoading(false);
    }
  }, [showFeedback]);

  useEffect(() => {
    loadOverview();
    const sse = new EventSource('/api/stream');
    sse.onmessage = () => {
      loadOverview();
    };
    return () => {
      sse.close();
    };
  }, [loadOverview]);

  const currentItem = ADMIN_SIDEBAR_ITEMS.find((i) => i.id === activeSection)!;

  const isMatchSection = [
    'add-match',
    'edit-matches',
    'match-management',
    'score-management',
    'match-winner',
    'toss-winner',
    'fancy-sessions',
    'first-innings',
    'second-innings',
    'ratio-management',
    'result-management',
  ].includes(activeSection);

  return (
    <div className="min-h-screen bg-[#F3F5F8] flex">
      {/* Desktop Sidebar (Light Professional Enterprise Surface) */}
      <aside className="hidden lg:flex lg:flex-col w-64 bg-white border-r border-slate-200 shrink-0 h-screen sticky top-0">
        <div className="h-14 px-4 border-b border-slate-200 flex items-center justify-between">
          <MegaBookLogo variant="compact" />
        </div>

        <nav
          aria-label="Admin Navigation"
          className="flex-1 overflow-y-auto p-2.5 space-y-0.5"
        >
          {ADMIN_SIDEBAR_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveSection(item.id)}
                className={`w-full min-h-[40px] px-3 rounded-xl text-left text-xs font-semibold flex items-center gap-2.5 transition-colors ${
                  active
                    ? 'bg-[#0B1C33] text-white shadow-xs'
                    : 'text-slate-700 hover:bg-[#EDF3FA] hover:text-[#0B1C33]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-slate-200 space-y-1.5">
          <button
            type="button"
            onClick={onPreviewUserPanel}
            className="w-full h-10 px-3 rounded-xl bg-[#F3F5F8] hover:bg-slate-200 text-xs font-semibold text-[#0B1C33] flex items-center justify-center gap-1.5"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            View User Exchange
          </button>
          <button
            type="button"
            onClick={onLogout}
            className="w-full h-10 px-3 rounded-xl border border-red-200 text-red-700 hover:bg-red-50 text-xs font-semibold flex items-center justify-center gap-1.5"
          >
            <LogOut className="w-3.5 h-3.5" />
            Logout Admin
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 w-72 max-w-[85vw] bg-white h-full flex flex-col shadow-xl">
            <div className="h-14 px-4 border-b border-slate-200 flex items-center justify-between">
              <MegaBookLogo variant="compact" />
              <button
                type="button"
                aria-label="Close Admin Menu"
                onClick={() => setMobileMenuOpen(false)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto p-2.5 space-y-0.5">
              {ADMIN_SIDEBAR_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveSection(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full min-h-[42px] px-3 rounded-xl text-left text-sm font-semibold flex items-center gap-2.5 ${
                      active
                        ? 'bg-[#0B1C33] text-white'
                        : 'text-slate-700 hover:bg-[#EDF3FA]'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-3 border-t border-slate-200 space-y-2">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onPreviewUserPanel();
                }}
                className="w-full h-10 rounded-xl bg-[#F3F5F8] text-xs font-semibold text-[#0B1C33]"
              >
                View User Exchange
              </button>
              <button
                type="button"
                onClick={onLogout}
                className="w-full h-10 rounded-xl border border-red-200 text-red-700 text-xs font-semibold"
              >
                Logout Admin
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Admin Workspace */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 h-14 bg-white border-t-[3px] border-t-[#0B1C33] border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              aria-label="Open Admin Navigation"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden min-h-[44px] min-w-[44px] -ml-2 flex items-center justify-center text-[#0B1C33]"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <div className="text-[11px] font-medium text-slate-500">
                MEGA BOOK Admin Console
              </div>
              <h1 className="text-sm sm:text-base font-bold text-[#111827] truncate">
                {currentItem.label}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onPreviewUserPanel}
              className="hidden sm:inline-flex h-9 px-3.5 rounded-lg bg-[#1B4D89] hover:bg-[#143A68] text-white text-xs font-semibold items-center gap-1.5 whitespace-nowrap"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              User Panel
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-6xl w-full mx-auto space-y-4">
          {feedback && (
            <div
              role="status"
              className={`rounded-xl px-4 py-3 text-sm font-medium flex items-center gap-2 border ${
                feedback.isError
                  ? 'bg-red-50 border-red-200 text-red-700'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-800'
              }`}
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{feedback.text}</span>
            </div>
          )}

          {loading || !data ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-500">
              Loading Admin Dashboard...
            </div>
          ) : isMatchSection ? (
            <AdminMatchMarketsSections
              section={activeSection as Parameters<typeof AdminMatchMarketsSections>[0]['section']}
              leagues={data.leagues}
              matches={data.matches}
              onRefresh={loadOverview}
              onFeedback={showFeedback}
            />
          ) : (
            <AdminFinanceAndOpsSections
              section={activeSection as Parameters<typeof AdminFinanceAndOpsSections>[0]['section']}
              metrics={data.metrics}
              users={data.users}
              bets={data.bets}
              withdrawals={data.withdrawals}
              transactions={data.transactions}
              activityLogs={data.activityLogs}
              settings={data.settings}
              onRefresh={loadOverview}
              onFeedback={showFeedback}
              onNavigateSection={(id) => setActiveSection(id as AdminSectionId)}
            />
          )}
        </main>
      </div>
    </div>
  );
}
