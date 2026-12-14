import { ArrowLeft, Lock } from 'lucide-react';
import type { ExchangeMarket, FancySession, MatchWithMarkets } from '../shared/types';
import type { BetSlipSelection } from './BetSlipPanel';

interface MatchDetailViewProps {
  match: MatchWithMarkets;
  onBack: () => void;
  onSelectBet: (selection: BetSlipSelection) => void;
}

function MarketTable({
  match,
  market,
  onSelectBet,
}: {
  match: MatchWithMarkets;
  market: ExchangeMarket;
  onSelectBet: (selection: BetSlipSelection) => void;
}) {
  const isMarketDisabled =
    match.locked || market.locked || market.status !== 'OPEN' || market.result !== 'PENDING';

  const teams = [market.teamA, market.teamB];

  return (
    <section className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
      <div className="px-4 py-3 bg-[#0B1C33] text-white flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <h3 className="text-sm font-bold truncate">{market.name}</h3>
          <span className="text-xs text-slate-300">· {market.status}</span>
        </div>
        <div className="grid grid-cols-2 gap-1.5 w-36 text-center text-[11px] font-semibold shrink-0">
          <span className="text-[#B8DDFB]">BACK</span>
          <span className="text-[#FAA9BA]">LAY</span>
        </div>
      </div>

      <div className="divide-y divide-slate-100">
        {teams.map((sel) => {
          const disabled =
            isMarketDisabled || sel.status !== 'ACTIVE' || sel.result !== 'PENDING';

          return (
            <div
              key={sel.teamKey}
              className="px-4 py-3 flex items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <div className="text-sm font-semibold text-[#111827] truncate">
                  {sel.teamName}
                </div>
                <div className="text-xs text-slate-500 mt-0.5">
                  {sel.result !== 'PENDING'
                    ? `Result: ${sel.result}`
                    : sel.status === 'SUSPENDED'
                      ? 'Selection Suspended'
                      : market.locked
                        ? 'Market Locked'
                        : 'Open'}
                </div>
              </div>

              {disabled ? (
                <div className="w-36 h-11 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center gap-1.5 text-xs font-semibold text-slate-500 shrink-0">
                  <Lock className="w-3.5 h-3.5" />
                  <span>
                    {sel.result !== 'PENDING'
                      ? sel.result
                      : sel.status === 'SUSPENDED'
                        ? 'SUSPENDED'
                        : market.status}
                  </span>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-1.5 w-36 shrink-0">
                  <button
                    type="button"
                    aria-label={`${market.name} Back ${sel.teamName} at ${sel.backRatio.toFixed(2)}`}
                    onClick={() =>
                      onSelectBet({
                        matchId: match.id,
                        matchName: `${match.teamAName} vs ${match.teamBName}`,
                        marketId: market.id,
                        marketName: market.name,
                        marketKind: market.kind,
                        selectionKey: sel.teamKey,
                        selectedLabel: sel.teamName,
                        side: 'BACK',
                        ratio: sel.backRatio,
                      })
                    }
                    className="h-11 rounded-lg bg-[#B8DDFB] hover:bg-[#84C7FC] text-[#0B1C33] flex flex-col items-center justify-center transition-colors"
                  >
                    <span className="font-mono font-bold text-sm leading-none tabular-nums">
                      {sel.backRatio.toFixed(2)}
                    </span>
                    <span className="text-[10px] font-semibold opacity-75 mt-0.5">BACK</span>
                  </button>

                  <button
                    type="button"
                    aria-label={`${market.name} Lay ${sel.teamName} at ${sel.layRatio.toFixed(2)}`}
                    onClick={() =>
                      onSelectBet({
                        matchId: match.id,
                        matchName: `${match.teamAName} vs ${match.teamBName}`,
                        marketId: market.id,
                        marketName: market.name,
                        marketKind: market.kind,
                        selectionKey: sel.teamKey,
                        selectedLabel: sel.teamName,
                        side: 'LAY',
                        ratio: sel.layRatio,
                      })
                    }
                    className="h-11 rounded-lg bg-[#FAA9BA] hover:bg-[#F78CA3] text-[#3D0C17] flex flex-col items-center justify-center transition-colors"
                  >
                    <span className="font-mono font-bold text-sm leading-none tabular-nums">
                      {sel.layRatio.toFixed(2)}
                    </span>
                    <span className="text-[10px] font-semibold opacity-75 mt-0.5">LAY</span>
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

function InningsFancySection({
  title,
  innings,
  match,
  sessions,
  onSelectBet,
}: {
  title: string;
  innings: 1 | 2;
  match: MatchWithMarkets;
  sessions: FancySession[];
  onSelectBet: (selection: BetSlipSelection) => void;
}) {
  return (
    <section className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
      <div className="px-4 py-3 bg-[#0B8A4E] text-white flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-sm font-bold truncate">{title}</h3>
          <p className="text-[11px] text-emerald-100">
            Independent {innings === 1 ? 'First Innings' : 'Second Innings'} Fancy Sessions
          </p>
        </div>
        <div className="grid grid-cols-2 gap-1.5 w-36 text-center text-[11px] font-semibold shrink-0">
          <span className="text-[#FFD6DF]">NO</span>
          <span className="text-[#D4EEFF]">YES</span>
        </div>
      </div>

      {sessions.length === 0 ? (
        <div className="p-4 text-sm text-slate-500">No fancy sessions configured for this innings.</div>
      ) : (
        <div className="divide-y divide-slate-100">
          {sessions.map((session) => {
            const locked =
              match.locked || session.status !== 'OPEN' || session.result !== 'PENDING';
            return (
              <div
                key={session.id}
                className="px-4 py-3 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-[#111827] truncate">
                    {session.sessionName}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 mt-0.5 tabular-nums">
                    <span>Score: {session.currentScore}</span>
                    <span aria-hidden="true">·</span>
                    <span>Over: {session.currentOver}</span>
                    <span aria-hidden="true">·</span>
                    <span>Line: {session.sessionValue}</span>
                    <span aria-hidden="true">·</span>
                    <span
                      className={
                        session.result === 'PASS'
                          ? 'text-[#0B8A4E] font-semibold'
                          : session.result === 'FAIL'
                            ? 'text-red-600 font-semibold'
                            : 'text-slate-600'
                      }
                    >
                      {session.result}
                    </span>
                  </div>
                </div>

                {locked ? (
                  <div className="w-36 h-11 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center gap-1.5 text-xs font-semibold text-slate-500 shrink-0">
                    <Lock className="w-3.5 h-3.5" />
                    <span>{session.result !== 'PENDING' ? session.result : session.status}</span>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-1.5 w-36 shrink-0">
                    <button
                      type="button"
                      aria-label={`${title} ${session.sessionName} NO ${session.noValue} ratio ${session.noRatio}`}
                      onClick={() =>
                        onSelectBet({
                          matchId: match.id,
                          matchName: `${match.teamAName} vs ${match.teamBName}`,
                          marketId: session.id,
                          marketName: `${innings === 1 ? '1st Innings' : '2nd Innings'} - ${session.sessionName}`,
                          marketKind: innings === 1 ? 'FANCY_FIRST' : 'FANCY_SECOND',
                          selectionKey: 'NO',
                          selectedLabel: `${session.sessionName} (NO @ ${session.noValue})`,
                          side: 'NO',
                          ratio: session.noRatio,
                          lineValue: session.noValue,
                        })
                      }
                      className="h-11 rounded-lg bg-[#FAA9BA] hover:bg-[#F78CA3] text-[#3D0C17] flex flex-col items-center justify-center transition-colors"
                    >
                      <span className="font-mono font-bold text-sm leading-none tabular-nums">
                        {session.noValue}
                      </span>
                      <span className="font-mono text-[10px] font-semibold opacity-80 mt-0.5 tabular-nums">
                        NO · {session.noRatio}
                      </span>
                    </button>

                    <button
                      type="button"
                      aria-label={`${title} ${session.sessionName} YES ${session.yesValue} ratio ${session.yesRatio}`}
                      onClick={() =>
                        onSelectBet({
                          matchId: match.id,
                          matchName: `${match.teamAName} vs ${match.teamBName}`,
                          marketId: session.id,
                          marketName: `${innings === 1 ? '1st Innings' : '2nd Innings'} - ${session.sessionName}`,
                          marketKind: innings === 1 ? 'FANCY_FIRST' : 'FANCY_SECOND',
                          selectionKey: 'YES',
                          selectedLabel: `${session.sessionName} (YES @ ${session.yesValue})`,
                          side: 'YES',
                          ratio: session.yesRatio,
                          lineValue: session.yesValue,
                        })
                      }
                      className="h-11 rounded-lg bg-[#B8DDFB] hover:bg-[#84C7FC] text-[#0B1C33] flex flex-col items-center justify-center transition-colors"
                    >
                      <span className="font-mono font-bold text-sm leading-none tabular-nums">
                        {session.yesValue}
                      </span>
                      <span className="font-mono text-[10px] font-semibold opacity-80 mt-0.5 tabular-nums">
                        YES · {session.yesRatio}
                      </span>
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

export function MatchDetailView({ match, onBack, onSelectBet }: MatchDetailViewProps) {
  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl border border-slate-200 p-4">
        <div className="flex items-center justify-between gap-2 mb-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#1B4D89] hover:text-[#143A68] min-h-[40px] pr-2"
          >
            <ArrowLeft className="w-4 h-4" />
            All Cricket Matches
          </button>
          <span className="text-xs font-medium text-slate-500">
            {match.leagueName} · {match.category}
          </span>
        </div>

        {/* Live Scoreboard Header (No Dates/Times) */}
        <div className="rounded-xl bg-gradient-to-br from-[#0B1C33] via-[#102848] to-[#16365F] border border-[#1E3A5F] text-white p-4">
          <div className="flex items-center justify-between text-xs text-slate-300 mb-2">
            <span>
              Innings {match.currentInnings} · Over {match.currentOver}
            </span>
            <span className="font-semibold text-[#60A5FA]">
              {match.locked ? 'MARKETS LOCKED' : match.status}
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex items-center justify-between bg-white/10 rounded-lg px-3.5 py-2.5 border border-white/10">
              <div>
                <div className="text-xs text-slate-300">{match.teamADisplay}</div>
                <div className="text-base font-bold">{match.teamAName}</div>
              </div>
              <div className="font-mono text-xl font-bold tabular-nums text-[#B8DDFB]">
                {match.teamAScore}/{match.teamAWickets}
              </div>
            </div>
            <div className="flex items-center justify-between bg-white/10 rounded-lg px-3.5 py-2.5 border border-white/10">
              <div>
                <div className="text-xs text-slate-300">{match.teamBDisplay}</div>
                <div className="text-base font-bold">{match.teamBName}</div>
              </div>
              <div className="font-mono text-xl font-bold tabular-nums text-[#FAA9BA]">
                {match.teamBScore}/{match.teamBWickets}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Match Winner (Back & Lay) */}
      <MarketTable match={match} market={match.matchWinner} onSelectBet={onSelectBet} />

      {/* Toss Winner (Separate from Match Winner) */}
      <MarketTable match={match} market={match.tossWinner} onSelectBet={onSelectBet} />

      {/* Separate First Innings and Second Innings Fancy Sessions */}
      <InningsFancySection
        title="First Innings Fancy Sessions"
        innings={1}
        match={match}
        sessions={match.firstInningsSessions}
        onSelectBet={onSelectBet}
      />

      <InningsFancySection
        title="Second Innings Fancy Sessions"
        innings={2}
        match={match}
        sessions={match.secondInningsSessions}
        onSelectBet={onSelectBet}
      />
    </div>
  );
}
