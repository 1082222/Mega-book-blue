import { ArrowDownLeft, ArrowUpRight, Wallet } from 'lucide-react';
import { formatPoints, formatRupees, formatTransactionType } from '../lib/exchangeEngine';
import type { WalletRecord, WalletTransaction } from '../shared/types';

interface WalletViewProps {
  wallet: WalletRecord | null;
  transactions: WalletTransaction[];
  isLoggedIn: boolean;
  onRequireLogin: () => void;
  onOpenWithdrawal: () => void;
}

export function WalletView({
  wallet,
  transactions,
  isLoggedIn,
  onRequireLogin,
  onOpenWithdrawal,
}: WalletViewProps) {
  if (!isLoggedIn || !wallet) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center">
        <h2 className="text-lg font-bold text-[#111827]">Wallet</h2>
        <p className="text-sm text-slate-600 mt-1.5">
          Sign in to inspect your wallet balance, credits, withdrawals, and transaction ledger (1 PTS = ₹1).
        </p>
        <button
          type="button"
          onClick={onRequireLogin}
          className="mt-4 min-h-[44px] px-6 rounded-xl bg-[#0B8A4E] hover:bg-[#097240] text-white text-sm font-semibold"
        >
          Login / Sign Up
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Unified Wallet Summary Card */}
      <section className="bg-gradient-to-br from-[#0B1C33] via-[#102848] to-[#16365F] border border-[#1E3A5F] text-white rounded-2xl p-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="text-xs font-medium text-slate-300">
              Available Wallet Balance
            </div>
            <div className="font-mono text-3xl font-bold tabular-nums mt-1">
              {formatRupees(wallet.availableBalance)}
            </div>
            <div className="font-mono text-xs font-semibold text-[#60A5FA] tabular-nums mt-1">
              {formatPoints(wallet.availableBalance)} PTS · 1 PTS = ₹1
            </div>
            <p className="text-xs text-slate-300 mt-1.5">
              Single unified wallet managed securely on the server.
            </p>
          </div>

          <button
            type="button"
            onClick={onOpenWithdrawal}
            className="min-h-[44px] px-5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap shadow-xs"
          >
            <Wallet className="w-4 h-4" />
            Withdraw Funds
          </button>
        </div>

        <div className="grid grid-cols-2 gap-3 mt-5 pt-4 border-t border-white/15">
          <div>
            <div className="text-xs text-slate-300">Total Credits</div>
            <div className="font-mono text-lg font-bold tabular-nums text-emerald-300 mt-0.5">
              {formatRupees(wallet.totalCredits)}
            </div>
            <div className="font-mono text-[11px] text-slate-400 tabular-nums">
              {formatPoints(wallet.totalCredits)} PTS
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-300">Total Withdrawals</div>
            <div className="font-mono text-lg font-bold tabular-nums text-[#93C5FD] mt-0.5">
              {formatRupees(wallet.totalWithdrawals)}
            </div>
            <div className="font-mono text-[11px] text-slate-400 tabular-nums">
              {formatPoints(wallet.totalWithdrawals)} PTS
            </div>
          </div>
        </div>
      </section>

      {/* Transaction History */}
      <section className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="px-4 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-base font-bold text-[#111827]">Transaction History</h2>
          <span className="text-xs text-slate-500 tabular-nums">
            {transactions.length} Records · 1 PTS = ₹1
          </span>
        </div>

        {transactions.length === 0 ? (
          <div className="p-6 text-center text-sm text-slate-500">
            No transactions recorded yet.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {transactions.map((txn) => {
              const isCredit = txn.amount >= 0;
              return (
                <div
                  key={txn.id}
                  className="px-4 py-3.5 flex items-center justify-between gap-3"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                        isCredit
                          ? 'bg-emerald-50 text-[#0B8A4E]'
                          : 'bg-slate-100 text-[#0B1C33]'
                      }`}
                    >
                      {isCredit ? (
                        <ArrowDownLeft className="w-4 h-4" />
                      ) : (
                        <ArrowUpRight className="w-4 h-4" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[#111827] truncate">
                        {formatTransactionType(txn.type)}
                      </div>
                      <div className="text-xs text-slate-600 truncate mt-0.5">
                        {txn.reference}
                      </div>
                      <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                        {txn.transactionId} · {txn.status}
                      </div>
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <div
                      className={`font-mono text-sm font-bold tabular-nums ${
                        isCredit ? 'text-[#0B8A4E]' : 'text-[#111827]'
                      }`}
                    >
                      {isCredit ? '+' : ''}
                      {formatRupees(txn.amount)}
                    </div>
                    <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                      {isCredit ? '+' : ''}
                      {formatPoints(txn.amount)} PTS
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
