import React, { useState } from 'react';
import { CheckCircle2, X } from 'lucide-react';
import { apiRequest, createIdempotencyKey } from '../lib/api';
import { calculateBetFinancials, formatRupees } from '../lib/exchangeEngine';
import type { BetSide, PublicUserProfile, WalletRecord } from '../shared/types';

export interface BetSlipSelection {
  matchId: string;
  matchName: string;
  marketId: string;
  marketName: string;
  marketKind: 'MATCH_WINNER' | 'TOSS_WINNER' | 'FANCY_FIRST' | 'FANCY_SECOND';
  selectionKey: string;
  selectedLabel: string;
  side: BetSide;
  ratio: number;
  lineValue?: number;
}

interface BetSlipPanelProps {
  selection: BetSlipSelection | null;
  user: PublicUserProfile | null;
  onClose: () => void;
  onRequireLogin: () => void;
  onBetPlaced: (wallet: WalletRecord) => void;
}

const QUICK_STAKES = [100, 500, 1000, 2500, 5000];

export function BetSlipPanel({
  selection,
  user,
  onClose,
  onRequireLogin,
  onBetPlaced,
}: BetSlipPanelProps) {
  const [stakeText, setStakeText] = useState('500');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  if (!selection) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-bold text-[#111827]">Bet Slip</h2>
          <span className="text-xs font-mono font-semibold text-[#0B8A4E]">1 PTS = ₹1</span>
        </div>
        <p className="text-sm text-slate-600 mt-1.5">
          Tap any blue Back / Yes box or pink Lay / No box on a cricket match to prepare a selection.
        </p>
        <div className="mt-4 pt-3 border-t border-slate-100 text-xs text-slate-500">
          Accepted ratios are locked at confirmation and preserved in My Bets even when live ratios change.
        </div>
      </div>
    );
  }

  const stake = Number(stakeText) || 0;
  const financials = calculateBetFinancials(selection.side, stake, selection.ratio);
  const isBackTone = selection.side === 'BACK' || selection.side === 'YES';

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    if (!user) {
      onRequireLogin();
      return;
    }
    if (user.role === 'admin') {
      setError('Admin accounts manage markets and cannot place player bets.');
      return;
    }
    if (stake < 10) {
      setError('Minimum stake is ₹10 (10 PTS).');
      return;
    }
    if (financials.liability > user.wallet.availableBalance) {
      setError('Insufficient wallet balance for this stake/liability.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiRequest<{ wallet: WalletRecord }>('/api/bets', {
        method: 'POST',
        body: {
          matchId: selection.matchId,
          marketId: selection.marketId,
          marketKind: selection.marketKind,
          selectionKey: selection.selectionKey,
          side: selection.side,
          stake,
          idempotencyKey: createIdempotencyKey('bet'),
        },
      });
      onBetPlaced(res.wallet);
      setSuccessMsg(`Accepted ${selection.side} @ ${selection.ratio} for ${formatRupees(stake)}.`);
      setTimeout(() => {
        setSuccessMsg(null);
        onClose();
      }, 1300);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to place bet.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm">
      <div
        className={`px-4 py-3 flex items-center justify-between ${
          isBackTone ? 'bg-[#B8DDFB] text-[#0B1C33]' : 'bg-[#FAA9BA] text-[#3D0C17]'
        }`}
      >
        <div className="min-w-0">
          <div className="text-xs font-semibold opacity-80 truncate">
            {selection.marketName} · {selection.side}
          </div>
          <div className="text-sm font-bold truncate">{selection.selectedLabel}</div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Bet Slip"
          className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg hover:bg-black/10 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <form onSubmit={handleConfirm} className="p-4 space-y-3.5">
        <div className="flex items-center justify-between text-xs text-slate-600">
          <span className="truncate font-medium text-[#111827]">{selection.matchName}</span>
          <span className="font-mono font-bold text-[#0B1C33] tabular-nums shrink-0 ml-2">
            {selection.lineValue !== undefined ? `Line ${selection.lineValue} · ` : ''}
            Ratio {selection.ratio.toFixed(selection.side === 'YES' || selection.side === 'NO' ? 0 : 2)}
          </span>
        </div>

        <div>
          <label htmlFor="betslip-stake" className="block text-xs font-semibold text-slate-700 mb-1">
            Stake (₹ / PTS · 1 PTS = ₹1)
          </label>
          <input
            id="betslip-stake"
            type="number"
            min={10}
            step={10}
            value={stakeText}
            onChange={(e) => setStakeText(e.target.value)}
            className="w-full h-11 px-3.5 rounded-xl border border-slate-300 font-mono font-semibold text-base text-[#111827] tabular-nums focus:outline-none focus:border-[#1B4D89] focus:ring-2 focus:ring-[#1B4D89]/20"
          />
          <div className="grid grid-cols-5 gap-1.5 mt-2">
            {QUICK_STAKES.map((amt) => (
              <button
                key={amt}
                type="button"
                onClick={() => setStakeText(String(amt))}
                className="min-h-[36px] rounded-lg bg-[#F3F5F8] hover:bg-slate-200 text-xs font-mono font-semibold text-[#111827] tabular-nums transition-colors"
              >
                ₹{amt}
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-xl bg-[#F3F5F8] p-3 space-y-1.5 text-xs">
          <div className="flex items-center justify-between">
            <span className="text-slate-600">
              {selection.side === 'LAY' ? 'Required Liability' : 'Stake Deducted'}
            </span>
            <span className="font-mono font-bold text-[#111827] tabular-nums">
              {formatRupees(financials.liability)}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-600">Potential Profit</span>
            <span className="font-mono font-bold text-[#0B8A4E] tabular-nums">
              +{formatRupees(financials.potentialProfit)}
            </span>
          </div>
          <div className="flex items-center justify-between pt-1.5 border-t border-slate-200">
            <span className="font-semibold text-[#111827]">Potential Return</span>
            <span className="font-mono font-bold text-[#0B1C33] tabular-nums">
              {formatRupees(financials.potentialReturn)}
            </span>
          </div>
        </div>

        {error && (
          <div role="alert" className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
            {error}
          </div>
        )}

        {successMsg && (
          <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-800 flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 text-[#0B8A4E] shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="w-full h-11 rounded-xl bg-[#0B8A4E] hover:bg-[#097240] disabled:opacity-60 text-white font-semibold text-sm transition-colors"
        >
          {!user ? 'Login to Place Bet' : submitting ? 'Placing Selection...' : 'Confirm Bet'}
        </button>
      </form>
    </div>
  );
}
