import { useState } from 'react';
import { formatRupees } from '../lib/exchangeEngine';
import type { BetRecord, ResultStatus } from '../shared/types';

interface MyBetsViewProps {
  bets: BetRecord[];
  isLoggedIn: boolean;
  onRequireLogin: () => void;
  onBrowseMatches: () => void;
}

export function MyBetsView({
  bets,
  isLoggedIn,
  onRequireLogin,
  onBrowseMatches,
}: MyBetsViewProps) {
  const [statusFilter, setStatusFilter] = useState<'ALL' | ResultStatus>('ALL');

  if (!isLoggedIn) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center">
        <h2 className="text-lg font-bold text-[#111827]">My Bets</h2>
        <p className="text-sm text-slate-600 mt-1.5">
          Sign in to view your active selections, accepted ratios, and settled results.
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

  const filtered =
    statusFilter === 'ALL' ? bets : bets.filter((b) => b.result === statusFilter);

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-[#111827]">My Bets</h1>
          <p className="text-xs text-slate-600 mt-0.5">
            Accepted ratios remain locked at the exact rate confirmed (1 PTS = ₹1). Only Admin settles final results.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#F3F5F8] rounded-xl">
          {(['ALL', 'PENDING', 'PASS', 'FAIL'] as const).map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => setStatusFilter(status)}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                statusFilter === status
                  ? 'bg-white text-[#0B1C33] shadow-xs'
                  : 'text-slate-600 hover:text-[#111827]'
              }`}
            >
              {status}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center">
          <p className="text-base font-semibold text-[#111827]">No bets found</p>
          <p className="text-sm text-slate-500 mt-1">
            Select a Back, Lay, Yes, or No option on any active cricket match to place your first bet.
          </p>
          <button
            type="button"
            onClick={onBrowseMatches}
            className="mt-4 min-h-[42px] px-5 rounded-xl bg-[#1B4D89] hover:bg-[#143A68] text-white text-sm font-semibold"
          >
            Browse Cricket Markets
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((bet) => {
            const isBackTone = bet.side === 'BACK' || bet.side === 'YES';
            return (
              <article
                key={bet.id}
                className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-slate-500">
                      {bet.marketName} · {bet.id}
                    </div>
                    <h2 className="text-sm sm:text-base font-bold text-[#111827] mt-0.5">
                      {bet.matchName}
                    </h2>
                    <div className="text-sm font-semibold text-[#0B1C33] mt-0.5">
                      {bet.selectedTeam}
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <div
                      className={`text-xs font-bold ${
                        bet.result === 'PASS'
                          ? 'text-[#0B8A4E]'
                          : bet.result === 'FAIL'
                            ? 'text-red-600'
                            : 'text-amber-600'
                      }`}
                    >
                      {bet.result}
                    </div>
                    <div
                      className={`mt-1 inline-block px-2 py-0.5 rounded text-[11px] font-bold ${
                        isBackTone
                          ? 'bg-[#B8DDFB] text-[#0B1C33]'
                          : 'bg-[#FAA9BA] text-[#3D0C17]'
                      }`}
                    >
                      {bet.side}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2 pt-3 border-t border-slate-100 text-xs">
                  <div>
                    <div className="text-slate-500">Accepted Ratio</div>
                    <div className="font-mono font-bold text-sm text-[#111827] tabular-nums mt-0.5">
                      {bet.acceptedRatio.toFixed(bet.side === 'YES' || bet.side === 'NO' ? 0 : 2)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Stake</div>
                    <div className="font-mono font-bold text-sm text-[#111827] tabular-nums mt-0.5">
                      {formatRupees(bet.stake)}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-slate-500">
                      {bet.result === 'PASS' ? 'Settled Return' : 'Potential Return'}
                    </div>
                    <div className="font-mono font-bold text-sm text-[#0B8A4E] tabular-nums mt-0.5">
                      {formatRupees(bet.result === 'PASS' ? bet.settledReturn : bet.potentialReturn)}
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
