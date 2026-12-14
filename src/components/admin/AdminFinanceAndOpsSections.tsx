import React, { useEffect, useState } from 'react';
import { Check, Megaphone, Search, Wallet, X } from 'lucide-react';
import { apiRequest, createIdempotencyKey } from '../../lib/api';
import { formatKycLabel, formatPoints, formatRupees, formatTransactionType } from '../../lib/exchangeEngine';
import type {
  AdminActivityLog,
  AdminDashboardMetrics,
  AdminUserSummary,
  BetRecord,
  PlatformSettings,
  WalletTransaction,
  WithdrawalRequest,
} from '../../shared/types';

export interface AdminOpsSectionProps {
  section:
    | 'dashboard'
    | 'users'
    | 'wallets'
    | 'withdrawals'
    | 'transactions'
    | 'logs'
    | 'settings';
  metrics: AdminDashboardMetrics;
  users: AdminUserSummary[];
  bets: BetRecord[];
  withdrawals: WithdrawalRequest[];
  transactions: WalletTransaction[];
  activityLogs: AdminActivityLog[];
  settings: PlatformSettings;
  onRefresh: () => Promise<void>;
  onFeedback: (msg: string, isError?: boolean) => void;
  onNavigateSection: (sectionId: string) => void;
}

export function AdminFinanceAndOpsSections({
  section,
  metrics,
  users,
  bets,
  withdrawals,
  transactions,
  activityLogs,
  settings,
  onRefresh,
  onFeedback,
  onNavigateSection,
}: AdminOpsSectionProps) {
  const [userSearch, setUserSearch] = useState('');
  const [walletSearch, setWalletSearch] = useState('');
  const [expandedWalletUserId, setExpandedWalletUserId] = useState<string | null>(null);
  const [inlineAmounts, setInlineAmounts] = useState<Record<string, string>>({});
  const [busyWalletUserId, setBusyWalletUserId] = useState<string | null>(null);
  const [selectedUserId, setSelectedUserId] = useState(users[0]?.id || '');
  const [creditAmount, setCreditAmount] = useState('5000');
  const [creditMode, setCreditMode] = useState<'CREDIT' | 'DEBIT' | 'SET'>('CREDIT');
  const [creditRef, setCreditRef] = useState('');

  // Settings & Announcement forms
  const [minWd, setMinWd] = useState(String(settings.minWithdrawal));
  const [maxWd, setMaxWd] = useState(String(settings.maxWithdrawal));
  const [welcomePts, setWelcomePts] = useState(String(settings.defaultWelcomeCredits));
  const [kycThresh, setKycThresh] = useState(String(settings.kycVerificationThreshold));
  const [bannerText, setBannerText] = useState(settings.platformAnnouncement);

  const [announceTitle, setAnnounceTitle] = useState('');
  const [announceMsg, setAnnounceMsg] = useState('');

  const [curAdminPw, setCurAdminPw] = useState('');
  const [newAdminPw, setNewAdminPw] = useState('');
  const [confirmAdminPw, setConfirmAdminPw] = useState('');

  useEffect(() => {
    if (!users.some((u) => u.id === selectedUserId) && users.length > 0) {
      setSelectedUserId(users[0].id);
    }
  }, [users, selectedUserId]);

  useEffect(() => {
    setMinWd(String(settings.minWithdrawal));
    setMaxWd(String(settings.maxWithdrawal));
    setWelcomePts(String(settings.defaultWelcomeCredits));
    setKycThresh(String(settings.kycVerificationThreshold));
    setBannerText(settings.platformAnnouncement);
  }, [settings]);

  const filteredUsers = users.filter((u) => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      u.fullName.toLowerCase().includes(q) ||
      u.mobileNumber.includes(q) ||
      u.id.toLowerCase().includes(q)
    );
  });

  const filteredWalletUsers = users.filter((u) => {
    const q = walletSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      u.fullName.toLowerCase().includes(q) ||
      u.mobileNumber.includes(q) ||
      u.id.toLowerCase().includes(q)
    );
  });

  const executeDirectWalletUpdate = async (
    user: AdminUserSummary,
    mode: 'CREDIT' | 'DEBIT' | 'SET',
    amountValue: number,
    reference?: string
  ) => {
    if (!Number.isFinite(amountValue) || (mode === 'SET' ? amountValue < 0 : amountValue <= 0)) {
      onFeedback(
        mode === 'SET'
          ? 'Enter a valid balance amount (0 or greater).'
          : 'Enter a valid positive amount.',
        true
      );
      return;
    }

    setBusyWalletUserId(user.id);
    try {
      const result = await apiRequest<{
        wallet: { availableBalance: number };
        unchanged?: boolean;
      }>('/api/admin/wallets/adjust', {
        method: 'POST',
        body: {
          userId: user.id,
          amount: amountValue,
          mode,
          reference: reference?.trim() || undefined,
          idempotencyKey: createIdempotencyKey('wal'),
        },
      });
      await onRefresh();
      if (result.unchanged) {
        onFeedback(`${user.fullName}'s wallet is already ${formatRupees(result.wallet.availableBalance)}.`);
      } else if (mode === 'SET') {
        onFeedback(`Set ${user.fullName}'s wallet balance to ${formatRupees(result.wallet.availableBalance)}.`);
      } else if (mode === 'CREDIT') {
        onFeedback(`Added ${formatRupees(amountValue)} to ${user.fullName} (Balance: ${formatRupees(result.wallet.availableBalance)}).`);
      } else {
        onFeedback(`Deducted ${formatRupees(amountValue)} from ${user.fullName} (Balance: ${formatRupees(result.wallet.availableBalance)}).`);
      }
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Wallet update failed.', true);
    } finally {
      setBusyWalletUserId(null);
    }
  };

  const handleWalletAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetUser = users.find((u) => u.id === selectedUserId);
    if (!targetUser) {
      onFeedback('Select a user account.', true);
      return;
    }
    await executeDirectWalletUpdate(targetUser, creditMode, Number(creditAmount), creditRef);
    setCreditRef('');
  };

  const handleUserToggle = async (user: AdminUserSummary) => {
    try {
      await apiRequest(`/api/admin/users/${user.id}`, {
        method: 'PATCH',
        body: { active: !user.active },
      });
      await onRefresh();
      onFeedback(`User ${user.fullName} is now ${user.active ? 'deactivated' : 'active'}.`);
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Failed to update user.', true);
    }
  };

  const handleUserKyc = async (user: AdminUserSummary) => {
    try {
      await apiRequest(`/api/admin/users/${user.id}`, {
        method: 'PATCH',
        body: { kycStatus: 'VERIFIED' },
      });
      await onRefresh();
      onFeedback(`Marked ${user.fullName} KYC as VERIFIED.`);
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Failed to verify KYC.', true);
    }
  };

  const handleWithdrawalReview = async (id: string, status: 'COMPLETED' | 'REJECTED') => {
    try {
      await apiRequest(`/api/admin/withdrawals/${id}`, {
        method: 'PATCH',
        body: { status },
      });
      await onRefresh();
      onFeedback(`Withdrawal marked ${status}.`);
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Unable to review withdrawal.', true);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/admin/settings', {
        method: 'PATCH',
        body: {
          minWithdrawal: Number(minWd),
          maxWithdrawal: Number(maxWd),
          defaultWelcomeCredits: Number(welcomePts),
          kycVerificationThreshold: Number(kycThresh),
          platformAnnouncement: bannerText,
        },
      });
      await onRefresh();
      onFeedback('Platform settings and withdrawal limits updated.');
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Failed to save settings.', true);
    }
  };

  const handleBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/admin/announcements', {
        method: 'POST',
        body: { title: announceTitle, message: announceMsg },
      });
      setAnnounceTitle('');
      setAnnounceMsg('');
      await onRefresh();
      onFeedback('Announcement notification sent to all users.');
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Failed to send announcement.', true);
    }
  };

  const handleChangeAdminPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/auth/change-password', {
        method: 'POST',
        body: {
          currentPassword: curAdminPw,
          newPassword: newAdminPw,
          confirmPassword: confirmAdminPw,
        },
      });
      setCurAdminPw('');
      setNewAdminPw('');
      setConfirmAdminPw('');
      onFeedback('Admin password updated securely.');
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Failed to change password.', true);
    }
  };

  // 1. DASHBOARD OVERVIEW
  if (section === 'dashboard') {
    const kpis = [
      { label: 'Total Users', value: metrics.totalUsers.toLocaleString(), action: 'users' },
      { label: 'Active Users', value: metrics.activeUsers.toLocaleString(), action: 'users' },
      { label: 'Total Matches', value: metrics.totalMatches.toLocaleString(), action: 'match-management' },
      { label: 'Active Markets', value: metrics.activeMarkets.toLocaleString(), action: 'ratio-management' },
      {
        label: 'Total Wallet Credits',
        value: formatRupees(metrics.totalWalletCredits),
        action: 'wallets',
      },
      {
        label: 'Withdrawal Requests',
        value: metrics.withdrawalRequests.toLocaleString(),
        action: 'withdrawals',
      },
      {
        label: 'Completed Transactions',
        value: metrics.completedTransactions.toLocaleString(),
        action: 'transactions',
      },
    ];

    return (
      <div className="space-y-5">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          {kpis.map((kpi) => (
            <button
              key={kpi.label}
              type="button"
              onClick={() => onNavigateSection(kpi.action)}
              className="bg-white rounded-2xl border border-slate-200 hover:border-[#1B4D89] p-4 text-left transition-colors"
            >
              <div className="text-xs font-medium text-slate-500">{kpi.label}</div>
              <div className="font-mono text-xl font-bold text-[#0B1C33] tabular-nums mt-1.5">
                {kpi.value}
              </div>
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Recent User Bets */}
          <section className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#111827]">Recent User Bets</h3>
              <button
                type="button"
                onClick={() => onNavigateSection('result-management')}
                className="text-xs font-semibold text-[#1B4D89]"
              >
                Settle Results
              </button>
            </div>
            {bets.length === 0 ? (
              <div className="p-5 text-sm text-slate-500">No bets recorded yet.</div>
            ) : (
              <div className="divide-y divide-slate-100">
                {bets.slice(0, 6).map((b) => (
                  <div key={b.id} className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="font-bold text-[#111827] truncate">
                        {b.userName} · {b.selectedTeam} ({b.side} @ {b.acceptedRatio})
                      </div>
                      <div className="text-slate-500 truncate">{b.matchName} · {b.marketName}</div>
                    </div>
                    <div className="text-right shrink-0 font-mono tabular-nums">
                      <div className="font-bold text-[#111827]">{formatRupees(b.stake)}</div>
                      <div className="font-semibold text-[#0B8A4E]">{b.result}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Recent Admin Activity */}
          <section className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#111827]">Recent Admin Activity</h3>
              <button
                type="button"
                onClick={() => onNavigateSection('logs')}
                className="text-xs font-semibold text-[#1B4D89]"
              >
                View All Logs
              </button>
            </div>
            <div className="divide-y divide-slate-100">
              {activityLogs.slice(0, 6).map((log) => (
                <div key={log.id} className="px-4 py-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-[#0B1C33]">{log.action}</span>
                    <span className="font-mono text-slate-500">{log.logCode}</span>
                  </div>
                  <div className="text-slate-600 mt-0.5">{log.summary}</div>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    );
  }

  const renderDirectWalletControls = (u: AdminUserSummary, compact = false) => {
    const isBusy = busyWalletUserId === u.id;
    const rawVal = inlineAmounts[u.id] ?? '';
    const parsedVal = rawVal.trim() === '' ? Number.NaN : Number(rawVal);

    return (
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-semibold text-slate-500 mr-1">Quick:</span>
          {[500, 1000, 5000].map((preset) => (
            <button
              key={`add-${preset}`}
              type="button"
              disabled={isBusy}
              onClick={() => executeDirectWalletUpdate(u, 'CREDIT', preset, `Admin Quick +₹${preset}`)}
              className="h-8 px-2.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-[#0B8A4E] text-xs font-mono font-bold tabular-nums disabled:opacity-50"
            >
              +₹{preset.toLocaleString('en-IN')}
            </button>
          ))}
          <button
            type="button"
            disabled={isBusy || u.wallet.availableBalance < 500}
            onClick={() => executeDirectWalletUpdate(u, 'DEBIT', 500, 'Admin Quick -₹500')}
            className="h-8 px-2.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 text-xs font-mono font-bold tabular-nums disabled:opacity-40"
          >
            -₹500
          </button>
          <button
            type="button"
            disabled={isBusy || u.wallet.availableBalance === 0}
            onClick={() => executeDirectWalletUpdate(u, 'SET', 0, 'Admin Direct Reset to ₹0')}
            className="h-8 px-2.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold disabled:opacity-40"
          >
            Reset ₹0
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="number"
            min={0}
            step="any"
            value={rawVal}
            onChange={(e) =>
              setInlineAmounts((prev) => ({
                ...prev,
                [u.id]: e.target.value,
              }))
            }
            placeholder="Amount (₹ / PTS)"
            aria-label={`Wallet amount for ${u.fullName}`}
            className="h-9 w-40 px-3 rounded-lg border border-slate-300 bg-white font-mono text-sm font-bold tabular-nums text-[#111827]"
          />
          <button
            type="button"
            disabled={isBusy || !Number.isFinite(parsedVal) || parsedVal <= 0}
            onClick={async () => {
              await executeDirectWalletUpdate(u, 'CREDIT', parsedVal, 'Admin Direct Credit');
              setInlineAmounts((prev) => ({ ...prev, [u.id]: '' }));
            }}
            className="h-9 px-3 rounded-lg bg-[#0B8A4E] hover:bg-[#097240] text-white text-xs font-semibold disabled:opacity-45"
          >
            Add (+)
          </button>
          <button
            type="button"
            disabled={isBusy || !Number.isFinite(parsedVal) || parsedVal <= 0}
            onClick={async () => {
              await executeDirectWalletUpdate(u, 'DEBIT', parsedVal, 'Admin Direct Deduction');
              setInlineAmounts((prev) => ({ ...prev, [u.id]: '' }));
            }}
            className="h-9 px-3 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold disabled:opacity-45"
          >
            Deduct (-)
          </button>
          <button
            type="button"
            disabled={isBusy || !Number.isFinite(parsedVal) || parsedVal < 0}
            onClick={async () => {
              await executeDirectWalletUpdate(u, 'SET', parsedVal, 'Admin Direct Exact Balance Set');
              setInlineAmounts((prev) => ({ ...prev, [u.id]: '' }));
            }}
            className="h-9 px-3 rounded-lg bg-[#0B1C33] hover:bg-[#132B4C] text-white text-xs font-semibold disabled:opacity-45"
          >
            Set Exact
          </button>
          {compact && (
            <button
              type="button"
              onClick={() => {
                setSelectedUserId(u.id);
                onNavigateSection('wallets');
              }}
              className="h-9 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 ml-auto"
            >
              Open Full Wallet Panel
            </button>
          )}
        </div>
      </div>
    );
  };

  // 2. USER MANAGEMENT
  if (section === 'users') {
    return (
      <div className="space-y-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-[#111827]">Registered Users ({users.length})</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Click Manage Wallet on any user row to add, deduct, set exact balance, or reset to 0 directly.
            </p>
          </div>
          <div className="relative min-w-[240px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={userSearch}
              onChange={(e) => setUserSearch(e.target.value)}
              placeholder="Search name, phone, ID..."
              className="w-full h-10 pl-9 pr-3 rounded-xl border border-slate-300 text-sm"
            />
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
              <tr>
                <th className="py-3 px-4">User</th>
                <th className="py-3 px-4">Mobile (Admin Only)</th>
                <th className="py-3 px-4 text-right">Wallet Balance</th>
                <th className="py-3 px-4 text-right">Bets</th>
                <th className="py-3 px-4">KYC / Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredUsers.map((u) => {
                const isWalletOpen = expandedWalletUserId === u.id;
                return (
                  <React.Fragment key={u.id}>
                    <tr className={isWalletOpen ? 'bg-[#EDF3FA]/60' : undefined}>
                      <td className="py-3 px-4">
                        <div className="font-bold text-[#111827]">{u.fullName}</div>
                        <div className="text-xs font-mono text-slate-500">{u.id}</div>
                      </td>
                      <td className="py-3 px-4 font-mono text-xs tabular-nums">
                        {u.countryCode} {u.mobileNumber}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-bold text-[#0B8A4E] tabular-nums">
                        {formatRupees(u.wallet.availableBalance)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">{u.totalBets}</td>
                      <td className="py-3 px-4 text-xs">
                        <div className="font-semibold">{u.active ? 'ACTIVE' : 'DISABLED'}</div>
                        <div className="text-slate-500">{formatKycLabel(u.kycStatus)}</div>
                      </td>
                      <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedWalletUserId((prev) => (prev === u.id ? null : u.id))
                          }
                          className={`h-8 px-2.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 ${
                            isWalletOpen
                              ? 'bg-[#0B1C33] text-white'
                              : 'bg-emerald-50 text-[#0B8A4E] hover:bg-emerald-100'
                          }`}
                        >
                          <Wallet className="w-3.5 h-3.5" />
                          {isWalletOpen ? 'Close Wallet' : 'Manage Wallet'}
                        </button>
                        {u.kycStatus !== 'VERIFIED' && (
                          <button
                            type="button"
                            onClick={() => handleUserKyc(u)}
                            className="h-8 px-2.5 rounded-lg bg-[#EDF3FA] text-[#1B4D89] text-xs font-semibold hover:bg-[#DCE8F6]"
                          >
                            Verify KYC
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleUserToggle(u)}
                          className={`h-8 px-2.5 rounded-lg text-xs font-semibold ${
                            u.active
                              ? 'bg-red-50 text-red-700 hover:bg-red-100'
                              : 'bg-emerald-50 text-[#0B8A4E] hover:bg-emerald-100'
                          }`}
                        >
                          {u.active ? 'Disable' : 'Activate'}
                        </button>
                      </td>
                    </tr>
                    {isWalletOpen && (
                      <tr className="bg-slate-50/90">
                        <td colSpan={6} className="px-4 py-3.5 border-t border-slate-200">
                          <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                            <div className="text-xs font-bold text-[#0B1C33]">
                              Direct Wallet Control — {u.fullName} (1 PTS = ₹1)
                            </div>
                            <div className="text-xs font-mono font-bold text-[#0B8A4E] tabular-nums">
                              Current Balance: {formatRupees(u.wallet.availableBalance)} ({formatPoints(u.wallet.availableBalance)} PTS)
                            </div>
                          </div>
                          {renderDirectWalletControls(u, true)}
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  // 3. WALLET MANAGEMENT
  if (section === 'wallets') {
    return (
      <div className="space-y-5">
        {/* Direct Per-User Wallet Management */}
        <section className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-[#111827]">
                Direct User Wallet Management ({users.length})
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Single unified wallet per user (1 PTS = ₹1). Add credits, deduct funds, set an exact balance, or reset to ₹0 directly.
              </p>
            </div>
            <div className="relative min-w-[260px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={walletSearch}
                onChange={(e) => setWalletSearch(e.target.value)}
                placeholder="Search name, phone, ID..."
                className="w-full h-10 pl-9 pr-3 rounded-xl border border-slate-300 text-sm"
              />
            </div>
          </div>

          <div className="divide-y divide-slate-200">
            {filteredWalletUsers.length === 0 ? (
              <div className="p-6 text-sm text-slate-500">No matching users found.</div>
            ) : (
              filteredWalletUsers.map((u) => (
                <div key={u.id} className="p-4 space-y-3 hover:bg-slate-50/50 transition-colors">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="font-bold text-[#111827]">{u.fullName}</div>
                      <div className="text-xs font-mono text-slate-500 tabular-nums">
                        {u.countryCode} {u.mobileNumber} · {u.id}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-4 text-right font-mono tabular-nums">
                      <div>
                        <div className="text-[11px] font-sans text-slate-500">Available Balance</div>
                        <div className="text-base font-bold text-[#0B8A4E]">
                          {formatRupees(u.wallet.availableBalance)}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {formatPoints(u.wallet.availableBalance)} PTS
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] font-sans text-slate-500">Total Credits</div>
                        <div className="text-xs font-semibold text-slate-700">
                          {formatRupees(u.wallet.totalCredits)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] font-sans text-slate-500">Withdrawals</div>
                        <div className="text-xs font-semibold text-slate-700">
                          {formatRupees(u.wallet.totalWithdrawals)}
                        </div>
                      </div>
                    </div>
                  </div>
                  {renderDirectWalletControls(u)}
                </div>
              ))
            )}
          </div>
        </section>

        {/* Detailed Adjustment Form with Custom Audit Reference */}
        <form
          onSubmit={handleWalletAdjust}
          className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4 max-w-2xl"
        >
          <div>
            <h3 className="text-base font-bold text-[#111827]">
              Custom Wallet Adjustment with Audit Reference
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">
              Attach a custom reference note to a wallet credit, debit, or exact balance update (1 PTS = ₹1).
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="sm:col-span-2">
              <label htmlFor="wal-user" className="block text-xs font-semibold text-slate-700 mb-1">
                Select User Account
              </label>
              <select
                id="wal-user"
                value={selectedUserId}
                onChange={(e) => setSelectedUserId(e.target.value)}
                className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white text-sm font-semibold"
              >
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.fullName} ({u.countryCode} {u.mobileNumber}) — Balance: {formatRupees(u.wallet.availableBalance)}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="wal-mode" className="block text-xs font-semibold text-slate-700 mb-1">
                Operation Type
              </label>
              <select
                id="wal-mode"
                value={creditMode}
                onChange={(e) => setCreditMode(e.target.value as 'CREDIT' | 'DEBIT' | 'SET')}
                className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white text-sm font-semibold"
              >
                <option value="CREDIT">Add Wallet Credits (+)</option>
                <option value="DEBIT">Debit Adjustment (-)</option>
                <option value="SET">Set Exact Balance (=)</option>
              </select>
            </div>

            <div>
              <label htmlFor="wal-amt" className="block text-xs font-semibold text-slate-700 mb-1">
                {creditMode === 'SET' ? 'Target Balance (₹ / PTS)' : 'Amount (₹ / PTS)'}
              </label>
              <input
                id="wal-amt"
                type="number"
                min={creditMode === 'SET' ? 0 : 1}
                step="any"
                value={creditAmount}
                onChange={(e) => setCreditAmount(e.target.value)}
                className="w-full h-10 px-3 rounded-xl border border-slate-300 font-mono font-bold tabular-nums"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="wal-ref" className="block text-xs font-semibold text-slate-700 mb-1">
                Authorization Reference / Note
              </label>
              <input
                id="wal-ref"
                type="text"
                value={creditRef}
                onChange={(e) => setCreditRef(e.target.value)}
                placeholder="e.g., Manual Balance Allocation"
                className="w-full h-10 px-3 rounded-xl border border-slate-300 text-sm"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={busyWalletUserId !== null}
            className="h-10 px-5 rounded-xl bg-[#0B8A4E] hover:bg-[#097240] text-white text-sm font-semibold disabled:opacity-50"
          >
            Process Atomic Wallet Update
          </button>
        </form>
      </div>
    );
  }

  // 4. WITHDRAWAL MANAGEMENT
  if (section === 'withdrawals') {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="px-4 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-base font-bold text-[#111827]">
            Withdrawal Requests ({withdrawals.length})
          </h2>
          <span className="text-xs font-mono text-slate-500">1 PTS = ₹1</span>
        </div>

        {withdrawals.length === 0 ? (
          <div className="p-6 text-center text-sm text-slate-500">
            No withdrawal requests submitted yet.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {withdrawals.map((wd) => (
              <div
                key={wd.id}
                className="p-4 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="space-y-0.5 text-xs">
                  <div className="text-sm font-bold text-[#111827]">
                    {wd.userName || wd.userId} · {formatRupees(wd.amount)} ({wd.method})
                  </div>
                  <div className="font-mono text-slate-600">
                    {wd.transactionId} · {wd.reference}
                  </div>
                  <div className="text-slate-600">
                    {wd.method === 'UPI'
                      ? `UPI: ${wd.upiId || wd.maskedDestination}`
                      : `Bank: ${wd.accountHolderName} · ${wd.bankName} · A/C ${wd.accountNumber} · IFSC ${wd.ifscCode}`}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <span
                    className={`text-xs font-bold ${
                      wd.status === 'COMPLETED'
                        ? 'text-[#0B8A4E]'
                        : wd.status === 'REJECTED'
                          ? 'text-red-600'
                          : 'text-amber-600'
                    }`}
                  >
                    {wd.status}
                  </span>
                  {wd.status !== 'COMPLETED' && (
                    <button
                      type="button"
                      onClick={() => handleWithdrawalReview(wd.id, 'COMPLETED')}
                      className="h-9 px-3 rounded-lg bg-[#0B8A4E] text-white text-xs font-semibold inline-flex items-center gap-1"
                    >
                      <Check className="w-3.5 h-3.5" />
                      Approve
                    </button>
                  )}
                  {wd.status !== 'REJECTED' && (
                    <button
                      type="button"
                      onClick={() => handleWithdrawalReview(wd.id, 'REJECTED')}
                      className="h-9 px-3 rounded-lg border border-red-200 text-red-700 hover:bg-red-50 text-xs font-semibold inline-flex items-center gap-1"
                    >
                      <X className="w-3.5 h-3.5" />
                      Reject & Refund
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  // 5. TRANSACTION HISTORY
  if (section === 'transactions') {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
        <div className="px-4 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-base font-bold text-[#111827]">
            Complete Transaction Ledger ({transactions.length})
          </h2>
        </div>
        <table className="w-full text-left text-xs sm:text-sm">
          <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
            <tr>
              <th className="py-3 px-4">Transaction ID</th>
              <th className="py-3 px-4">User</th>
              <th className="py-3 px-4">Type</th>
              <th className="py-3 px-4">Reference</th>
              <th className="py-3 px-4">Status</th>
              <th className="py-3 px-4 text-right">Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {transactions.map((txn) => (
              <tr key={txn.id}>
                <td className="py-3 px-4 font-mono text-xs">{txn.transactionId}</td>
                <td className="py-3 px-4 font-semibold">{txn.userName || txn.userId}</td>
                <td className="py-3 px-4 text-xs">{formatTransactionType(txn.type)}</td>
                <td className="py-3 px-4 text-xs text-slate-600 max-w-xs truncate">
                  {txn.reference}
                </td>
                <td className="py-3 px-4 text-xs font-semibold">{txn.status}</td>
                <td
                  className={`py-3 px-4 text-right font-mono font-bold tabular-nums ${
                    txn.amount >= 0 ? 'text-[#0B8A4E]' : 'text-[#111827]'
                  }`}
                >
                  {txn.amount >= 0 ? '+' : ''}
                  {formatRupees(txn.amount)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  // 6. ADMIN ACTIVITY LOGS
  if (section === 'logs') {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="px-4 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-base font-bold text-[#111827]">
            Admin Activity Audit Logs ({activityLogs.length})
          </h2>
        </div>
        <div className="divide-y divide-slate-100">
          {activityLogs.map((log) => (
            <div key={log.id} className="px-4 py-3 flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className="text-xs font-semibold text-[#1B4D89]">
                  {log.section} · {log.action}
                </div>
                <div className="text-sm font-bold text-[#111827] mt-0.5">{log.target}</div>
                <div className="text-xs text-slate-600 mt-0.5">{log.summary}</div>
              </div>
              <span className="font-mono text-xs text-slate-500">{log.logCode}</span>
            </div>
          ))}
        </div>
      </div>
    );
  }

  // 7. SETTINGS
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
      <form
        onSubmit={handleSaveSettings}
        className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4"
      >
        <h2 className="text-base font-bold text-[#111827]">Withdrawal & Wallet Limits (1 PTS = ₹1)</h2>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Min Withdrawal (₹ / PTS)
            </label>
            <input
              type="number"
              value={minWd}
              onChange={(e) => setMinWd(e.target.value)}
              className="w-full h-10 px-3 rounded-xl border border-slate-300 font-mono font-bold tabular-nums"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Max Withdrawal (₹ / PTS)
            </label>
            <input
              type="number"
              value={maxWd}
              onChange={(e) => setMaxWd(e.target.value)}
              className="w-full h-10 px-3 rounded-xl border border-slate-300 font-mono font-bold tabular-nums"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Registration Opening Balance (₹ / PTS)
            </label>
            <input
              type="number"
              value={welcomePts}
              onChange={(e) => setWelcomePts(e.target.value)}
              className="w-full h-10 px-3 rounded-xl border border-slate-300 font-mono font-bold tabular-nums"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              KYC Threshold (₹ / PTS)
            </label>
            <input
              type="number"
              value={kycThresh}
              onChange={(e) => setKycThresh(e.target.value)}
              className="w-full h-10 px-3 rounded-xl border border-slate-300 font-mono font-bold tabular-nums"
            />
          </div>
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">
            Homepage Announcement Banner
          </label>
          <textarea
            rows={3}
            value={bannerText}
            onChange={(e) => setBannerText(e.target.value)}
            className="w-full p-3 rounded-xl border border-slate-300 text-sm"
          />
        </div>
        <button
          type="submit"
          className="h-10 px-5 rounded-xl bg-[#0B8A4E] hover:bg-[#097240] text-white text-sm font-semibold"
        >
          Save Platform Limits
        </button>
      </form>

      <div className="space-y-5">
        <form
          onSubmit={handleBroadcast}
          className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3.5"
        >
          <div className="flex items-center gap-2">
            <Megaphone className="w-4 h-4 text-[#1B4D89]" />
            <h2 className="text-base font-bold text-[#111827]">Broadcast User Announcement</h2>
          </div>
          <input
            type="text"
            value={announceTitle}
            onChange={(e) => setAnnounceTitle(e.target.value)}
            placeholder="Announcement headline"
            className="w-full h-10 px-3 rounded-xl border border-slate-300 text-sm"
          />
          <textarea
            rows={2}
            value={announceMsg}
            onChange={(e) => setAnnounceMsg(e.target.value)}
            placeholder="Message delivered to all users in Notifications"
            className="w-full p-3 rounded-xl border border-slate-300 text-sm"
          />
          <button
            type="submit"
            className="h-10 px-5 rounded-xl bg-[#1B4D89] hover:bg-[#143A68] text-white text-sm font-semibold"
          >
            Send Announcement
          </button>
        </form>

        <form
          onSubmit={handleChangeAdminPassword}
          className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3"
        >
          <h2 className="text-base font-bold text-[#111827]">Update Admin Password</h2>
          <input
            type="password"
            value={curAdminPw}
            onChange={(e) => setCurAdminPw(e.target.value)}
            placeholder="Current Password"
            className="w-full h-10 px-3 rounded-xl border border-slate-300 text-sm"
          />
          <div className="grid grid-cols-2 gap-2.5">
            <input
              type="password"
              value={newAdminPw}
              onChange={(e) => setNewAdminPw(e.target.value)}
              placeholder="New Password"
              className="h-10 px-3 rounded-xl border border-slate-300 text-sm"
            />
            <input
              type="password"
              value={confirmAdminPw}
              onChange={(e) => setConfirmAdminPw(e.target.value)}
              placeholder="Confirm Password"
              className="h-10 px-3 rounded-xl border border-slate-300 text-sm"
            />
          </div>
          <button
            type="submit"
            className="h-10 px-5 rounded-xl bg-[#0B1C33] hover:bg-[#132B4C] text-white text-sm font-semibold"
          >
            Update Admin Password
          </button>
        </form>
      </div>
    </div>
  );
}
