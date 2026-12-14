import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Lock, Search } from 'lucide-react';
import type { League, MatchCategory, MatchWithMarkets } from '../shared/types';
import type { BetSlipSelection } from './BetSlipPanel';

type BettingTab = 'Fixed' | 'Fancy';
type FilterOption = 'All' | MatchCategory;

const FILTER_OPTIONS: FilterOption[] = [
  'All',
  'In-Play',
  'Today',
  'Early',
  'Champion',
  'Other Competitions',
];

interface UserExchangeHomeProps {
  leagues: League[];
  matches: MatchWithMarkets[];
  searchQuery: string;
  onSearchChange: (value: string) => void;
  onOpenMatch: (matchId: string) => void;
  onSelectBet: (selection: BetSlipSelection) => void;
  announcement?: string;
}

export function UserExchangeHome({
  leagues,
  matches,
  searchQuery,
  onSearchChange,
  onOpenMatch,
  onSelectBet,
  announcement,
}: UserExchangeHomeProps) {
  const [bettingTab, setBettingTab] = useState<BettingTab>('Fixed');
  const [activeFilter, setActiveFilter] = useState<FilterOption>('All');
  const [collapsedLeagues, setCollapsedLeagues] = useState<Record<string, boolean>>({});

  const toggleLeague = (leagueName: string) => {
    setCollapsedLeagues((prev) => ({
      ...prev,
      [leagueName]: !prev[leagueName],
    }));
  };

  const filteredMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return matches.filter((match) => {
      if (activeFilter !== 'All' && match.category !== activeFilter) {
        return false;
      }
      if (!q) return true;
      return (
        match.leagueName.toLowerCase().includes(q) ||
        match.teamAName.toLowerCase().includes(q) ||
        match.teamBName.toLowerCase().includes(q) ||
        match.teamADisplay.toLowerCase().includes(q) ||
        match.teamBDisplay.toLowerCase().includes(q)
      );
    });
  }, [matches, activeFilter, searchQuery]);

  const groupedByLeague = useMemo(() => {
    const map = new Map<string, MatchWithMarkets[]>();
    for (const lg of leagues) {
      map.set(lg.name, []);
    }
    for (const match of filteredMatches) {
      const existing = map.get(match.leagueName) ?? [];
      existing.push(match);
      map.set(match.leagueName, existing);
    }
    return Array.from(map.entries()).filter(([, items]) => items.length > 0);
  }, [leagues, filteredMatches]);

  return (
    <div className="space-y-3.5">
      {/* Compact Announcement Strip */}
      {announcement && (
        <div className="bg-white rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs text-slate-700 flex items-center justify-between gap-3">
          <span className="font-medium leading-relaxed">{announcement}</span>
          <span className="font-mono font-semibold text-[#0B8A4E] whitespace-nowrap shrink-0">
            1 PTS = ₹1
          </span>
        </div>
      )}

      {/* Betting Category Tabs (Fancy / Fixed) + Search Input */}
      <div className="bg-white rounded-2xl border border-slate-200 p-3 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="inline-flex p-1 bg-[#F3F5F8] rounded-xl" role="tablist" aria-label="Betting Category">
            <button
              type="button"
              role="tab"
              aria-selected={bettingTab === 'Fixed'}
              onClick={() => setBettingTab('Fixed')}
              className={`min-h-[40px] px-5 rounded-lg text-sm font-semibold transition-colors whitespace-nowrap ${
                bettingTab === 'Fixed'
                  ? 'bg-[#0B8A4E] text-white shadow-xs'
                  : 'text-slate-700 hover:text-[#111827]'
              }`}
            >
              Fixed
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={bettingTab === 'Fancy'}
              onClick={() => setBettingTab('Fancy')}
              className={`min-h-[40px] px-5 rounded-lg text-sm font-semibold transition-colors whitespace-nowrap ${
                bettingTab === 'Fancy'
                  ? 'bg-[#0B8A4E] text-white shadow-xs'
                  : 'text-slate-700 hover:text-[#111827]'
              }`}
            >
              Fancy
            </button>
          </div>

          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              aria-label="Search League or Match"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search League or Match..."
              className="w-full h-10 pl-9 pr-3 rounded-xl border border-slate-200 bg-[#F8FAFC] text-sm text-[#111827] focus:outline-none focus:bg-white focus:border-[#1B4D89]"
            />
          </div>
        </div>

        {/* Match Filters: In-Play, Today, Early, Champion, Other Competitions */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {FILTER_OPTIONS.map((filter) => {
            const active = activeFilter === filter;
            return (
              <button
                key={filter}
                type="button"
                onClick={() => setActiveFilter(filter)}
                className={`min-h-[38px] px-3.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 border ${
                  active
                    ? 'bg-[#1B4D89] text-white border-[#1B4D89]'
                    : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300 hover:text-[#111827]'
                }`}
              >
                {filter}
              </button>
            );
          })}
        </div>
      </div>

      {/* Expandable Cricket League Sections */}
      {groupedByLeague.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center">
          <p className="text-base font-semibold text-[#111827]">No matching cricket fixtures</p>
          <p className="text-sm text-slate-500 mt-1">
            Try clearing your search or choosing another competition filter.
          </p>
          <button
            type="button"
            onClick={() => {
              setActiveFilter('All');
              onSearchChange('');
            }}
            className="mt-4 min-h-[40px] px-4 rounded-xl bg-[#0B8A4E] text-white text-sm font-semibold hover:bg-[#097240]"
          >
            Show All Cricket Matches
          </button>
        </div>
      ) : (
        groupedByLeague.map(([leagueName, leagueMatches]) => {
          const isCollapsed = Boolean(collapsedLeagues[leagueName]);
          return (
            <section
              key={leagueName}
              className="bg-white rounded-2xl border border-slate-200 overflow-hidden"
            >
              {/* Expandable League Header */}
              <button
                type="button"
                aria-expanded={!isCollapsed}
                onClick={() => toggleLeague(leagueName)}
                className="w-full min-h-[46px] px-4 py-2.5 bg-[#0B8A4E] text-white flex items-center justify-between gap-3 text-left hover:bg-[#097843] transition-colors"
              >
                <div className="flex items-center gap-2 min-w-0">
                  {isCollapsed ? (
                    <ChevronRight className="w-4 h-4 shrink-0" />
                  ) : (
                    <ChevronDown className="w-4 h-4 shrink-0" />
                  )}
                  <h2 className="text-sm font-bold truncate">{leagueName}</h2>
                </div>
                <span className="text-xs font-medium text-emerald-100 whitespace-nowrap shrink-0 tabular-nums">
                  {leagueMatches.length} {leagueMatches.length === 1 ? 'Match' : 'Matches'}
                </span>
              </button>

              {!isCollapsed && (
                <div className="divide-y divide-slate-200">
                  {leagueMatches.map((match) => {
                    const mw = match.matchWinner;
                    const marketClosed =
                      match.locked || mw.locked || mw.status !== 'OPEN' || mw.result !== 'PENDING';
                    const activeInningsSessions =
                      match.currentInnings === 1
                        ? match.firstInningsSessions.slice(0, 2)
                        : match.secondInningsSessions.slice(0, 2);

                    return (
                      <article key={match.id} className="p-3.5 sm:p-4">
                        {/* Match Row Header */}
                        <div className="flex items-center justify-between gap-2 mb-2.5">
                          <button
                            type="button"
                            onClick={() => onOpenMatch(match.id)}
                            className="text-left group min-w-0 flex-1"
                          >
                            <div className="flex items-center gap-2 text-xs text-slate-500">
                              <span
                                className={`font-semibold ${
                                  match.category === 'In-Play' ? 'text-[#0B8A4E]' : 'text-[#1B4D89]'
                                }`}
                              >
                                {match.category}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums">
                                Inn {match.currentInnings} · Ov {match.currentOver}
                              </span>
                            </div>
                            <h3 className="text-sm sm:text-base font-bold text-[#111827] group-hover:text-[#1B4D89] transition-colors truncate mt-0.5">
                              {match.teamAName} vs {match.teamBName}
                            </h3>
                          </button>

                          <button
                            type="button"
                            onClick={() => onOpenMatch(match.id)}
                            className="min-h-[38px] px-3 rounded-lg bg-[#F3F5F8] hover:bg-[#E2E8F0] text-xs font-semibold text-[#0B1C33] whitespace-nowrap shrink-0 transition-colors"
                          >
                            All Markets
                          </button>
                        </div>

                        {/* FIXED VIEW: Match Winner (Both Teams with BACK and LAY boxes) */}
                        {bettingTab === 'Fixed' ? (
                          <div className="space-y-2">
                            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500 px-1">
                              <span>Match Winner</span>
                              <div className="grid grid-cols-2 gap-1.5 w-36 text-center">
                                <span className="text-[#1667B8]">BACK</span>
                                <span className="text-[#B83254]">LAY</span>
                              </div>
                            </div>

                            {[
                              {
                                sel: mw.teamA,
                                display: match.teamADisplay,
                                score: `${match.teamAScore}/${match.teamAWickets}`,
                              },
                              {
                                sel: mw.teamB,
                                display: match.teamBDisplay,
                                score: `${match.teamBScore}/${match.teamBWickets}`,
                              },
                            ].map(({ sel, display, score }) => {
                              const disabled =
                                marketClosed || sel.status !== 'ACTIVE' || sel.result !== 'PENDING';
                              return (
                                <div
                                  key={sel.teamKey}
                                  className="flex items-center justify-between gap-2 py-1"
                                >
                                  <div className="min-w-0 flex items-center gap-2">
                                    <span className="text-xs font-mono font-bold text-[#0B1C33] w-14 shrink-0 truncate">
                                      {display}
                                    </span>
                                    <div className="min-w-0">
                                      <div className="text-sm font-semibold text-[#111827] truncate">
                                        {sel.teamName}
                                      </div>
                                      <div className="text-xs font-mono text-slate-600 tabular-nums">
                                        {score}
                                      </div>
                                    </div>
                                  </div>

                                  {disabled ? (
                                    <div className="w-36 h-11 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center gap-1 text-xs font-semibold text-slate-500 shrink-0">
                                      <Lock className="w-3.5 h-3.5" />
                                      <span>
                                        {sel.result !== 'PENDING'
                                          ? sel.result
                                          : sel.status === 'SUSPENDED'
                                            ? 'SUSPENDED'
                                            : 'LOCKED'}
                                      </span>
                                    </div>
                                  ) : (
                                    <div className="grid grid-cols-2 gap-1.5 w-36 shrink-0">
                                      <button
                                        type="button"
                                        aria-label={`Back ${sel.teamName} ${sel.backRatio.toFixed(2)}`}
                                        onClick={() =>
                                          onSelectBet({
                                            matchId: match.id,
                                            matchName: `${match.teamAName} vs ${match.teamBName}`,
                                            marketId: mw.id,
                                            marketName: mw.name,
                                            marketKind: 'MATCH_WINNER',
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
                                        <span className="text-[10px] font-semibold opacity-75 mt-0.5">
                                          BACK
                                        </span>
                                      </button>

                                      <button
                                        type="button"
                                        aria-label={`Lay ${sel.teamName} ${sel.layRatio.toFixed(2)}`}
                                        onClick={() =>
                                          onSelectBet({
                                            matchId: match.id,
                                            matchName: `${match.teamAName} vs ${match.teamBName}`,
                                            marketId: mw.id,
                                            marketName: mw.name,
                                            marketKind: 'MATCH_WINNER',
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
                                        <span className="text-[10px] font-semibold opacity-75 mt-0.5">
                                          LAY
                                        </span>
                                      </button>
                                    </div>
                                  )}
                                </div>
                              );
                            })}

                            {/* Compact Secondary Links to Toss Winner & Innings Fancy */}
                            <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                              <span>
                                Toss Winner · {match.tossWinner.teamA.backRatio.toFixed(2)} /{' '}
                                {match.tossWinner.teamB.backRatio.toFixed(2)}
                              </span>
                              <button
                                type="button"
                                onClick={() => onOpenMatch(match.id)}
                                className="font-semibold text-[#1B4D89] hover:text-[#143A68]"
                              >
                                Toss & Both Innings Fancy ({match.firstInningsSessions.length + match.secondInningsSessions.length})
                              </button>
                            </div>
                          </div>
                        ) : (
                          /* FANCY TAB: Quick Preview of Active Innings Fancy Sessions + Full View */
                          <div className="space-y-2">
                            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500 px-1">
                              <span>
                                {match.currentInnings === 1 ? 'First Innings' : 'Second Innings'} Fancy Preview
                              </span>
                              <div className="grid grid-cols-2 gap-1.5 w-36 text-center">
                                <span className="text-[#B83254]">NO</span>
                                <span className="text-[#1667B8]">YES</span>
                              </div>
                            </div>

                            {activeInningsSessions.map((session) => {
                              const locked =
                                match.locked || session.status !== 'OPEN' || session.result !== 'PENDING';
                              return (
                                <div
                                  key={session.id}
                                  className="flex items-center justify-between gap-2 py-1"
                                >
                                  <div className="min-w-0">
                                    <div className="text-sm font-semibold text-[#111827] truncate">
                                      {session.sessionName}
                                    </div>
                                    <div className="text-xs text-slate-500 tabular-nums">
                                      Line {session.sessionValue} · Score {session.currentScore} · {session.result}
                                    </div>
                                  </div>

                                  {locked ? (
                                    <div className="w-36 h-11 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center gap-1 text-xs font-semibold text-slate-500 shrink-0">
                                      <Lock className="w-3.5 h-3.5" />
                                      <span>{session.result !== 'PENDING' ? session.result : session.status}</span>
                                    </div>
                                  ) : (
                                    <div className="grid grid-cols-2 gap-1.5 w-36 shrink-0">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          onSelectBet({
                                            matchId: match.id,
                                            matchName: `${match.teamAName} vs ${match.teamBName}`,
                                            marketId: session.id,
                                            marketName: `${session.innings === 1 ? '1st Innings' : '2nd Innings'} - ${session.sessionName}`,
                                            marketKind: session.innings === 1 ? 'FANCY_FIRST' : 'FANCY_SECOND',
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
                                        onClick={() =>
                                          onSelectBet({
                                            matchId: match.id,
                                            matchName: `${match.teamAName} vs ${match.teamBName}`,
                                            marketId: session.id,
                                            marketName: `${session.innings === 1 ? '1st Innings' : '2nd Innings'} - ${session.sessionName}`,
                                            marketKind: session.innings === 1 ? 'FANCY_FIRST' : 'FANCY_SECOND',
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

                            <div className="pt-2 border-t border-slate-100 flex justify-end">
                              <button
                                type="button"
                                onClick={() => onOpenMatch(match.id)}
                                className="text-xs font-semibold text-[#1B4D89] hover:text-[#143A68]"
                              >
                                View All 1st & 2nd Innings Sessions
                              </button>
                            </div>
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          );
        })
      )}
    </div>
  );
}
