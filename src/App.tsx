import React from 'react';
import { errorMessage, get, post, setCsrfToken } from './api';
import type {
AppNotification, Bet, Bootstrap, Market, Match, Selection, Settings,
SlipSelection, Toast, ToastKind, Transaction, User, Withdrawal,
} from './types';
import {
COLORS, ConfirmModal, EmptyState, ErrorState, Field, Icon, LoadingBlock, Logo,
SkeletonCards, Spinner, StatusChip, Toasts, fmtDate, inr, normalizeBet, pts,
type ConfirmState,
} from './ui';
import AdminPanel from './Admin';

export type View = 'cricket' | 'matches' | 'match' | 'search' | 'mybets' | 'wallet' | 'settings' | 'notifications' | 'auth' | 'admin';
type TabMode = 'Fancy' | 'Fixed';

const DEFAULT_SETTINGS: Settings = {
  minWithdrawalPaise: 0, maxWithdrawalPaise: 0, welcomeBalancePaise: 0,
  kycThresholdPaise: 0, announcement: '', minStakePaise: 0, maxStakePaise: 0,
};
const FILTERS = ['All', 'In-Play', 'Today', 'Early', 'Champion', 'Other Competitions'] as const;

function oddsText(v: number): string {
  return v && v > 1 ? v.toFixed(2) : '—';
}

function scoreText(score: Match['scoreA']): string {
  const overs = Number(score?.overs || 0);
  if (!score || (score.runs === 0 && score.wickets === 0 && overs === 0)) return 'Yet to bat';
  return `${score.runs}/${score.wickets} (${score.overs} ov)`;
}

/* ============================ odds / match cards ============================ */
export interface SlipContext {
  slip: SlipSelection | null;
  settings: Settings;
  balancePaise: number;
  onClose: () => void;
  onPlaced: (user?: User) => void;
  toast: (msg: string, kind?: ToastKind) => void;
}

function ordinal(n: number): string {
  if (n === 1) return '1st';
  if (n === 2) return '2nd';
  if (n === 3) return '3rd';
  return `${n}th`;
}

function teamInitials(team: string): string {
  const words = team.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '—';
  if (words.length === 1) return (words[0] || '').slice(0, 3).toUpperCase();
  return words.map((w) => w.charAt(0)).join('').slice(0, 3).toUpperCase();
}

function oversText(score: Match['scoreA']): string {
  const overs = Number(score?.overs || 0);
  return Number.isFinite(overs) ? overs.toFixed(1) : String(score?.overs || '0.0');
}

function marketStatusText(market: Market): string {
  if (market.status === 'active') return 'OPEN';
  if (market.status === 'settled') return 'SETTLED';
  if (market.status === 'locked') return 'LOCKED';
  return 'SUSPENDED';
}

function OddsButton({ label, value, kind, onClick, disabled, selected }: {
  label: string; value: number; kind: 'back' | 'lay'; onClick: () => void;
  disabled?: boolean; selected?: boolean;
}) {
  const valid = !!value && value > 1 && !disabled;
  return (
    <button
      type="button"
      className={`odds ${kind === 'back' ? 'odds-back' : 'odds-lay'}`}
      style={selected ? { boxShadow: `inset 0 0 0 2px ${COLORS.navy}` } : undefined}
      disabled={!valid}
      onClick={onClick}
      aria-label={`${label} at ${oddsText(value)}`}
      aria-pressed={!!selected}
    >
      <span className="odds-value">{oddsText(value)}</span>
      <span className="odds-label">{label}</span>
    </button>
  );
}

function isSlipSelected(ctx: SlipContext, market: Market, selectionKey: string, side: 'BACK' | 'LAY'): boolean {
  return !!ctx.slip && ctx.slip.market.id === market.id
    && ctx.slip.selection.key === selectionKey && ctx.slip.side === side;
}

/* Inline bet slip: expands directly under the tapped market, like the
   reference video — ratio stepper, stake stepper, quick stakes,
   Cancel / Place Bet. The server re-validates ratio + runs line. */
function InlineBetSlip({ slip, settings, balancePaise, onClose, onPlaced, toast, className }: {
  slip: SlipSelection;
  settings: Settings;
  balancePaise: number;
  onClose: () => void;
  onPlaced: (user?: User) => void;
  toast: (msg: string, kind?: ToastKind) => void;
  className?: string;
}) {
  const [ratio, setRatio] = React.useState(slip.ratio);
  const [stake, setStake] = React.useState('');
  const [placing, setPlacing] = React.useState(false);
  const [error, setError] = React.useState('');
  const panelRef = React.useRef<HTMLDivElement>(null);
  const [idempotencyKey] = React.useState(() =>
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `slip-${Date.now()}-${Math.random().toString(36).slice(2)}`,
  );

  React.useEffect(() => {
    panelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, []);

  const isBackSide = slip.side === 'BACK' || slip.side === 'YES';
  const stakeRupees = parseFloat(stake) || 0;
  const stakePaise = Math.round(stakeRupees * 100);
  const liabilityPaise = isBackSide ? stakePaise : Math.round(stakePaise * (ratio - 1));
  const profitPaise = isBackSide ? Math.round(stakePaise * (ratio - 1)) : stakePaise;

  const ratioStep = slip.ratio >= 10 ? 1 : slip.ratio >= 3 ? 0.1 : 0.01;
  const adjustRatio = (dir: 1 | -1) => {
    setError('');
    setRatio((prev) => {
      const next = Math.round((prev + dir * ratioStep) * 100) / 100;
      // BACK can only move down from the market ratio, LAY only up —
      // anything more favourable than the market is not available.
      if (isBackSide) return Math.min(slip.ratio, Math.max(1.01, next));
      return Math.max(slip.ratio, Math.min(999, next));
    });
  };
  const ratioAtMarket = Math.abs(ratio - slip.ratio) < 0.001;
  const minusDisabled = isBackSide ? ratio <= 1.01 : ratioAtMarket;
  const plusDisabled = isBackSide ? ratioAtMarket : ratio >= 999;

  const adjustStake = (delta: number) => {
    setError('');
    setStake((prev) => String(Math.max(0, (parseFloat(prev) || 0) + delta)));
  };
  const addQuickStake = (amt: number) => {
    setError('');
    setStake((prev) => String((parseFloat(prev) || 0) + amt));
  };

  let invalidReason = '';
  if (stakePaise <= 0) invalidReason = 'Enter a stake amount.';
  else if (settings.minStakePaise > 0 && stakePaise < settings.minStakePaise)
    invalidReason = `Minimum stake is ${inr(settings.minStakePaise)}.`;
  else if (settings.maxStakePaise > 0 && stakePaise > settings.maxStakePaise)
    invalidReason = `Maximum stake is ${inr(settings.maxStakePaise)}.`;
  else if (liabilityPaise > balancePaise)
    invalidReason = `Insufficient balance. Liability ${inr(liabilityPaise)} is more than your wallet balance ${inr(balancePaise)}.`;

  const place = async () => {
    if (placing) return;
    if (invalidReason) { setError(invalidReason); return; }
    setPlacing(true);
    setError('');
    try {
      const res = await post<{ bet: Bet; user?: User; duplicate?: boolean }>('/api/bets', {
        marketId: slip.market.id,
        selectionKey: slip.selection.key,
        side: slip.side,
        stakePaise,
        ratio: slip.ratio,
        requestedRatio: ratio,
        runsLine: slip.market.type === 'fancy' ? slip.market.runsLine : undefined,
        idempotencyKey,
      });
      toast(res.duplicate ? 'Bet already placed.' : 'Bet placed successfully.', 'success');
      onPlaced(res.user);
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setPlacing(false);
    }
  };

  const stepperBtn = 'flex w-11 shrink-0 items-center justify-center text-xl font-bold text-slate-700 transition hover:bg-slate-100 disabled:opacity-30 disabled:hover:bg-transparent';

  return (
    <div ref={panelRef} role="region" aria-label={`Bet slip for ${slip.selection.label}`}
      className={`scroll-mb-32 px-3.5 py-3.5 ${className || ''}`}
      style={{ background: isBackSide ? '#EFF6FE' : '#FEF1F4' }}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-black" style={{ color: COLORS.navy }}>
            <span className="mr-1.5 rounded px-1.5 py-0.5 text-[11px] font-black"
              style={{ background: isBackSide ? COLORS.back : COLORS.lay, color: COLORS.navy }}>
              {slip.side}
            </span>
            {slip.selection.label}
          </p>
          <p className="mt-0.5 truncate text-xs font-medium text-slate-500">
            {slip.market.name}
            {slip.market.type === 'fancy' && slip.market.runsLine > 0
              ? ` · ${slip.market.runsLine} Runs — BACK reaches ${slip.market.runsLine}+, LAY below ${slip.market.runsLine}`
              : ` · ${slip.match.teamA} vs ${slip.match.teamB}`}
          </p>
        </div>
        <div className="shrink-0 text-right text-xs font-bold leading-tight">
          <p style={{ color: COLORS.emerald }}>Profit {stakePaise > 0 ? `+${inr(profitPaise)}` : '—'}</p>
          <p className="mt-0.5 text-red-600">Liability {stakePaise > 0 ? `-${inr(liabilityPaise)}` : '—'}</p>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2.5">
        <div>
          <span className="label">Ratio</span>
          <div className="flex overflow-hidden rounded-lg border border-slate-300 bg-white">
            <button type="button" aria-label="Decrease ratio" className={stepperBtn}
              disabled={minusDisabled} onClick={() => adjustRatio(-1)}>−</button>
            <div aria-label={`Ratio ${ratio.toFixed(2)}`}
              className="flex min-w-0 flex-1 items-center justify-center border-x border-slate-200 py-2 text-base font-black"
              style={{ color: COLORS.navy }}>
              {ratio.toFixed(2)}
            </div>
            <button type="button" aria-label="Increase ratio" className={stepperBtn}
              disabled={plusDisabled} onClick={() => adjustRatio(1)}>+</button>
          </div>
        </div>
        <div>
          <label className="label" htmlFor={`stake-${slip.market.id}`}>Stake (₹)</label>
          <div className="flex overflow-hidden rounded-lg border border-slate-300 bg-white">
            <button type="button" aria-label="Decrease stake" className={stepperBtn}
              onClick={() => adjustStake(-100)}>−</button>
            <input
              id={`stake-${slip.market.id}`}
              aria-label="Stake amount"
              className="min-w-0 flex-1 border-x border-slate-200 py-2 text-center text-base font-black outline-none"
              style={{ color: COLORS.navy }}
              inputMode="numeric"
              pattern="[0-9]*"
              type="number"
              min="0"
              placeholder="0"
              value={stake}
              onChange={(e) => { setStake(e.target.value); setError(''); }}
            />
            <button type="button" aria-label="Increase stake" className={stepperBtn}
              onClick={() => adjustStake(100)}>+</button>
          </div>
        </div>
      </div>

      <div className="mt-2.5 space-y-1.5">
        {[[100, 300, 500, 1000], [20000, 25000, 50000, 100000]].map((row) => (
          <div key={row.join('-')} className="grid grid-cols-4 gap-1.5">
            {row.map((amt) => (
              <button key={amt} type="button" aria-label={`Add ₹${amt} to stake`}
                className="rounded-lg border border-slate-300 bg-white py-2 text-sm font-bold text-slate-800 transition hover:bg-slate-50 active:bg-slate-100"
                onClick={() => addQuickStake(amt)}>
                {amt}
              </button>
            ))}
          </div>
        ))}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-semibold text-slate-600">
        <span>Wallet Balance <strong style={{ color: COLORS.navy }}>{inr(balancePaise)}</strong></span>
        {stakePaise > 0 && (
          <>
            <span style={{ color: COLORS.emerald }}>Potential Profit +{inr(profitPaise)}</span>
            <span className="text-red-600">Liability -{inr(liabilityPaise)}</span>
          </>
        )}
        {settings.minStakePaise > 0 && <span>Min {inr(settings.minStakePaise)}</span>}
        {settings.maxStakePaise > 0 && <span>Max {inr(settings.maxStakePaise)}</span>}
      </div>

      {error && (
        <p role="alert" className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-sm font-semibold text-red-700">{error}</p>
      )}

      <div className="mt-3 flex gap-2.5">
        <button type="button" onClick={onClose} disabled={placing}
          className="flex-1 rounded-lg border border-slate-300 bg-white py-3 text-sm font-bold text-slate-800 transition hover:bg-slate-50 disabled:opacity-50">
          Cancel
        </button>
        <button type="button" onClick={place} disabled={placing}
          className="flex-[1.4] rounded-lg py-3 text-sm font-black text-white transition disabled:opacity-60"
          style={{ background: COLORS.primary }}>
          {placing ? 'Placing bet…' : 'Place Bet'}
        </button>
      </div>
    </div>
  );
}

function MaybeSlip({ market, ctx, className }: { market: Market; ctx: SlipContext; className?: string }) {
  if (!ctx.slip || ctx.slip.market.id !== market.id) return null;
  const slip = ctx.slip;
  return (
    <InlineBetSlip
      key={`${slip.market.id}-${slip.selection.key}-${slip.side}`}
      slip={slip}
      settings={ctx.settings}
      balancePaise={ctx.balancePaise}
      onClose={ctx.onClose}
      onPlaced={ctx.onPlaced}
      toast={ctx.toast}
      className={className}
    />
  );
}

/* Match Winner / Toss Winner section. Detail variant gets the dark navy
   header bar with BACK / LAY column labels from the reference picture. */
function MarketSection({ match, market, onOdds, slipCtx, variant }: {
  match: Match; market: Market; onOdds: (s: SlipSelection) => void;
  slipCtx: SlipContext; variant: 'detail' | 'card';
}) {
  const detail = variant === 'detail';
  const oddsWidth = detail ? 'w-[9.75rem] sm:w-44' : 'w-40 sm:w-48';
  const title = market.name || (market.type === 'match_winner' ? 'Match Winner' : 'Toss Winner');
  const rows = (
    <div className={detail ? 'divide-y divide-slate-100' : 'space-y-2'}>
      {market.selections.map((sel) => (
        <div key={sel.key} className={`flex items-center gap-2 ${detail ? 'px-4 py-3' : ''}`}>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[15px] font-semibold text-slate-900">{sel.label}</span>
            <span className="block text-xs font-medium text-slate-400">
              {market.status === 'active' ? 'Open' : marketStatusText(market)}
            </span>
          </span>
          <div className={`flex ${oddsWidth} shrink-0 gap-1.5`}>
            <OddsButton label="BACK" value={sel.back} kind="back" disabled={market.status !== 'active'}
              selected={isSlipSelected(slipCtx, market, sel.key, 'BACK')}
              onClick={() => onOdds({ match, market, selection: sel, side: 'BACK', ratio: sel.back })} />
            <OddsButton label="LAY" value={sel.lay} kind="lay" disabled={market.status !== 'active'}
              selected={isSlipSelected(slipCtx, market, sel.key, 'LAY')}
              onClick={() => onOdds({ match, market, selection: sel, side: 'LAY', ratio: sel.lay })} />
          </div>
        </div>
      ))}
    </div>
  );
  if (!detail) {
    return (
      <div className="border-t border-slate-100 px-4 py-3">
        <div className="mb-2 flex items-center gap-2">
          <h4 className="min-w-0 flex-1 truncate text-xs font-bold uppercase tracking-wider" style={{ color: COLORS.darkBlue }}>
            {title}
          </h4>
          <span className={`grid ${oddsWidth} shrink-0 grid-cols-2 text-center text-[11px] font-black`}>
            <span style={{ color: COLORS.royal }}>BACK</span>
            <span className="text-rose-500">LAY</span>
          </span>
        </div>
        {rows}
        <MaybeSlip market={market} ctx={slipCtx} className="mt-3 rounded-xl border border-slate-200" />
      </div>
    );
  }
  return (
    <section className="card overflow-hidden" aria-label={title}>
      <div className="flex items-center gap-2 px-4 py-3" style={{ background: COLORS.navy }}>
        <h3 className="min-w-0 flex-1 text-[15px] font-bold leading-tight text-white">
          {title} <span className="ml-1 whitespace-nowrap text-[11px] font-semibold text-sky-300">· {marketStatusText(market)}</span>
        </h3>
        <span className={`grid ${oddsWidth} shrink-0 grid-cols-2 text-center text-xs font-black tracking-wider`}>
          <span className="text-sky-200">BACK</span>
          <span className="text-rose-200">LAY</span>
        </span>
      </div>
      {rows}
      <MaybeSlip market={market} ctx={slipCtx} className="border-t border-slate-200" />
    </section>
  );
}

/* One innings of Fancy Sessions. Detail variant gets the green header bar. */
function SessionSection({ match, innings, markets, onOdds, slipCtx, variant }: {
  match: Match; innings: 1 | 2; markets: Market[];
  onOdds: (s: SlipSelection) => void; slipCtx: SlipContext; variant: 'detail' | 'card';
}) {
  const detail = variant === 'detail';
  const oddsWidth = detail ? 'w-[9.75rem] sm:w-44' : 'w-40 sm:w-48';
  const rows = markets
    .filter((m) => m.innings === innings)
    .sort((a, b) => (a.milestone || 0) - (b.milestone || 0));
  if (rows.length === 0) return null;
  const score = innings === 1 ? match.scoreA : match.scoreB;
  const title = innings === 1 ? 'First Innings Fancy Sessions' : 'Second Innings Fancy Sessions';
  const body = (
    <div className={detail ? 'divide-y divide-slate-100' : 'space-y-2'}>
      {rows.map((market) => {
        const base: Selection = market.selections[0] || {
          key: 'session', label: 'Session', back: 0, lay: 0, yes: 0, no: 0,
        };
        const backRatio = base.back || base.yes;
        const layRatio = base.lay || base.no;
        const sel: Selection = {
          ...base,
          label: market.runsLine > 0 ? `${market.runsLine} Runs` : market.name,
        };
        const open = market.status === 'active' && market.runsLine > 0;
        return (
          <React.Fragment key={market.id}>
            <div className={`flex items-center gap-2 ${detail ? 'px-4 py-3' : ''}`}>
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-semibold leading-snug text-slate-900">
                  {market.milestone ? `${ordinal(market.milestone)} Over` : market.name}
                  {market.runsLine > 0 ? ` · ${market.runsLine} Runs` : ' · Runs not set'}
                </span>
                <span className="block text-xs font-medium leading-snug text-slate-400">
                  Score: {score.runs}/{score.wickets} · Over: {oversText(score)} · Line: {market.runsLine} Runs · {marketStatusText(market)}
                </span>
              </span>
              <div className={`flex ${oddsWidth} shrink-0 gap-1.5`}>
                <OddsButton label="BACK" value={backRatio} kind="back" disabled={!open}
                  selected={isSlipSelected(slipCtx, market, sel.key, 'BACK')}
                  onClick={() => onOdds({ match, market, selection: sel, side: 'BACK', ratio: backRatio })} />
                <OddsButton label="LAY" value={layRatio} kind="lay" disabled={!open}
                  selected={isSlipSelected(slipCtx, market, sel.key, 'LAY')}
                  onClick={() => onOdds({ match, market, selection: sel, side: 'LAY', ratio: layRatio })} />
              </div>
            </div>
            <MaybeSlip market={market} ctx={slipCtx}
              className={detail ? 'border-t border-slate-200' : 'mt-2 rounded-xl border border-slate-200'} />
          </React.Fragment>
        );
      })}
    </div>
  );
  if (!detail) {
    return (
      <div className="border-t border-slate-100 px-4 py-3">
        <div className="mb-2 flex items-center gap-2">
          <h4 className="min-w-0 flex-1 truncate text-xs font-bold uppercase tracking-wider" style={{ color: COLORS.darkBlue }}>
            {innings === 1 ? 'First Innings' : 'Second Innings'} Sessions
          </h4>
          <span className={`grid ${oddsWidth} shrink-0 grid-cols-2 text-center text-[11px] font-black`}>
            <span style={{ color: COLORS.royal }}>BACK</span>
            <span className="text-rose-500">LAY</span>
          </span>
        </div>
        {body}
      </div>
    );
  }
  return (
    <section className="card overflow-hidden" aria-label={title}>
      <div className="px-4 py-3"
        style={{ background: `linear-gradient(90deg, #097A44, ${COLORS.emerald})` }}>
        <h3 className="text-[15px] font-bold leading-tight text-white">{title}</h3>
        <span className="mt-0.5 block text-xs font-medium leading-snug text-emerald-100">
          Session runs — BACK reaches the line, LAY stays below it
        </span>
        <span className={`ml-auto mt-1.5 grid ${oddsWidth} grid-cols-2 text-center text-xs font-black tracking-wider`}>
          <span className="text-sky-100">BACK</span>
          <span className="text-rose-100">LAY</span>
        </span>
      </div>
      {body}
    </section>
  );
}

function FancyMarkets({ match, markets, onOdds, slipCtx }: {
  match: Match; markets: Market[]; onOdds: (s: SlipSelection) => void; slipCtx: SlipContext;
}) {
  if (markets.length === 0) {
    return (
      <div className="border-t border-slate-100 px-4 py-3">
        <p className="rounded-lg bg-slate-50 px-3 py-2.5 text-center text-sm font-medium text-slate-500">
          No fancy sessions open right now.
        </p>
      </div>
    );
  }
  return (
    <>
      <SessionSection match={match} innings={1} markets={markets} onOdds={onOdds} slipCtx={slipCtx} variant="card" />
      <SessionSection match={match} innings={2} markets={markets} onOdds={onOdds} slipCtx={slipCtx} variant="card" />
    </>
  );
}

export function MatchCard({ match, mode, onOdds, onOpen, slipCtx }: {
  match: Match; mode: TabMode; onOdds: (s: SlipSelection) => void;
  onOpen: (match: Match) => void; slipCtx: SlipContext;
}) {
  const mw = match.markets.find((m) => m.type === 'match_winner');
  const toss = match.markets.find((m) => m.type === 'toss_winner');
  const fancy = match.markets.filter((m) => m.type === 'fancy');
  return (
    <article className="card fade-up overflow-hidden">
      <div className="px-4 pt-3.5 pb-3">
        <div className="flex items-center justify-between gap-2">
          <p className="truncate text-xs font-bold uppercase tracking-wider" style={{ color: COLORS.royal }}>
            {match.league}
          </p>
          <StatusChip status={match.status} />
        </div>
        <button type="button" onClick={() => onOpen(match)}
          aria-label={`Open ${match.teamA} vs ${match.teamB} match page`}
          className="mt-2.5 block w-full space-y-1.5 text-left">
          {[
            { team: match.teamA, score: match.scoreA },
            { team: match.teamB, score: match.scoreB },
          ].map((row) => (
            <span key={row.team} className="flex items-baseline justify-between gap-3">
              <span className="truncate text-[15px] font-bold text-slate-900">{row.team}</span>
              <span className="shrink-0 text-sm font-semibold text-slate-600">{scoreText(row.score)}</span>
            </span>
          ))}
        </button>
        {match.tags.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {match.tags.map((t) => (
              <span key={t} className="chip" style={{ background: '#EAF2FB', color: COLORS.darkBlue }}>{t}</span>
            ))}
          </div>
        )}
      </div>
      {mode === 'Fixed' ? (
        mw
          ? <MarketSection match={match} market={mw} onOdds={onOdds} slipCtx={slipCtx} variant="card" />
          : (
            <div className="border-t border-slate-100 px-4 py-3">
              <p className="rounded-lg bg-slate-50 px-3 py-2.5 text-center text-sm font-medium text-slate-500">
                No markets open right now.
              </p>
            </div>
          )
      ) : (
        <FancyMarkets match={match} markets={fancy} onOdds={onOdds} slipCtx={slipCtx} />
      )}
      <button type="button" onClick={() => onOpen(match)}
        aria-label={`View all markets for ${match.teamA} vs ${match.teamB}: Match, Toss and Session`}
        className="flex w-full items-center justify-between border-t border-slate-100 px-4 py-3 text-sm font-bold transition hover:bg-slate-50"
        style={{ color: COLORS.royal }}>
        <span>
          Match · Toss · Session
          {toss && toss.selections[0]
            ? <span className="ml-2 text-xs font-semibold text-slate-400">Toss {oddsText(toss.selections[0].back)} / {oddsText(toss.selections[0].lay)}</span>
            : null}
        </span>
        <span>All Markets ›</span>
      </button>
    </article>
  );
}

/* Match page: score header, then Match Winner, Toss Winner and both
   innings' Sessions in one line/order on a single scrolling page. */
function MatchDetail({ match, onBack, onOdds, slipCtx }: {
  match: Match; onBack: () => void; onOdds: (s: SlipSelection) => void; slipCtx: SlipContext;
}) {
  const mw = match.markets.find((m) => m.type === 'match_winner');
  const toss = match.markets.find((m) => m.type === 'toss_winner');
  const fancy = match.markets.filter((m) => m.type === 'fancy');
  const currentScore = match.innings === 2 ? match.scoreB : match.scoreA;
  const statusText = match.status === 'In-Play' ? 'ACTIVE'
    : match.status === 'Completed' ? 'COMPLETED' : 'UPCOMING';
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <button type="button" onClick={onBack}
          className="flex items-center gap-1.5 text-[15px] font-bold" style={{ color: COLORS.royal }}>
          ← All Cricket Matches
        </button>
        <p className="truncate text-xs font-semibold text-slate-400">
          {match.league}{match.tags.length > 0 ? ` · ${match.tags.join(' · ')}` : ''}
        </p>
      </div>

      <section className="card p-3" aria-label={`${match.teamA} vs ${match.teamB} score`}>
        <div className="rounded-xl px-4 py-4" style={{ background: `linear-gradient(135deg, ${COLORS.navy}, ${COLORS.darkBlue})` }}>
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm font-medium text-blue-100">
              Innings {match.innings} · Over {oversText(currentScore)}
            </p>
            <p className="flex items-center gap-1.5 text-xs font-black tracking-wider text-sky-300">
              {match.status === 'In-Play' && <span className="live-dot inline-block h-2 w-2 rounded-full bg-emerald-400" />}
              {statusText}
            </p>
          </div>
          <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
            {[
              { team: match.teamA, score: match.scoreA },
              { team: match.teamB, score: match.scoreB },
            ].map((row) => (
              <div key={row.team} className="flex items-center justify-between gap-3 rounded-xl bg-white/10 px-4 py-3 ring-1 ring-white/10">
                <span className="min-w-0">
                  <span className="block text-[11px] font-bold tracking-wider text-blue-200">{teamInitials(row.team)}</span>
                  <span className="block truncate text-[15px] font-bold text-white">{row.team}</span>
                </span>
                <span className="shrink-0 text-right">
                  <span className="block text-2xl font-black leading-none text-white">
                    {row.score.runs}/{row.score.wickets}
                  </span>
                  <span className="mt-1 block text-[11px] font-semibold text-blue-200">
                    {Number(row.score.overs) > 0 ? `${oversText(row.score)} ov` : 'Yet to bat'}
                  </span>
                </span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {mw && <MarketSection match={match} market={mw} onOdds={onOdds} slipCtx={slipCtx} variant="detail" />}
      {toss && <MarketSection match={match} market={toss} onOdds={onOdds} slipCtx={slipCtx} variant="detail" />}
      <SessionSection match={match} innings={1} markets={fancy} onOdds={onOdds} slipCtx={slipCtx} variant="detail" />
      <SessionSection match={match} innings={2} markets={fancy} onOdds={onOdds} slipCtx={slipCtx} variant="detail" />
      {!mw && !toss && fancy.length === 0 && (
        <EmptyState icon="cricket" title="No markets available"
          body="Markets for this match are not open right now." />
      )}
    </div>
  );
}

/* ============================ auth ============================ */
function AuthView({ onAuthed, toast }: {
  onAuthed: (user: User) => void;
  toast: (msg: string, kind?: ToastKind) => void;
}) {
  const [mode, setMode] = React.useState<'login' | 'signup' | 'forgot'>('login');
  const [busy, setBusy] = React.useState(false);
  const [showPw, setShowPw] = React.useState(false);
  const [forgotDone, setForgotDone] = React.useState(false);
  const [loginId, setLoginId] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [fullName, setFullName] = React.useState('');
  const [countryCode, setCountryCode] = React.useState('+91');
  const [mobile, setMobile] = React.useState('');
  const [confirmPassword, setConfirmPassword] = React.useState('');
  const [ageConfirmed, setAgeConfirmed] = React.useState(false);

  const pwField = (value: string, set: (v: string) => void, placeholder: string) => (
    <div className="relative">
      <input
        className="input pr-11" type={showPw ? 'text' : 'password'} placeholder={placeholder}
        value={value} onChange={(e) => set(e.target.value)} autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
      />
      <button type="button" aria-label={showPw ? 'Hide password' : 'Show password'}
        className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1.5 text-slate-400 hover:text-slate-600"
        onClick={() => setShowPw((s) => !s)}>
        <Icon name="eye" size={18} />
      </button>
    </div>
  );

  const submitLogin = async () => {
    if (!loginId.trim() || !password) { toast('Enter your login ID and password.', 'error'); return; }
    setBusy(true);
    try {
      const res = await post<{ user: User }>('/api/auth/login', { loginId: loginId.trim(), password });
      toast(`Welcome back, ${res.user.fullName.split(' ')[0]}.`, 'success');
      onAuthed(res.user);
    } catch (err) { toast(errorMessage(err), 'error'); } finally { setBusy(false); }
  };

  const submitSignup = async () => {
    if (!fullName.trim()) { toast('Enter your full name.', 'error'); return; }
    if (!/^\d{10}$/.test(mobile.trim())) { toast('Enter a valid 10-digit mobile number.', 'error'); return; }
    if (password.length < 6) { toast('Password must be at least 6 characters.', 'error'); return; }
    if (password !== confirmPassword) { toast('Passwords do not match.', 'error'); return; }
    if (!ageConfirmed) { toast('Please confirm you are 18 or older.', 'error'); return; }
    setBusy(true);
    try {
      const res = await post<{ user: User }>('/api/auth/signup', {
        fullName: fullName.trim(), countryCode, mobile: mobile.trim(),
        password, confirmPassword, ageConfirmed,
      });
      toast('Account created. Welcome to MEGA BOOK.', 'success');
      onAuthed(res.user);
    } catch (err) { toast(errorMessage(err), 'error'); } finally { setBusy(false); }
  };

  const submitForgot = async () => {
    if (!/^\d{10}$/.test(mobile.trim())) { toast('Enter your registered 10-digit mobile number.', 'error'); return; }
    setBusy(true);
    try {
      await post('/api/auth/forgot', { mobile: mobile.trim() });
      setForgotDone(true);
    } catch (err) { toast(errorMessage(err), 'error'); } finally { setBusy(false); }
  };

  const onEnter = (fn: () => void) => (e: React.KeyboardEvent) => { if (e.key === 'Enter') fn(); };

  return (
    <div className="mx-auto w-full max-w-md fade-up">
      <div className="card overflow-hidden">
        <div className="flex flex-col items-center px-6 pb-2 pt-7" style={{ background: `linear-gradient(135deg, ${COLORS.navy}, ${COLORS.royal})` }}>
          <Logo light size={52} />
          <p className="mb-5 mt-3 text-center text-sm text-blue-100">
            {mode === 'login' ? 'Log in to continue to your account.'
              : mode === 'signup' ? 'Create your account in a minute.'
              : 'Request help recovering your account.'}
          </p>
        </div>
        <div className="px-6 py-5">
          {mode !== 'forgot' && (
            <div className="mb-5 grid grid-cols-2 rounded-xl bg-slate-100 p-1">
              {(['login', 'signup'] as const).map((m) => (
                <button key={m} type="button" onClick={() => setMode(m)}
                  className="rounded-lg py-2 text-sm font-bold transition"
                  style={mode === m ? { background: COLORS.royal, color: '#fff' } : { color: '#475569' }}>
                  {m === 'login' ? 'Login' : 'Sign Up'}
                </button>
              ))}
            </div>
          )}

          {mode === 'login' && (
            <div className="space-y-4" onKeyDown={onEnter(submitLogin)}>
              <Field label="Login ID / Mobile">
                <input className="input" placeholder="Enter login ID or mobile" value={loginId}
                  onChange={(e) => setLoginId(e.target.value)} autoComplete="username" />
              </Field>
              <Field label="Password">{pwField(password, setPassword, 'Enter password')}</Field>
              <button type="button" className="btn btn-primary w-full py-3" disabled={busy} onClick={submitLogin}>
                {busy ? <Spinner size={18} color="#fff" /> : <Icon name="login" size={18} />} Login
              </button>
              <div className="flex items-center justify-between text-sm">
                <button type="button" className="font-semibold" style={{ color: COLORS.royal }}
                  onClick={() => { setMode('forgot'); setForgotDone(false); }}>Forgot password?</button>
                <button type="button" className="font-semibold" style={{ color: COLORS.royal }}
                  onClick={() => setMode('signup')}>Create account</button>
              </div>
            </div>
          )}

          {mode === 'signup' && (
            <div className="space-y-4" onKeyDown={onEnter(submitSignup)}>
              <Field label="Full Name">
                <input className="input" placeholder="Your full name" value={fullName}
                  onChange={(e) => setFullName(e.target.value)} autoComplete="name" />
              </Field>
              <div className="flex gap-2">
                <div className="w-28 shrink-0">
                  <Field label="Code">
                    <select className="input" value={countryCode} onChange={(e) => setCountryCode(e.target.value)}>
                      {['+91', '+92', '+880', '+977', '+94', '+971', '+44', '+1'].map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                  </Field>
                </div>
                <div className="flex-1">
                  <Field label="Mobile Number">
                    <input className="input" inputMode="numeric" maxLength={10} placeholder="10-digit mobile"
                      value={mobile} onChange={(e) => setMobile(e.target.value.replace(/\D/g, ''))} autoComplete="tel" />
                  </Field>
                </div>
              </div>
              <Field label="Password">{pwField(password, setPassword, 'Create password')}</Field>
              <Field label="Confirm Password">{pwField(confirmPassword, setConfirmPassword, 'Repeat password')}</Field>
              <label className="flex cursor-pointer items-start gap-2.5 text-sm text-slate-600">
                <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[#1B4D89]"
                  checked={ageConfirmed} onChange={(e) => setAgeConfirmed(e.target.checked)} />
                I confirm that I am 18 years or older and accept the terms of use.
              </label>
              <button type="button" className="btn btn-emerald w-full py-3" disabled={busy} onClick={submitSignup}>
                {busy ? <Spinner size={18} color="#fff" /> : <Icon name="check" size={18} />} Create Account
              </button>
              <p className="text-center text-sm text-slate-500">
                Already have an account?{' '}
                <button type="button" className="font-semibold" style={{ color: COLORS.royal }} onClick={() => setMode('login')}>Login</button>
              </p>
            </div>
          )}

          {mode === 'forgot' && (
            <div className="space-y-4" onKeyDown={onEnter(submitForgot)}>
              <h3 className="font-bold" style={{ color: COLORS.navy }}>Forgot Password</h3>
              {forgotDone ? (
                <div className="rounded-xl px-4 py-3 text-sm font-medium" style={{ background: '#EAF2FB', color: COLORS.darkBlue }}>
                  If an account exists for this mobile number, a recovery request has been recorded.
                  Our support team will help you reset your password.
                </div>
              ) : (
                <>
                  <Field label="Registered Mobile Number">
                    <input className="input" inputMode="numeric" maxLength={10} placeholder="10-digit mobile"
                      value={mobile} onChange={(e) => setMobile(e.target.value.replace(/\D/g, ''))} />
                  </Field>
                  <button type="button" className="btn btn-royal w-full py-3" disabled={busy} onClick={submitForgot}>
                    {busy ? <Spinner size={18} color="#fff" /> : <Icon name="shield" size={18} />} Request Recovery
                  </button>
                </>
              )}
              <button type="button" className="btn btn-ghost w-full" onClick={() => setMode('login')}>
                Back to Login
              </button>
            </div>
          )}
        </div>
      </div>
      <p className="mt-4 text-center text-xs text-slate-400">Play responsibly. 18+ only.</p>
    </div>
  );
}

/* ============================ my bets ============================ */
function MyBetsView({ bets, loading, error, onRetry, goCricket }: {
  bets: Bet[]; loading: boolean; error: string; onRetry: () => void; goCricket: () => void;
}) {
  if (loading) return <SkeletonCards count={3} />;
  if (error) return <ErrorState message={error} onRetry={onRetry} />;
  if (bets.length === 0) {
    return (
      <EmptyState icon="list" title="No bets yet"
        body="Your placed bets will appear here with their status and returns."
        action={<button type="button" className="btn btn-royal" onClick={goCricket}>Browse Matches</button>} />
    );
  }
  return (
    <div className="card overflow-hidden fade-up">
      <div className="table-wrap">
        <table className="tbl min-w-[820px]">
          <thead>
            <tr>
              <th>Match</th><th>Market</th><th>Selection</th><th>Side</th><th>Ratio</th>
              <th>Stake</th><th>Liability</th><th>Potential Return</th><th>Status</th><th>Placed</th>
            </tr>
          </thead>
          <tbody>
            {bets.map((b) => (
              <tr key={b.id}>
                <td className="font-semibold text-slate-800">{b.matchLabel}</td>
                <td>{b.marketName}</td>
                <td>{b.selectionLabel}</td>
                <td>
                  <span className="chip" style={{
                    background: b.side === 'BACK' || b.side === 'YES' ? COLORS.back : COLORS.lay,
                    color: COLORS.navy,
                  }}>{b.side}</span>
                </td>
                <td className="font-semibold">{Number(b.ratio).toFixed(2)}</td>
                <td>{inr(b.stakePaise)}</td>
                <td className="text-red-600">{inr(b.liabilityPaise)}</td>
                <td style={{ color: COLORS.emerald }} className="font-semibold">
                  {inr(b.liabilityPaise + b.potentialProfitPaise)}
                </td>
                <td><StatusChip status={b.status} /></td>
                <td className="whitespace-nowrap text-slate-500">{fmtDate(b.createdAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ============================ wallet ============================ */
const WITHDRAWAL_STATUS_TEXT: Record<string, string> = {
  PENDING: 'Processing',
  APPROVED: 'Approved — payout pending provider',
  REJECTED: 'Rejected — refunded',
};

function WalletView({ user, settings, toast, refreshUser, refreshTick }: {
  user: User; settings: Settings;
  toast: (msg: string, kind?: ToastKind) => void;
  refreshUser: () => Promise<void>;
  refreshTick: number;
}) {
  const [transactions, setTransactions] = React.useState<Transaction[]>([]);
  const [withdrawals, setWithdrawals] = React.useState<Withdrawal[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState('');
  const [method, setMethod] = React.useState<'UPI' | 'BANK'>('UPI');
  const [amount, setAmount] = React.useState('');
  const [upiId, setUpiId] = React.useState('');
  const [holder, setHolder] = React.useState('');
  const [bank, setBank] = React.useState('');
  const [accountNumber, setAccountNumber] = React.useState('');
  const [ifsc, setIfsc] = React.useState('');
  const [processing, setProcessing] = React.useState(false);

  const load = React.useCallback(async () => {
    try {
      const [w, wd] = await Promise.all([
        get<{ user: User; transactions: Transaction[] }>('/api/wallet'),
        get<{ withdrawals: Withdrawal[] }>('/api/withdrawals/mine'),
      ]);
      setTransactions(w.transactions || []);
      setWithdrawals(wd.withdrawals || []);
      setError('');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => { load(); }, [load, refreshTick]);

  const amountPaise = Math.round((parseFloat(amount) || 0) * 100);

  const validate = (): string => {
    if (amountPaise <= 0) return 'Enter a withdrawal amount.';
    if (settings.minWithdrawalPaise > 0 && amountPaise < settings.minWithdrawalPaise)
      return `Minimum withdrawal is ${inr(settings.minWithdrawalPaise)}.`;
    if (settings.maxWithdrawalPaise > 0 && amountPaise > settings.maxWithdrawalPaise)
      return `Maximum withdrawal is ${inr(settings.maxWithdrawalPaise)}.`;
    if (amountPaise > user.balancePaise) return 'Amount exceeds your available balance.';
    if (method === 'UPI') {
      const v = upiId.trim();
      if (!v.includes('@') && !/^\d{10}$/.test(v)) return 'Enter a valid UPI ID or 10-digit mobile number.';
    } else {
      if (!holder.trim()) return 'Enter the account holder name.';
      if (!bank.trim()) return 'Enter the bank name.';
      if (!/^\d{9,18}$/.test(accountNumber.trim())) return 'Account number must be 9–18 digits.';
      if (!/^[A-Za-z]{4}0[A-Za-z0-9]{6}$/.test(ifsc.trim())) return 'Enter a valid 11-character IFSC code.';
    }
    return '';
  };

  const submit = async () => {
    const problem = validate();
    if (problem) { toast(problem, 'error'); return; }
    setProcessing(true);
    const body = method === 'UPI'
      ? { amountPaise, method, upiId: upiId.trim() }
      : {
          amountPaise, method, holder: holder.trim(), bank: bank.trim(),
          accountNumber: accountNumber.trim(), ifsc: ifsc.trim().toUpperCase(),
        };
    // Show the processing animation for at least 3 seconds; only report the
    // result once the server has actually confirmed it.
    const request = post('/api/withdrawals', body)
      .then(() => ({ ok: true as const, message: '' }))
      .catch((err: unknown) => ({ ok: false as const, message: errorMessage(err) }));
    const [result] = await Promise.all([
      request,
      new Promise((resolve) => setTimeout(resolve, 3000)),
    ]);
    setProcessing(false);
    if (result.ok) {
      toast('Withdrawal request submitted. It is now processing.', 'success');
      setAmount(''); setUpiId(''); setAccountNumber('');
      await Promise.all([load(), refreshUser()]);
    } else {
      toast(result.message, 'error');
    }
  };

  return (
    <div className="space-y-4 fade-up">
      {/* balance dashboard card */}
      <section className="overflow-hidden rounded-2xl text-white shadow-md"
        style={{ background: `linear-gradient(135deg, ${COLORS.navy} 0%, ${COLORS.royal} 60%, ${COLORS.primary} 130%)` }}>
        <div className="flex items-start justify-between px-5 pt-5">
          <div>
            <p className="text-xs font-bold uppercase tracking-widest text-blue-200">Wallet Balance</p>
            <p className="mt-1 text-3xl font-black">{inr(user.balancePaise)}</p>
            <p className="mt-0.5 text-sm font-semibold text-blue-100">{pts(user.balancePaise)}</p>
          </div>
          <LogoMarkBadge />
        </div>
        <div className="mt-5 grid grid-cols-2 divide-x divide-white/15 border-t border-white/15 bg-white/5">
          <div className="px-5 py-3.5">
            <p className="text-[11px] font-bold uppercase tracking-wider text-blue-200">Total Credits</p>
            <p className="mt-0.5 font-bold">{inr(user.totalCreditsPaise)}</p>
          </div>
          <div className="px-5 py-3.5">
            <p className="text-[11px] font-bold uppercase tracking-wider text-blue-200">Total Withdrawals</p>
            <p className="mt-0.5 font-bold">{inr(user.totalWithdrawalsPaise)}</p>
          </div>
        </div>
      </section>

      {/* withdrawal form */}
      <section className="card relative overflow-hidden p-5">
        <h3 className="flex items-center gap-2 font-bold" style={{ color: COLORS.navy }}>
          <Icon name="wallet" size={19} /> Withdraw Funds
        </h3>
        <p className="mt-1 text-sm text-slate-500">
          {settings.minWithdrawalPaise > 0 && <>Minimum {inr(settings.minWithdrawalPaise)}</>}
          {settings.maxWithdrawalPaise > 0 && <> · Maximum {inr(settings.maxWithdrawalPaise)}</>}
          {' '}· Available {inr(user.balancePaise)}
        </p>

        <div className="mt-4 grid grid-cols-2 rounded-xl bg-slate-100 p-1">
          {(['UPI', 'BANK'] as const).map((m) => (
            <button key={m} type="button" onClick={() => setMethod(m)} disabled={processing}
              className="rounded-lg py-2 text-sm font-bold transition"
              style={method === m ? { background: COLORS.royal, color: '#fff' } : { color: '#475569' }}>
              {m === 'UPI' ? 'UPI' : 'Bank Account'}
            </button>
          ))}
        </div>

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <Field label="Amount (₹)">
            <input className="input" type="number" inputMode="decimal" min="0" placeholder="Enter amount"
              value={amount} onChange={(e) => setAmount(e.target.value)} disabled={processing} />
          </Field>
          {method === 'UPI' ? (
            <Field label="UPI ID / Mobile" hint="Example: name@okbank or your 10-digit mobile">
              <input className="input" placeholder="UPI ID or mobile number" value={upiId}
                onChange={(e) => setUpiId(e.target.value)} disabled={processing} />
            </Field>
          ) : (
            <>
              <Field label="Account Holder Name">
                <input className="input" placeholder="Full name on account" value={holder}
                  onChange={(e) => setHolder(e.target.value)} disabled={processing} />
              </Field>
              <Field label="Bank Name">
                <input className="input" placeholder="Bank name" value={bank}
                  onChange={(e) => setBank(e.target.value)} disabled={processing} />
              </Field>
              <Field label="Account Number">
                <input className="input" inputMode="numeric" placeholder="9–18 digit account number"
                  value={accountNumber}
                  onChange={(e) => setAccountNumber(e.target.value.replace(/\D/g, ''))} disabled={processing} />
              </Field>
              <Field label="IFSC Code">
                <input className="input uppercase" maxLength={11} placeholder="e.g. SBIN0123456"
                  value={ifsc} onChange={(e) => setIfsc(e.target.value.toUpperCase())} disabled={processing} />
              </Field>
            </>
          )}
        </div>

        <button type="button" className="btn btn-primary mt-5 w-full py-3 sm:w-auto sm:px-10"
          onClick={submit} disabled={processing}>
          {processing ? <Spinner size={18} color="#fff" /> : <Icon name="bank" size={18} />}
          {processing ? 'Processing…' : 'Request Withdrawal'}
        </button>

        {processing && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-4 bg-white/92 backdrop-blur-[2px]">
            <span className="processing-ring flex h-16 w-16 items-center justify-center rounded-full text-white"
              style={{ background: `linear-gradient(135deg, ${COLORS.royal}, ${COLORS.primary})` }}>
              <Spinner size={30} color="#fff" />
            </span>
            <div className="text-center">
              <p className="font-bold" style={{ color: COLORS.navy }}>
                Processing your withdrawal
                <span className="processing-dot">.</span>
                <span className="processing-dot">.</span>
                <span className="processing-dot">.</span>
              </p>
              <p className="mt-1 text-sm text-slate-500">Please wait while we confirm with the server.</p>
            </div>
          </div>
        )}
      </section>

      {loading ? <SkeletonCards count={2} /> : error ? (
        <ErrorState message={error} onRetry={() => { setLoading(true); load(); }} />
      ) : (
        <>
          <section className="card overflow-hidden">
            <h3 className="px-5 pt-4 font-bold" style={{ color: COLORS.navy }}>Withdrawal History</h3>
            {withdrawals.length === 0 ? (
              <p className="px-5 py-6 text-sm text-slate-500">No withdrawals yet.</p>
            ) : (
              <div className="table-wrap mt-2">
                <table className="tbl min-w-[560px]">
                  <thead><tr><th>Amount</th><th>Method</th><th>Destination</th><th>Status</th><th>Date</th></tr></thead>
                  <tbody>
                    {withdrawals.map((w) => (
                      <tr key={w.id}>
                        <td className="font-semibold">{inr(w.amountPaise)}</td>
                        <td>{w.method}</td>
                        <td className="text-slate-600">{w.destinationMasked}</td>
                        <td>
                          <span className="chip" style={{
                            background: w.status === 'APPROVED' ? '#D1FAE5' : w.status === 'REJECTED' ? '#FEE2E2' : '#DBEAFE',
                            color: w.status === 'APPROVED' ? '#065F46' : w.status === 'REJECTED' ? '#991B1B' : '#1E40AF',
                          }}>{WITHDRAWAL_STATUS_TEXT[w.status] || w.status}</span>
                          {w.adminNote && <span className="mt-1 block text-xs text-slate-500">{w.adminNote}</span>}
                        </td>
                        <td className="whitespace-nowrap text-slate-500">{fmtDate(w.createdAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="card overflow-hidden">
            <h3 className="px-5 pt-4 font-bold" style={{ color: COLORS.navy }}>Wallet Ledger</h3>
            {transactions.length === 0 ? (
              <p className="px-5 py-6 text-sm text-slate-500">No transactions yet.</p>
            ) : (
              <div className="table-wrap mt-2">
                <table className="tbl min-w-[620px]">
                  <thead><tr><th>Type</th><th>Amount</th><th>Balance After</th><th>Reference</th><th>Date</th></tr></thead>
                  <tbody>
                    {transactions.map((t) => (
                      <tr key={t.id}>
                        <td className="font-medium">{t.type}{t.note && <span className="block text-xs text-slate-500">{t.note}</span>}</td>
                        <td className="font-semibold" style={{ color: t.amountPaise >= 0 ? COLORS.emerald : '#DC2626' }}>
                          {t.amountPaise >= 0 ? '+' : '−'}{inr(Math.abs(t.amountPaise))}
                        </td>
                        <td>{inr(t.balanceAfterPaise)}</td>
                        <td className="text-slate-500">{t.reference || '—'}</td>
                        <td className="whitespace-nowrap text-slate-500">{fmtDate(t.createdAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}

function LogoMarkBadge() {
  return (
    <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-white/12 text-blue-100">
      <Icon name="cricket" size={26} />
    </span>
  );
}

/* ============================ notifications & profile ============================ */
function NotificationsList({ notifications, onMarkAll, marking }: {
  notifications: AppNotification[]; onMarkAll: () => void; marking: boolean;
}) {
  const unread = notifications.filter((n) => !n.isRead).length;
  return (
    <section className="card overflow-hidden">
      <div className="flex items-center justify-between px-5 pt-4">
        <h3 className="flex items-center gap-2 font-bold" style={{ color: COLORS.navy }}>
          <Icon name="bell" size={18} /> Notifications
          {unread > 0 && (
            <span className="chip" style={{ background: COLORS.primary, color: '#fff' }}>{unread} unread</span>
          )}
        </h3>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onMarkAll} disabled={marking || unread === 0}>
          {marking ? <Spinner size={14} /> : <Icon name="check" size={15} />} Mark all as read
        </button>
      </div>
      {notifications.length === 0 ? (
        <p className="px-5 py-6 text-sm text-slate-500">No notifications yet.</p>
      ) : (
        <ul className="mt-2 divide-y divide-slate-100">
          {notifications.map((n) => (
            <li key={n.id} className={`px-5 py-3.5 ${n.isRead ? '' : 'bg-blue-50/60'}`}>
              <div className="flex items-start justify-between gap-3">
                <p className="font-semibold text-slate-800">
                  {!n.isRead && <span className="mr-2 inline-block h-2 w-2 rounded-full align-middle" style={{ background: COLORS.primary }} />}
                  {n.title}
                </p>
                <span className="shrink-0 text-xs text-slate-400">{fmtDate(n.createdAt)}</span>
              </div>
              <p className="mt-0.5 text-sm text-slate-600">{n.body}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function ProfileView({ user, notifications, toast, refreshUser, onMarkAll, marking, onLogout }: {
  user: User;
  notifications: AppNotification[];
  toast: (msg: string, kind?: ToastKind) => void;
  refreshUser: () => Promise<void>;
  onMarkAll: () => void;
  marking: boolean;
  onLogout: () => void;
}) {
  const [currentPassword, setCurrentPassword] = React.useState('');
  const [newPassword, setNewPassword] = React.useState('');
  const [confirmNew, setConfirmNew] = React.useState('');
  const [changing, setChanging] = React.useState(false);
  const [kycBusy, setKycBusy] = React.useState(false);

  const changePassword = async () => {
    if (!currentPassword || newPassword.length < 6) {
      toast('Enter your current password and a new password of at least 6 characters.', 'error');
      return;
    }
    if (newPassword !== confirmNew) { toast('New passwords do not match.', 'error'); return; }
    setChanging(true);
    try {
      await post('/api/auth/change-password', { currentPassword, newPassword });
      toast('Password changed successfully.', 'success');
      setCurrentPassword(''); setNewPassword(''); setConfirmNew('');
    } catch (err) { toast(errorMessage(err), 'error'); } finally { setChanging(false); }
  };

  const requestKyc = async () => {
    setKycBusy(true);
    try {
      await post('/api/profile/kyc-request', {});
      toast('KYC request submitted. Our team will review it.', 'success');
      await refreshUser();
    } catch (err) { toast(errorMessage(err), 'error'); } finally { setKycBusy(false); }
  };

  const kyc = (user.kycStatus || 'not_submitted').toLowerCase();
  const kycLabel = kyc === 'approved' || kyc === 'verified' ? 'Approved'
    : kyc === 'pending' || kyc === 'requested' ? 'Pending review'
    : kyc === 'rejected' ? 'Rejected' : 'Not submitted';

  return (
    <div className="space-y-4 fade-up">
      <section className="card p-5">
        <div className="flex items-center gap-4">
          <span className="flex h-14 w-14 items-center justify-center rounded-full text-xl font-black text-white"
            style={{ background: `linear-gradient(135deg, ${COLORS.royal}, ${COLORS.primary})` }}>
            {user.fullName.trim().charAt(0).toUpperCase() || 'U'}
          </span>
          <div className="min-w-0">
            <h3 className="truncate text-lg font-bold" style={{ color: COLORS.navy }}>{user.fullName}</h3>
            <p className="text-sm text-slate-500">{user.countryCode} {user.mobile}</p>
            <p className="text-xs text-slate-400">Member since {fmtDate(user.createdAt)}</p>
          </div>
        </div>
        <dl className="mt-5 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          {[
            { k: 'Balance', v: inr(user.balancePaise) },
            { k: 'Points', v: pts(user.balancePaise) },
            { k: 'Total Credits', v: inr(user.totalCreditsPaise) },
            { k: 'Total Withdrawals', v: inr(user.totalWithdrawalsPaise) },
          ].map((row) => (
            <div key={row.k} className="rounded-xl bg-slate-50 px-3.5 py-3">
              <dt className="text-[11px] font-bold uppercase tracking-wider text-slate-400">{row.k}</dt>
              <dd className="mt-0.5 font-bold text-slate-800">{row.v}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="card p-5">
        <h3 className="flex items-center gap-2 font-bold" style={{ color: COLORS.navy }}>
          <Icon name="shield" size={18} /> KYC Verification
        </h3>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <StatusChip status={kycLabel} />
          <p className="text-sm text-slate-500">
            {kycLabel === 'Approved' ? 'Your identity is verified.'
              : kycLabel === 'Pending review' ? 'Your KYC request is being reviewed.'
              : 'Complete KYC to unlock higher withdrawal limits.'}
          </p>
        </div>
        {kycLabel !== 'Approved' && kycLabel !== 'Pending review' && (
          <button type="button" className="btn btn-royal mt-4" onClick={requestKyc} disabled={kycBusy}>
            {kycBusy ? <Spinner size={16} color="#fff" /> : <Icon name="shield" size={16} />} Request KYC
          </button>
        )}
      </section>

      <section className="card p-5">
        <h3 className="flex items-center gap-2 font-bold" style={{ color: COLORS.navy }}>
          <Icon name="lock" size={18} /> Change Password
        </h3>
        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          <Field label="Current Password">
            <input className="input" type="password" value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)} autoComplete="current-password" />
          </Field>
          <Field label="New Password">
            <input className="input" type="password" value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)} autoComplete="new-password" />
          </Field>
          <Field label="Confirm New Password">
            <input className="input" type="password" value={confirmNew}
              onChange={(e) => setConfirmNew(e.target.value)} autoComplete="new-password" />
          </Field>
        </div>
        <button type="button" className="btn btn-royal mt-4" onClick={changePassword} disabled={changing}>
          {changing ? <Spinner size={16} color="#fff" /> : <Icon name="check" size={16} />} Update Password
        </button>
      </section>

      <NotificationsList notifications={notifications} onMarkAll={onMarkAll} marking={marking} />

      <button type="button" className="btn btn-outline w-full py-3 text-red-600" onClick={onLogout}>
        <Icon name="logout" size={18} /> Logout
      </button>
    </div>
  );
}

/* ============================ app shell ============================ */
export default function App() {
  const [booting, setBooting] = React.useState(true);
  const [bootError, setBootError] = React.useState('');
  const [user, setUser] = React.useState<User | null>(null);
  const [settings, setSettings] = React.useState<Settings>(DEFAULT_SETTINGS);
  const [matches, setMatches] = React.useState<Match[]>([]);
  const [matchesLoading, setMatchesLoading] = React.useState(true);
  const [matchesError, setMatchesError] = React.useState('');
  const [bets, setBets] = React.useState<Bet[]>([]);
  const [betsLoading, setBetsLoading] = React.useState(false);
  const [betsError, setBetsError] = React.useState('');
  const [notifications, setNotifications] = React.useState<AppNotification[]>([]);
  const [markingRead, setMarkingRead] = React.useState(false);
  const [view, setView] = React.useState<View>('cricket');
  const [previewUser, setPreviewUser] = React.useState(false);
  const [drawerOpen, setDrawerOpen] = React.useState(false);
  const [slip, setSlip] = React.useState<SlipSelection | null>(null);
  const [toasts, setToasts] = React.useState<Toast[]>([]);
  const [confirm, setConfirm] = React.useState<ConfirmState | null>(null);
  const [tab, setTab] = React.useState<TabMode>('Fixed');
  const [filter, setFilter] = React.useState<(typeof FILTERS)[number]>('All');
  const [collapsedLeagues, setCollapsedLeagues] = React.useState<Set<string>>(new Set());
  const [searchQuery, setSearchQuery] = React.useState('');
  const [selectedMatchId, setSelectedMatchId] = React.useState<string | null>(null);
  const [matchesTick, setMatchesTick] = React.useState(0);
  const [walletTick, setWalletTick] = React.useState(0);

  const toast = React.useCallback((message: string, kind: ToastKind = 'info') => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev.slice(-3), { id, message, kind }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 4500);
  }, []);

  const askConfirm = React.useCallback((state: ConfirmState) => setConfirm(state), []);

  const refreshBootstrap = React.useCallback(async (): Promise<User | null> => {
    const data = await get<Bootstrap>('/api/bootstrap');
    setCsrfToken(data.csrfToken);
    setUser(data.user);
    if (data.settings) setSettings({ ...DEFAULT_SETTINGS, ...data.settings });
    return data.user;
  }, []);

  const fetchMatches = React.useCallback(async (silent = false) => {
    if (!silent) setMatchesLoading(true);
    try {
      const data = await get<{ matches: Match[] }>('/api/matches');
      setMatches(data.matches || []);
      setMatchesError('');
    } catch (err) {
      if (!silent) setMatchesError(errorMessage(err));
    } finally {
      setMatchesLoading(false);
    }
  }, []);

  const fetchBets = React.useCallback(async (silent = false) => {
    if (!silent) setBetsLoading(true);
    try {
      const data = await get<{ bets: Bet[] }>('/api/bets/mine');
      setBets((data.bets || []).map(normalizeBet));
      setBetsError('');
    } catch (err) {
      setBetsError(errorMessage(err));
    } finally {
      setBetsLoading(false);
    }
  }, []);

  const fetchNotifications = React.useCallback(async () => {
    try {
      const data = await get<{ notifications: AppNotification[] }>('/api/notifications');
      setNotifications(data.notifications || []);
    } catch {
      /* notifications are non-critical; keep last known list */
    }
  }, []);

  const loadUserData = React.useCallback(async () => {
    await Promise.all([fetchBets(), fetchNotifications()]);
  }, [fetchBets, fetchNotifications]);

  const init = React.useCallback(async () => {
    setBooting(true);
    setBootError('');
    try {
      const [bootUser] = await Promise.all([refreshBootstrap(), fetchMatches()]);
      if (bootUser) {
        if (bootUser.role === 'admin') setView('admin');
        loadUserData();
      }
    } catch (err) {
      setBootError(errorMessage(err));
    } finally {
      setBooting(false);
    }
  }, [refreshBootstrap, fetchMatches, loadUserData]);

  React.useEffect(() => { init(); }, [init]);

  /* ---- SSE live updates with manual reconnect + backoff ---- */
  const sseHandlerRef = React.useRef<(type: string) => void>(() => undefined);
  sseHandlerRef.current = (type: string) => {
    if (type === 'matches' || type === 'sync') {
      setMatchesTick((t) => t + 1);
      fetchMatches(true);
    }
    if (type === 'wallet' || type === 'sync') {
      refreshBootstrap().catch(() => undefined);
      setWalletTick((t) => t + 1);
      if (user) fetchBets(true);
    }
    if (type === 'announcement' || type === 'settings' || type === 'sync') {
      refreshBootstrap().catch(() => undefined);
    }
    if (type === 'notification' || type === 'sync') {
      if (user) fetchNotifications();
    }
  };

  React.useEffect(() => {
    let source: EventSource | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let attempts = 0;
    let closed = false;
    const connect = () => {
      if (closed) return;
      source = new EventSource('/api/events');
      source.onopen = () => { attempts = 0; };
      source.onmessage = (event) => {
        attempts = 0;
        try {
          const data = JSON.parse(event.data) as { type?: string };
          if (data.type) sseHandlerRef.current(data.type);
        } catch { /* ignore malformed events */ }
      };
      source.onerror = () => {
        if (source) source.close();
        if (closed) return;
        attempts += 1;
        const delay = Math.min(30000, 1000 * 2 ** Math.min(attempts, 5));
        timer = setTimeout(connect, delay);
      };
    };
    connect();
    return () => {
      closed = true;
      if (timer) clearTimeout(timer);
      if (source) source.close();
    };
  }, []);

  const go = (next: View) => {
    const needsAuth: View[] = ['mybets', 'wallet', 'settings', 'notifications'];
    setDrawerOpen(false);
    setSlip(null);
    if (needsAuth.includes(next) && !user) {
      toast('Please log in to continue.', 'info');
      setView('auth');
      window.scrollTo({ top: 0 });
      return;
    }
    setView(next);
    window.scrollTo({ top: 0 });
    if (next === 'mybets' && user) fetchBets();
    if (next === 'notifications' && user) fetchNotifications();
  };

  const onAuthed = (authed: User) => {
    setUser(authed);
    setPreviewUser(false);
    loadUserData();
    refreshBootstrap().catch(() => undefined);
    setView(authed.role === 'admin' ? 'admin' : 'cricket');
    window.scrollTo({ top: 0 });
  };

  const onLogout = async () => {
    try {
      await post('/api/auth/logout', {});
    } catch {
      /* clear local session regardless */
    }
    setUser(null);
    setBets([]);
    setNotifications([]);
    setPreviewUser(false);
    setDrawerOpen(false);
    setView('cricket');
    toast('Logged out successfully.', 'success');
    refreshBootstrap().catch(() => undefined);
    fetchMatches(true);
  };

  const onOdds = (selection: SlipSelection) => {
    if (!user) {
      toast('Please log in to place a bet.', 'info');
      setView('auth');
      window.scrollTo({ top: 0 });
      return;
    }
    setSlip((prev) => (
      prev && prev.market.id === selection.market.id
        && prev.selection.key === selection.selection.key
        && prev.side === selection.side
        ? null
        : selection
    ));
  };

  const openMatch = (match: Match) => {
    setSlip(null);
    setSelectedMatchId(match.id);
    setView('match');
    window.scrollTo({ top: 0 });
  };

  const markAllRead = async () => {
    setMarkingRead(true);
    try {
      await post('/api/notifications/read-all', {});
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
      toast('All notifications marked as read.', 'success');
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setMarkingRead(false);
    }
  };

  const unreadCount = notifications.filter((n) => !n.isRead).length;

  /* ---- match filtering / grouping ---- */
  const visibleMatches = matches.filter((m) => m.visible !== false && m.active !== false);
  const matchesForTab = (list: Match[]) =>
    list.filter((m) => m.category === tab || m.category === 'Both');

  const applyFilter = (list: Match[]) => {
    const hasTag = (m: Match, word: string) =>
      m.tags.some((t) => t.toLowerCase().includes(word));
    switch (filter) {
      case 'In-Play': return list.filter((m) => m.status === 'In-Play');
      case 'Today': return list.filter((m) => hasTag(m, 'today'));
      case 'Early': return list.filter((m) => hasTag(m, 'early'));
      case 'Champion': return list.filter((m) => hasTag(m, 'champion'));
      case 'Other Competitions':
        return list.filter((m) => !hasTag(m, 'today') && !hasTag(m, 'early') && !hasTag(m, 'champion'));
      default: return list;
    }
  };

  const statusRank = (m: Match) => (m.status === 'In-Play' ? 0 : m.status === 'Upcoming' ? 1 : 2);
  const cricketMatches = applyFilter(matchesForTab(visibleMatches))
    .slice()
    .sort((a, b) => statusRank(a) - statusRank(b));
  const leagueGroups = new Map<string, Match[]>();
  cricketMatches.forEach((m) => {
    const group = leagueGroups.get(m.league) || [];
    group.push(m);
    leagueGroups.set(m.league, group);
  });

  const q = searchQuery.trim().toLowerCase();
  const searchResults = matchesForTab(visibleMatches).filter((m) =>
    !q || m.league.toLowerCase().includes(q) || m.teamA.toLowerCase().includes(q) || m.teamB.toLowerCase().includes(q),
  );

  const allMatchesList = visibleMatches
    .filter((m) => !q || m.league.toLowerCase().includes(q)
      || m.teamA.toLowerCase().includes(q) || m.teamB.toLowerCase().includes(q))
    .slice()
    .sort((a, b) => statusRank(a) - statusRank(b));
  const selectedMatch = selectedMatchId
    ? matches.find((m) => m.id === selectedMatchId) || null
    : null;

  const toggleLeague = (league: string) =>
    setCollapsedLeagues((prev) => {
      const next = new Set(prev);
      if (next.has(league)) next.delete(league); else next.add(league);
      return next;
    });

  /* ---- boot / error screens ---- */
  if (booting) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-5" style={{ background: COLORS.bg }}>
        <Logo size={56} />
        <LoadingBlock label="Loading MEGA BOOK…" />
      </div>
    );
  }
  if (bootError) {
    return (
      <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col items-center justify-center gap-5 px-4">
        <Logo size={52} />
        <ErrorState message={bootError} onRetry={init} />
      </div>
    );
  }

  /* ---- admin panel ---- */
  if (user?.role === 'admin' && view === 'admin' && !previewUser) {
    return (
      <>
        <AdminPanel
          user={user}
          settings={settings}
          toast={toast}
          askConfirm={askConfirm}
          matchesTick={matchesTick}
          onPreview={() => { setPreviewUser(true); setView('cricket'); }}
          onLogout={onLogout}
          refreshSettings={async () => { await refreshBootstrap(); }}
        />
        <Toasts toasts={toasts} dismiss={(id) => setToasts((p) => p.filter((t) => t.id !== id))} />
        {confirm && <ConfirmModal confirm={confirm} close={() => setConfirm(null)} />}
      </>
    );
  }

  const tabToggle = (
    <div className="grid grid-cols-2 rounded-xl bg-white p-1 shadow-sm ring-1 ring-slate-200">
      {(['Fancy', 'Fixed'] as TabMode[]).map((t) => (
        <button key={t} type="button" onClick={() => setTab(t)}
          className="rounded-lg py-2.5 text-sm font-black uppercase tracking-wider transition"
          style={tab === t
            ? { background: `linear-gradient(135deg, ${COLORS.royal}, ${COLORS.primary})`, color: '#fff' }
            : { color: '#475569' }}>
          {t}
        </button>
      ))}
    </div>
  );

  const drawerItems: { label: string; icon: string; action: () => void; active?: boolean }[] = [
    { label: 'Home', icon: 'home', action: () => go('cricket'), active: view === 'cricket' },
    { label: 'Matches', icon: 'trophy', action: () => go('matches'), active: view === 'matches' || view === 'match' },
    { label: 'My Bets', icon: 'list', action: () => go('mybets'), active: view === 'mybets' },
    { label: 'Wallet', icon: 'wallet', action: () => go('wallet'), active: view === 'wallet' },
    { label: 'Profile', icon: 'user', action: () => go('settings'), active: view === 'settings' },
    { label: 'Notifications', icon: 'bell', action: () => go('notifications'), active: view === 'notifications' },
    { label: 'Settings', icon: 'settings', action: () => go('settings'), active: view === 'settings' },
    user
      ? { label: 'Logout', icon: 'logout', action: () => { setDrawerOpen(false); onLogout(); } }
      : { label: 'Login / Sign Up', icon: 'login', action: () => go('auth'), active: view === 'auth' },
  ];

  const bottomNav: { label: string; icon: string; target: View; active: boolean }[] = [
    { label: 'Home', icon: 'home', target: 'cricket', active: view === 'cricket' },
    { label: 'Matches', icon: 'trophy', target: 'matches', active: view === 'matches' || view === 'match' || view === 'search' },
    { label: 'My Bets', icon: 'list', target: 'mybets', active: view === 'mybets' },
    { label: 'Wallet', icon: 'wallet', target: 'wallet', active: view === 'wallet' },
    { label: 'Profile', icon: 'user', target: 'settings', active: view === 'settings' },
  ];

  const slipCtx: SlipContext = {
    slip,
    settings,
    balancePaise: user?.balancePaise ?? 0,
    onClose: () => setSlip(null),
    onPlaced: (updated) => {
      if (updated) setUser(updated);
      refreshBootstrap().catch(() => undefined);
      fetchBets();
    },
    toast,
  };

  return (
    <div className="min-h-dvh" style={{ background: COLORS.bg }}>
      {/* header */}
      <header className="sticky top-0 z-40 bg-white pt-safe shadow-sm">
        <div className="mx-auto flex max-w-6xl items-center gap-2 px-3 py-2.5 sm:px-4">
          <button type="button" aria-label="Open menu" onClick={() => setDrawerOpen(true)}
            className="rounded-lg p-2 text-slate-700 hover:bg-slate-100">
            <Icon name="menu" size={22} />
          </button>
          <button type="button" onClick={() => go('cricket')} aria-label="MEGA BOOK home" className="shrink-0">
            <span className="hidden sm:block"><Logo size={40} /></span>
            <span className="sm:hidden"><Logo size={34} /></span>
          </button>
          <div className="ml-auto flex items-center gap-1.5 sm:gap-2.5">
            {user ? (
              <>
                <button type="button" onClick={() => go('wallet')}
                  className="flex items-center gap-1.5 rounded-full py-1.5 pl-2.5 pr-3 text-sm font-bold"
                  style={{ background: '#EAF2FB', color: COLORS.navy }}
                  aria-label={`Wallet balance ${inr(user.balancePaise)}`}>
                  <Icon name="wallet" size={17} />
                  {inr(user.balancePaise)}
                  <span className="hidden text-[11px] font-semibold text-slate-500 md:inline">{pts(user.balancePaise)}</span>
                </button>
                <button type="button" onClick={() => go('notifications')} aria-label="Notifications"
                  className="relative rounded-full p-2 text-slate-700 hover:bg-slate-100">
                  <Icon name="bell" size={21} />
                  {unreadCount > 0 && (
                    <span className="absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[10px] font-black text-white"
                      style={{ background: COLORS.primary }}>
                      {unreadCount > 9 ? '9+' : unreadCount}
                    </span>
                  )}
                </button>
                <button type="button" onClick={() => go('settings')} aria-label="Profile"
                  className="flex h-9 w-9 items-center justify-center rounded-full font-black text-white"
                  style={{ background: `linear-gradient(135deg, ${COLORS.royal}, ${COLORS.primary})` }}>
                  {user.fullName.trim().charAt(0).toUpperCase() || 'U'}
                </button>
              </>
            ) : (
              <>
                <button type="button" className="btn btn-outline btn-sm sm:px-4 sm:py-2" onClick={() => go('auth')}>Login</button>
                <button type="button" className="btn btn-primary btn-sm sm:px-4 sm:py-2" onClick={() => go('auth')}>Sign Up</button>
              </>
            )}
          </div>
        </div>
        {/* royal-blue nav bar */}
        <nav className="hidden md:block" style={{ background: `linear-gradient(90deg, ${COLORS.darkBlue}, ${COLORS.royal})` }}>
          <div className="mx-auto flex max-w-6xl px-2">
            <button type="button" className={`nav-link ${view === 'cricket' ? 'active' : ''}`} onClick={() => go('cricket')}>Cricket</button>
            <button type="button" className={`nav-link ${view === 'search' ? 'active' : ''}`} onClick={() => go('search')}>Search League/Match</button>
            <button type="button" className={`nav-link ${view === 'mybets' ? 'active' : ''}`} onClick={() => go('mybets')}>My Bets</button>
            <button type="button" className={`nav-link ${view === 'wallet' ? 'active' : ''}`} onClick={() => go('wallet')}>Wallet</button>
            <button type="button" className={`nav-link ${view === 'settings' ? 'active' : ''}`} onClick={() => go('settings')}>Settings</button>
          </div>
        </nav>
      </header>

      {/* drawer */}
      <div className={`fixed inset-0 z-50 ${drawerOpen ? '' : 'pointer-events-none'}`} aria-hidden={!drawerOpen}>
        <button type="button" aria-label="Close menu"
          className={`absolute inset-0 bg-black/50 transition-opacity ${drawerOpen ? 'opacity-100' : 'opacity-0'}`}
          onClick={() => setDrawerOpen(false)} />
        <aside className={`absolute left-0 top-0 flex h-full w-72 max-w-[85vw] flex-col bg-white pb-safe pt-safe shadow-2xl transition-transform duration-300 ${drawerOpen ? 'translate-x-0' : '-translate-x-full'}`}>
          <div className="flex items-center justify-between px-4 py-4" style={{ background: COLORS.navy }}>
            <Logo light size={38} />
            <button type="button" aria-label="Close menu" onClick={() => setDrawerOpen(false)}
              className="rounded-full p-1.5 text-blue-200 hover:bg-white/10">
              <Icon name="close" size={20} />
            </button>
          </div>
          {user && (
            <div className="border-b border-slate-100 px-5 py-3.5">
              <p className="font-bold" style={{ color: COLORS.navy }}>{user.fullName}</p>
              <p className="text-sm text-slate-500">{user.countryCode} {user.mobile}</p>
              <p className="mt-1 text-sm font-bold" style={{ color: COLORS.royal }}>
                Balance {inr(user.balancePaise)} · {pts(user.balancePaise)}
              </p>
            </div>
          )}
          <nav className="flex-1 space-y-0.5 overflow-y-auto p-2.5">
            {drawerItems.map((item) => (
              <button key={item.label} type="button" onClick={item.action}
                className={`drawer-item ${item.active ? 'active' : ''}`}>
                <Icon name={item.icon} size={19} />
                <span className="flex-1">{item.label}</span>
                {item.label === 'Notifications' && unreadCount > 0 && (
                  <span className="chip" style={{ background: COLORS.primary, color: '#fff' }}>{unreadCount}</span>
                )}
              </button>
            ))}
          </nav>
          <p className="px-5 py-4 text-xs text-slate-400">MEGA BOOK · Play responsibly. 18+ only.</p>
        </aside>
      </div>

      <main className="mx-auto w-full max-w-6xl px-3 pb-28 pt-4 sm:px-4 md:pb-12">
        {settings.announcement && view !== 'auth' && (
          <div className="mb-4 flex items-start gap-2.5 rounded-xl px-4 py-3 text-sm font-medium text-white shadow-sm fade-up"
            style={{ background: `linear-gradient(90deg, ${COLORS.royal}, ${COLORS.primary})` }}>
            <Icon name="megaphone" size={18} className="mt-0.5 shrink-0" />
            <span>{settings.announcement}</span>
          </div>
        )}

        {view === 'cricket' && (
          <div className="space-y-4">
            {tabToggle}
            <div className="flex flex-wrap gap-2 pb-0.5">
              {FILTERS.map((f) => (
                <button key={f} type="button" onClick={() => setFilter(f)}
                  className={`filter-chip ${filter === f ? 'active' : ''}`}>{f}</button>
              ))}
            </div>
            {matchesLoading ? <SkeletonCards count={3} />
              : matchesError ? <ErrorState message={matchesError} onRetry={() => fetchMatches()} />
              : cricketMatches.length === 0 ? (
                <EmptyState icon="cricket" title="No matches available"
                  body={`No ${tab.toLowerCase()} matches match this filter right now. Check back soon.`}
                  action={<button type="button" className="btn btn-royal" onClick={() => { setFilter('All'); fetchMatches(); }}>Show All Matches</button>} />
              ) : (
                Array.from(leagueGroups.entries()).map(([league, group]) => {
                  const collapsed = collapsedLeagues.has(league);
                  return (
                    <section key={league}>
                      <button type="button" onClick={() => toggleLeague(league)}
                        className="flex w-full items-center gap-2 rounded-xl px-4 py-2.5 text-left text-white shadow-sm"
                        style={{ background: `linear-gradient(90deg, ${COLORS.navy}, ${COLORS.darkBlue})` }}
                        aria-expanded={!collapsed}>
                        <Icon name="trophy" size={17} className="shrink-0 text-sky-300" />
                        <span className="flex-1 truncate text-sm font-bold uppercase tracking-wide">{league}</span>
                        <span className="chip bg-white/15 text-white">{group.length}</span>
                        <span className={`transition-transform ${collapsed ? '' : 'rotate-90'}`}>
                          <Icon name="chevron" size={17} />
                        </span>
                      </button>
                      {!collapsed && (
                        <div className="mt-3 grid gap-3 lg:grid-cols-2">
                          {group.map((m) => <MatchCard key={m.id} match={m} mode={tab} onOdds={onOdds} onOpen={openMatch} slipCtx={slipCtx} />)}
                        </div>
                      )}
                    </section>
                  );
                })
              )}
          </div>
        )}

        {view === 'search' && (
          <div className="space-y-4 fade-up">
            <h2 className="text-xl font-black" style={{ color: COLORS.navy }}>Search League / Match</h2>
            <div className="relative">
              <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400">
                <Icon name="search" size={19} />
              </span>
              <input aria-label="Search league or match" className="input py-3 pl-11 text-base" placeholder="Search by league or team name…"
                value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} autoFocus />
              {searchQuery && (
                <button type="button" aria-label="Clear search" onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-1.5 text-slate-400 hover:bg-slate-100">
                  <Icon name="close" size={17} />
                </button>
              )}
            </div>
            {tabToggle}
            {matchesLoading ? <SkeletonCards count={3} />
              : matchesError ? <ErrorState message={matchesError} onRetry={() => fetchMatches()} />
              : searchResults.length === 0 ? (
                <EmptyState icon="search" title="No results found"
                  body={`Nothing matches “${searchQuery}” in ${tab} markets. Try another league or team.`}
                  action={<button type="button" className="btn btn-royal" onClick={() => setSearchQuery('')}>Clear Search</button>} />
              ) : (
                <div className="grid gap-3 lg:grid-cols-2">
                  {searchResults.map((m) => <MatchCard key={m.id} match={m} mode={tab} onOdds={onOdds} onOpen={openMatch} slipCtx={slipCtx} />)}
                </div>
              )}
          </div>
        )}

        {view === 'matches' && (
          <div className="space-y-4">
            <h2 className="text-xl font-black" style={{ color: COLORS.navy }}>Matches</h2>
            <div className="relative">
              <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400">
                <Icon name="search" size={19} />
              </span>
              <input aria-label="Search league or match" className="input py-3 pl-11 text-base" placeholder="Search League or Match…"
                value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} />
              {searchQuery && (
                <button type="button" aria-label="Clear search" onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-1.5 text-slate-400 hover:bg-slate-100">
                  <Icon name="close" size={17} />
                </button>
              )}
            </div>
            {matchesLoading ? <SkeletonCards count={3} />
              : matchesError ? <ErrorState message={matchesError} onRetry={() => fetchMatches()} />
              : allMatchesList.length === 0 ? (
                <EmptyState icon="cricket" title="No matches available"
                  body={searchQuery ? `Nothing matches “${searchQuery}”. Try another league or team.` : 'No matches are available right now. Check back soon.'}
                  action={<button type="button" className="btn btn-royal" onClick={() => { setSearchQuery(''); fetchMatches(); }}>Show All Matches</button>} />
              ) : (
                <div className="grid gap-3 lg:grid-cols-2">
                  {allMatchesList.map((m) => (
                    <MatchCard key={m.id} match={m} mode="Fixed" onOdds={onOdds} onOpen={openMatch} slipCtx={slipCtx} />
                  ))}
                </div>
              )}
          </div>
        )}

        {view === 'match' && (
          matchesLoading && !selectedMatch ? <SkeletonCards count={3} />
            : selectedMatch ? (
              <MatchDetail match={selectedMatch} onBack={() => go('matches')} onOdds={onOdds} slipCtx={slipCtx} />
            ) : (
              <EmptyState icon="cricket" title="Match not available"
                body="This match is no longer available."
                action={<button type="button" className="btn btn-royal" onClick={() => go('matches')}>All Cricket Matches</button>} />
            )
        )}

        {view === 'mybets' && user && (
          <div className="space-y-4">
            <h2 className="text-xl font-black" style={{ color: COLORS.navy }}>My Bets</h2>
            <MyBetsView bets={bets} loading={betsLoading} error={betsError}
              onRetry={fetchBets} goCricket={() => go('cricket')} />
          </div>
        )}

        {view === 'wallet' && user && (
          <div className="space-y-4">
            <h2 className="text-xl font-black" style={{ color: COLORS.navy }}>Wallet</h2>
            <WalletView user={user} settings={settings} toast={toast}
              refreshUser={async () => { await refreshBootstrap(); }} refreshTick={walletTick} />
          </div>
        )}

        {view === 'settings' && user && (
          <div className="space-y-4">
            <h2 className="text-xl font-black" style={{ color: COLORS.navy }}>Profile &amp; Settings</h2>
            <ProfileView user={user} notifications={notifications} toast={toast}
              refreshUser={async () => { await refreshBootstrap(); }}
              onMarkAll={markAllRead} marking={markingRead} onLogout={onLogout} />
          </div>
        )}

        {view === 'notifications' && user && (
          <div className="space-y-4 fade-up">
            <h2 className="text-xl font-black" style={{ color: COLORS.navy }}>Notifications</h2>
            <NotificationsList notifications={notifications} onMarkAll={markAllRead} marking={markingRead} />
          </div>
        )}

        {view === 'auth' && !user && <AuthView onAuthed={onAuthed} toast={toast} />}
        {view === 'auth' && user && (
          <EmptyState icon="user" title={`You are logged in as ${user.fullName}`}
            body="Head to the cricket section to view matches and markets."
            action={<button type="button" className="btn btn-royal" onClick={() => go('cricket')}>Go to Cricket</button>} />
        )}
      </main>

      <footer className="hidden pb-8 text-center text-xs text-slate-400 md:block">
        MEGA BOOK · Cricket Exchange · Play responsibly. 18+ only.
      </footer>

      {/* mobile bottom nav */}
      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 pb-safe shadow-[0_-2px_12px_rgba(11,28,51,0.08)] backdrop-blur md:hidden">
        <div className="grid grid-cols-5">
          {bottomNav.map((item) => {
            const active = item.active;
            return (
              <button key={item.label} type="button" onClick={() => go(item.target)}
                className="flex flex-col items-center gap-0.5 py-2.5 text-[11px] font-semibold"
                style={{ color: active ? COLORS.royal : '#64748B' }}>
                <Icon name={item.icon} size={21} />
                {item.label}
                <span className="h-1 w-6 rounded-full" style={{ background: active ? COLORS.primary : 'transparent' }} />
              </button>
            );
          })}
        </div>
      </nav>

      {user?.role === 'admin' && previewUser && (
        <button type="button"
          onClick={() => { setPreviewUser(false); setView('admin'); window.scrollTo({ top: 0 }); }}
          className="btn btn-navy fixed bottom-safe-offset-24 right-4 z-50 rounded-full px-5 py-3 shadow-xl md:bottom-6">
          <Icon name="shield" size={18} /> Return to Admin
        </button>
      )}

      <Toasts toasts={toasts} dismiss={(id) => setToasts((p) => p.filter((t) => t.id !== id))} />
      {confirm && <ConfirmModal confirm={confirm} close={() => setConfirm(null)} />}
    </div>
  );
}
