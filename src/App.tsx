import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  Home,
  Menu,
  Search,
  Settings,
  Shield,
  Ticket,
  Trophy,
  User,
  Wallet,
  X,
} from 'lucide-react';
import { apiRequest, setInMemoryToken } from './lib/api';
import { formatRupees } from './lib/exchangeEngine';
import type {
  BetRecord,
  League,
  MatchWithMarkets,
  PublicUserProfile,
  WalletRecord,
  WalletTransaction,
  WithdrawalRequest,
} from './shared/types';
import { MegaBookLogo } from './components/MegaBookLogo';
import { AuthScreen } from './components/AuthScreen';
import { UserExchangeHome } from './components/UserExchangeHome';
import { MatchDetailView } from './components/MatchDetailView';
import { BetSlipPanel, type BetSlipSelection } from './components/BetSlipPanel';
import { MyBetsView } from './components/MyBetsView';
import { WalletView } from './components/WalletView';
import { WithdrawalView } from './components/WithdrawalView';
import { ProfileView, type NotificationItem } from './components/ProfileView';
import { AdminDashboard } from './components/admin/AdminDashboard';

type UserPage =
  | 'home'
  | 'matches'
  | 'match-detail'
  | 'my-bets'
  | 'wallet'
  | 'withdrawal'
  | 'profile'
  | 'notifications'
  | 'settings';

interface ExchangePayload {
  leagues: League[];
  matches: MatchWithMarkets[];
  settings: {
    minWithdrawal: number;
    maxWithdrawal: number;
    demoModeOnly: boolean;
    kycVerificationThreshold: number;
    platformAnnouncement: string;
  };
}

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<PublicUserProfile | null>(null);
  const [authView, setAuthView] = useState<'none' | 'login' | 'signup'>('none');
  const [adminPreviewMode, setAdminPreviewMode] = useState(false);

  const [page, setPage] = useState<UserPage>('home');
  const [selectedMatchId, setSelectedMatchId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [drawerOpen, setDrawerOpen] = useState(false);

  const [exchange, setExchange] = useState<ExchangePayload>({
    leagues: [],
    matches: [],
    settings: {
      minWithdrawal: 100,
      maxWithdrawal: 100000,
      demoModeOnly: true,
      kycVerificationThreshold: 50000,
      platformAnnouncement: '',
    },
  });

  const [myBets, setMyBets] = useState<BetRecord[]>([]);
  const [transactions, setTransactions] = useState<WalletTransaction[]>([]);
  const [withdrawals, setWithdrawals] = useState<WithdrawalRequest[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [betSelection, setBetSelection] = useState<BetSlipSelection | null>(null);

  const searchFocusRef = useRef(false);
  const userRef = useRef<PublicUserProfile | null>(null);
  userRef.current = user;

  const fetchExchange = useCallback(async () => {
    try {
      const data = await apiRequest<ExchangePayload>('/api/exchange');
      setExchange(data);
    } catch {
      // keep existing state on transient error
    }
  }, []);

  const fetchUserData = useCallback(async (currentUser: PublicUserProfile | null) => {
    if (!currentUser) {
      setMyBets([]);
      setTransactions([]);
      setWithdrawals([]);
      setNotifications([]);
      return;
    }

    try {
      const notifRes = await apiRequest<{ notifications: NotificationItem[] }>('/api/notifications');
      if (userRef.current?.id === currentUser.id) {
        setNotifications(notifRes.notifications);
      }
    } catch {
      // ignore
    }

    if (currentUser.role === 'user') {
      try {
        const [betsRes, walletRes] = await Promise.all([
          apiRequest<{ bets: BetRecord[] }>('/api/bets/my'),
          apiRequest<{
            wallet: WalletRecord;
            transactions: WalletTransaction[];
            withdrawals: WithdrawalRequest[];
          }>('/api/wallet'),
        ]);
        if (userRef.current?.id === currentUser.id) {
          setMyBets(betsRes.bets);
          setTransactions(walletRes.transactions);
          setWithdrawals(walletRes.withdrawals);
          setUser((prev) =>
            prev && prev.id === currentUser.id ? { ...prev, wallet: walletRes.wallet } : prev
          );
        }
      } catch {
        // ignore
      }
    }
  }, []);

  // Initial session hydration & exchange fetch
  useEffect(() => {
    let active = true;
    (async () => {
      await fetchExchange();
      try {
        const me = await apiRequest<{ authenticated: boolean; user: PublicUserProfile | null }>(
          '/api/auth/me'
        );
        if (active && me.authenticated && me.user) {
          userRef.current = me.user;
          setUser(me.user);
          await fetchUserData(me.user);
        }
      } catch {
        // unauthenticated guest
      } finally {
        if (active) setAuthReady(true);
      }
    })();
    return () => {
      active = false;
    };
  }, [fetchExchange, fetchUserData]);

  // Real-time live SSE updates from Admin mutations
  useEffect(() => {
    const sse = new EventSource('/api/stream');
    sse.onmessage = () => {
      fetchExchange();
      if (userRef.current) {
        fetchUserData(userRef.current);
      }
    };
    return () => {
      sse.close();
    };
  }, [fetchExchange, fetchUserData]);

  // Keep selected match detail synced with live updates
  const selectedMatch = useMemo(() => {
    if (!selectedMatchId) return null;
    return exchange.matches.find((m) => m.id === selectedMatchId) ?? null;
  }, [exchange.matches, selectedMatchId]);

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const handleAuthSuccess = async (loggedInUser: PublicUserProfile) => {
    userRef.current = loggedInUser;
    setUser(loggedInUser);
    setAuthView('none');
    setAdminPreviewMode(false);
    await fetchUserData(loggedInUser);
  };

  const handleLogout = async () => {
    userRef.current = null;
    setUser(null);
    setAdminPreviewMode(false);
    setBetSelection(null);
    setPage('home');
    setMyBets([]);
    setTransactions([]);
    setWithdrawals([]);
    setNotifications([]);
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setInMemoryToken(null);
  };

  const handleOpenMatch = (matchId: string) => {
    setSelectedMatchId(matchId);
    setPage('match-detail');
  };

  const handleSearchTrigger = () => {
    setPage('home');
    searchFocusRef.current = true;
    setTimeout(() => {
      const el = document.querySelector<HTMLInputElement>('input[aria-label="Search League or Match"]');
      el?.focus();
    }, 60);
  };

  const handleMarkNotificationsRead = async () => {
    try {
      await apiRequest('/api/notifications/mark-read', { method: 'POST' });
      setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    } catch {
      // ignore
    }
  };

  const handleBetPlaced = (updatedWallet: WalletRecord) => {
    setUser((prev) => (prev ? { ...prev, wallet: updatedWallet } : prev));
    if (user) {
      fetchUserData(user);
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F3F5F8] flex items-center justify-center">
        <div className="bg-white rounded-2xl border border-slate-200 px-8 py-6 flex flex-col items-center gap-3">
          <MegaBookLogo />
          <div className="text-xs font-medium text-slate-500">Loading Cricket Exchange...</div>
        </div>
      </div>
    );
  }

  // Authorized Admin lands directly in Admin Dashboard without password re-entry
  if (user?.role === 'admin' && !adminPreviewMode) {
    return (
      <AdminDashboard
        onLogout={handleLogout}
        onPreviewUserPanel={() => setAdminPreviewMode(true)}
      />
    );
  }

  // Common Login / Sign Up Screen
  if (authView !== 'none') {
    return (
      <AuthScreen
        initialMode={authView}
        onSuccess={handleAuthSuccess}
        onCancel={() => setAuthView('none')}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#F3F5F8] flex flex-col pb-20">
      {/* Admin Return Strip (only visible to authenticated Admin previewing User Panel) */}
      {user?.role === 'admin' && adminPreviewMode && (
        <div className="bg-[#0B1C33] text-white px-3 sm:px-5 py-2 text-xs flex items-center justify-between gap-2">
          <span className="font-medium truncate">Admin Preview</span>
          <button
            type="button"
            onClick={() => setAdminPreviewMode(false)}
            className="px-3 py-1.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Shield className="w-3.5 h-3.5" />
            Admin Dashboard
          </button>
        </div>
      )}

      {/* Compact Sticky Top Header */}
      <header className="sticky top-0 z-40 bg-white border-t-[3px] border-t-[#0B1C33] border-b border-slate-200 shadow-[0_1px_3px_rgba(11,28,51,0.06)]">
        <div className="max-w-7xl mx-auto h-13 px-3 sm:px-5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              aria-label="Open Navigation Menu"
              onClick={() => setDrawerOpen(true)}
              className="min-h-[44px] min-w-[44px] -ml-1.5 flex items-center justify-center rounded-xl text-[#0B1C33] hover:bg-[#F3F5F8] transition-colors"
            >
              <Menu className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setPage('home');
                setSelectedMatchId(null);
              }}
              className="text-left"
              aria-label="MEGA BOOK Home"
            >
              <MegaBookLogo variant="compact" />
            </button>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {user ? (
              <>
                {user.role === 'user' && (
                  <button
                    type="button"
                    onClick={() => setPage('wallet')}
                    title="Wallet Balance (1 PTS = ₹1)"
                    className="h-9 px-3 rounded-xl bg-[#0B8A4E] hover:bg-[#097240] text-white text-xs font-mono font-bold tabular-nums inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                  >
                    <Wallet className="w-3.5 h-3.5" />
                    <span>{formatRupees(user.wallet.availableBalance)}</span>
                  </button>
                )}

                <button
                  type="button"
                  aria-label="Notifications"
                  onClick={() => setPage('notifications')}
                  className="relative min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-[#0B1C33] hover:bg-[#F3F5F8] transition-colors"
                >
                  <Bell className="w-4 h-4" />
                  {unreadCount > 0 && (
                    <span className="absolute top-1.5 right-1.5 min-w-[16px] h-4 px-1 rounded-full bg-[#1B4D89] text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                      {unreadCount > 9 ? '9+' : unreadCount}
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  aria-label="Profile"
                  onClick={() => setPage('profile')}
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl bg-[#EDF3FA] hover:bg-[#DCE8F6] text-[#0B1C33] transition-colors"
                >
                  <User className="w-4 h-4" />
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setAuthView('login')}
                  className="h-9 px-3.5 rounded-xl border border-[#1B4D89]/30 bg-white hover:bg-[#EDF3FA] hover:border-[#1B4D89] text-xs font-semibold text-[#0B1C33] whitespace-nowrap transition-colors"
                >
                  Login
                </button>
                <button
                  type="button"
                  onClick={() => setAuthView('signup')}
                  className="h-9 px-3.5 rounded-xl bg-[#0B8A4E] hover:bg-[#097240] text-white text-xs font-semibold whitespace-nowrap transition-colors"
                >
                  Sign Up
                </button>
              </>
            )}
          </div>
        </div>

        {/* Official Royal Blue Navigation Bar: Cricket · Search League or Match · My Bets · Settings */}
        <nav
          aria-label="Primary Exchange Bar"
          className="bg-gradient-to-r from-[#143A68] via-[#1B4D89] to-[#143A68] text-white"
        >
          <div className="max-w-7xl mx-auto px-2 sm:px-5 flex items-center justify-between sm:justify-start gap-0.5 sm:gap-2 overflow-x-auto no-scrollbar">
            <button
              type="button"
              onClick={() => {
                setPage('home');
                setSelectedMatchId(null);
              }}
              className={`min-h-[40px] px-2 sm:px-3 text-[11px] sm:text-xs font-bold inline-flex items-center gap-1 sm:gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                page === 'home' || page === 'matches' || page === 'match-detail'
                  ? 'bg-white/15 text-white'
                  : 'text-white/90 hover:bg-white/10'
              }`}
            >
              <Trophy className="w-3.5 h-3.5 shrink-0" />
              Cricket
            </button>

            <button
              type="button"
              aria-label="Search League or Match"
              onClick={handleSearchTrigger}
              className="min-h-[40px] px-2 sm:px-3 text-[11px] sm:text-xs font-bold inline-flex items-center gap-1 sm:gap-1.5 whitespace-nowrap shrink-0 text-white/95 hover:bg-black/10 transition-colors"
            >
              <Search className="w-3.5 h-3.5 shrink-0" />
              <span className="sm:hidden">Search</span>
              <span className="hidden sm:inline">Search League or Match</span>
            </button>

            <button
              type="button"
              onClick={() => setPage('my-bets')}
              className={`min-h-[40px] px-2 sm:px-3 text-[11px] sm:text-xs font-bold inline-flex items-center gap-1 sm:gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                page === 'my-bets'
                  ? 'bg-black/15 text-white'
                  : 'text-white/95 hover:bg-black/10'
              }`}
            >
              <Ticket className="w-3.5 h-3.5 shrink-0" />
              My Bets
            </button>

            <button
              type="button"
              onClick={() => setPage('settings')}
              className={`min-h-[40px] px-2 sm:px-3 text-[11px] sm:text-xs font-bold inline-flex items-center gap-1 sm:gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                page === 'settings'
                  ? 'bg-black/15 text-white'
                  : 'text-white/95 hover:bg-black/10'
              }`}
            >
              <Settings className="w-3.5 h-3.5 shrink-0" />
              Settings
            </button>
          </div>
        </nav>
      </header>

      {/* Slide-over Navigation Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-black/40"
            onClick={() => setDrawerOpen(false)}
          />
          <aside className="relative z-10 w-72 max-w-[85vw] bg-white h-full flex flex-col shadow-xl">
            <div className="h-14 px-4 border-b border-slate-200 flex items-center justify-between">
              <MegaBookLogo variant="compact" />
              <button
                type="button"
                aria-label="Close Menu"
                onClick={() => setDrawerOpen(false)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-3 space-y-1">
              {(
                [
                  { id: 'home', label: 'Cricket Home' },
                  { id: 'matches', label: 'All Cricket Matches' },
                  { id: 'my-bets', label: 'My Bets' },
                  { id: 'wallet', label: 'Wallet' },
                  { id: 'withdrawal', label: 'Withdrawals (UPI / Bank)' },
                  { id: 'notifications', label: 'Notifications' },
                  { id: 'profile', label: 'My Profile' },
                  { id: 'settings', label: 'Settings & Password' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    if (item.id === 'withdrawal' && !user) {
                      setAuthView('login');
                    } else {
                      setPage(item.id);
                    }
                    setDrawerOpen(false);
                  }}
                  className={`w-full min-h-[44px] px-3.5 rounded-xl text-left text-sm font-semibold transition-colors ${
                    page === item.id
                      ? 'bg-[#0B8A4E] text-white'
                      : 'text-[#111827] hover:bg-[#F3F5F8]'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <div className="p-3 border-t border-slate-200">
              {user ? (
                <button
                  type="button"
                  onClick={() => {
                    setDrawerOpen(false);
                    handleLogout();
                  }}
                  className="w-full h-11 rounded-xl border border-red-200 text-red-700 text-sm font-semibold hover:bg-red-50"
                >
                  Logout
                </button>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setDrawerOpen(false);
                      setAuthView('login');
                    }}
                    className="h-11 rounded-xl border border-slate-300 text-sm font-semibold text-[#111827]"
                  >
                    Login
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDrawerOpen(false);
                      setAuthView('signup');
                    }}
                    className="h-11 rounded-xl bg-[#0B8A4E] text-white text-sm font-semibold"
                  >
                    Sign Up
                  </button>
                </div>
              )}
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area (Expands cleanly on 1440px Desktop, Mobile-First on 390px) */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-5 py-4">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Primary Column */}
          <div className="lg:col-span-8 min-w-0">
            {(page === 'home' || page === 'matches') && (
              <UserExchangeHome
                leagues={exchange.leagues}
                matches={exchange.matches}
                searchQuery={searchQuery}
                onSearchChange={setSearchQuery}
                onOpenMatch={handleOpenMatch}
                onSelectBet={(sel) => setBetSelection(sel)}
                announcement={exchange.settings.platformAnnouncement}
              />
            )}

            {page === 'match-detail' && selectedMatch && (
              <MatchDetailView
                match={selectedMatch}
                onBack={() => setPage('home')}
                onSelectBet={(sel) => setBetSelection(sel)}
              />
            )}

            {page === 'match-detail' && !selectedMatch && (
              <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center">
                <p className="text-base font-bold text-[#111827]">Match unavailable</p>
                <button
                  type="button"
                  onClick={() => setPage('home')}
                  className="mt-4 h-10 px-5 rounded-xl bg-[#0B8A4E] text-white text-sm font-semibold"
                >
                  Back to Cricket Markets
                </button>
              </div>
            )}

            {page === 'my-bets' && (
              <MyBetsView
                bets={myBets}
                isLoggedIn={Boolean(user)}
                onRequireLogin={() => setAuthView('login')}
                onBrowseMatches={() => setPage('home')}
              />
            )}

            {page === 'wallet' && (
              <WalletView
                wallet={user?.wallet ?? null}
                transactions={transactions}
                isLoggedIn={Boolean(user)}
                onRequireLogin={() => setAuthView('login')}
                onOpenWithdrawal={() => setPage('withdrawal')}
              />
            )}

            {page === 'withdrawal' && user && (
              <WithdrawalView
                wallet={user.wallet}
                withdrawals={withdrawals}
                limits={{
                  minWithdrawal: exchange.settings.minWithdrawal,
                  maxWithdrawal: exchange.settings.maxWithdrawal,
                  demoModeOnly: exchange.settings.demoModeOnly,
                }}
                onBack={() => setPage('wallet')}
                onWalletUpdated={(w) => setUser((prev) => (prev ? { ...prev, wallet: w } : prev))}
                onRefreshWallet={() => fetchUserData(user)}
              />
            )}

            {(page === 'profile' || page === 'notifications' || page === 'settings') && (
              <ProfileView
                key={page}
                user={user}
                notifications={notifications}
                initialTab={
                  page === 'notifications'
                    ? 'notifications'
                    : page === 'settings'
                      ? 'settings'
                      : 'profile'
                }
                onRequireLogin={() => setAuthView('login')}
                onLogout={handleLogout}
                onUserUpdated={(updated) => setUser(updated)}
                onMarkNotificationsRead={handleMarkNotificationsRead}
              />
            )}
          </div>

          {/* Desktop Right Sidebar: Sticky Bet Slip + Open Bets + Quick Alerts */}
          <aside className="hidden lg:block lg:col-span-4 space-y-4 sticky top-28">
            <BetSlipPanel
              selection={betSelection}
              user={user}
              onClose={() => setBetSelection(null)}
              onRequireLogin={() => setAuthView('login')}
              onBetPlaced={handleBetPlaced}
            />

            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-[#111827]">Open Bets</h2>
                <button
                  type="button"
                  onClick={() => setPage('my-bets')}
                  className="text-xs font-semibold text-[#1B4D89] hover:text-[#143A68]"
                >
                  View All
                </button>
              </div>
              {!user ? (
                <p className="text-xs text-slate-500">
                  Login to place bets and track your accepted ratios here.
                </p>
              ) : myBets.filter((b) => b.result === 'PENDING').length === 0 ? (
                <p className="text-xs text-slate-500">No pending bets right now.</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {myBets
                    .filter((b) => b.result === 'PENDING')
                    .slice(0, 4)
                    .map((b) => (
                      <div key={b.id} className="py-2 text-xs flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-bold text-[#111827] truncate">{b.selectedTeam}</div>
                          <div className="text-slate-500 truncate">
                            {b.side} @ {b.acceptedRatio} · {b.matchName}
                          </div>
                        </div>
                        <span className="font-mono font-bold text-[#0B1C33] tabular-nums shrink-0">
                          {formatRupees(b.stake)}
                        </span>
                      </div>
                    ))}
                </div>
              )}
            </div>

            {notifications.length > 0 && (
              <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold text-[#111827]">Latest Alerts</h2>
                  <button
                    type="button"
                    onClick={() => setPage('notifications')}
                    className="text-xs font-semibold text-[#1B4D89]"
                  >
                    All Alerts
                  </button>
                </div>
                <div className="space-y-2">
                  {notifications.slice(0, 3).map((n) => (
                    <div key={n.id} className="text-xs pb-2 border-b border-slate-100 last:border-b-0 last:pb-0">
                      <div className="font-semibold text-[#111827]">{n.title}</div>
                      <div className="text-slate-600 line-clamp-2 mt-0.5">{n.message}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </aside>
        </div>
      </main>

      {/* Mobile Bet Slip Bottom Sheet */}
      {betSelection && (
        <div className="fixed inset-0 z-50 lg:hidden flex items-end">
          <div
            className="fixed inset-0 bg-black/50"
            onClick={() => setBetSelection(null)}
          />
          <div className="relative z-10 w-full max-h-[85vh] overflow-y-auto p-3 pb-safe">
            <BetSlipPanel
              selection={betSelection}
              user={user}
              onClose={() => setBetSelection(null)}
              onRequireLogin={() => {
                setBetSelection(null);
                setAuthView('login');
              }}
              onBetPlaced={handleBetPlaced}
            />
          </div>
        </div>
      )}

      {/* Fixed Bottom Navigation (Home · Matches · My Bets · Wallet · Profile) */}
      <nav
        aria-label="Bottom Navigation"
        className="fixed bottom-0 left-0 right-0 z-40 bg-white border-t border-slate-200 pb-safe"
      >
        <div className="grid grid-cols-5 h-14 max-w-xl mx-auto">
          {(
            [
              { id: 'home', label: 'Home', icon: Home },
              { id: 'matches', label: 'Matches', icon: Trophy },
              { id: 'my-bets', label: 'My Bets', icon: Ticket },
              { id: 'wallet', label: 'Wallet', icon: Wallet },
              { id: 'profile', label: 'Profile', icon: User },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active =
              page === tab.id ||
              (tab.id === 'matches' && page === 'match-detail') ||
              (tab.id === 'wallet' && page === 'withdrawal') ||
              (tab.id === 'profile' && (page === 'notifications' || page === 'settings'));

            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setPage(tab.id)}
                className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors ${
                  active ? 'text-[#0B8A4E]' : 'text-slate-500 hover:text-[#111827]'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="leading-none">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
