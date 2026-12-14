import React, { useEffect, useState } from 'react';
import { Lock, Plus, Trash2, Unlock } from 'lucide-react';
import { apiRequest, createIdempotencyKey } from '../../lib/api';
import type {
  ExchangeMarket,
  FancySession,
  InningsNumber,
  League,
  MatchCategory,
  MatchStatus,
  MatchWithMarkets,
  OverMilestone,
  ResultStatus,
} from '../../shared/types';

export interface AdminMatchSectionProps {
  section:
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
    | 'result-management';
  leagues: League[];
  matches: MatchWithMarkets[];
  onRefresh: () => Promise<void>;
  onFeedback: (msg: string, isError?: boolean) => void;
}

const CATEGORIES: MatchCategory[] = [
  'In-Play',
  'Today',
  'Early',
  'Champion',
  'Other Competitions',
];

const STATUSES: MatchStatus[] = ['ACTIVE', 'INACTIVE', 'COMPLETED'];

function MatchSelectorBar({
  matches,
  selectedMatchId,
  onChange,
}: {
  matches: MatchWithMarkets[];
  selectedMatchId: string;
  onChange: (id: string) => void;
}) {
  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
      <div>
        <div className="text-xs font-semibold text-slate-500">Active Fixture Context</div>
        <div className="text-sm font-bold text-[#111827]">Select Cricket Match</div>
      </div>
      <select
        aria-label="Select Cricket Match"
        value={selectedMatchId}
        onChange={(e) => onChange(e.target.value)}
        className="h-10 px-3.5 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-[#111827] min-w-[260px] focus:outline-none focus:border-[#1B4D89]"
      >
        {matches.map((m) => (
          <option key={m.id} value={m.id}>
            {m.teamAName} vs {m.teamBName} ({m.leagueName})
          </option>
        ))}
      </select>
    </div>
  );
}

function MarketEditorCard({
  market,
  matchTitle,
  onRefresh,
  onFeedback,
}: {
  market: ExchangeMarket;
  matchTitle: string;
  onRefresh: () => Promise<void>;
  onFeedback: (msg: string, isError?: boolean) => void;
}) {
  const [aBack, setABack] = useState(String(market.teamA.backRatio));
  const [aLay, setALay] = useState(String(market.teamA.layRatio));
  const [bBack, setBBack] = useState(String(market.teamB.backRatio));
  const [bLay, setBLay] = useState(String(market.teamB.layRatio));
  const [aStatus, setAStatus] = useState<'ACTIVE' | 'SUSPENDED'>(market.teamA.status);
  const [bStatus, setBStatus] = useState<'ACTIVE' | 'SUSPENDED'>(market.teamB.status);
  const [locked, setLocked] = useState(market.locked);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setABack(String(market.teamA.backRatio));
    setALay(String(market.teamA.layRatio));
    setBBack(String(market.teamB.backRatio));
    setBLay(String(market.teamB.layRatio));
    setAStatus(market.teamA.status);
    setBStatus(market.teamB.status);
    setLocked(market.locked);
  }, [market]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiRequest(`/api/admin/markets/${market.id}`, {
        method: 'PATCH',
        body: {
          teamABackRatio: Number(aBack),
          teamALayRatio: Number(aLay),
          teamBBackRatio: Number(bBack),
          teamBLayRatio: Number(bLay),
          teamAStatus: aStatus,
          teamBStatus: bStatus,
          locked,
        },
      });
      await onRefresh();
      onFeedback(`${market.name} updated for ${matchTitle}.`);
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Failed to update market.', true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={handleSave}
      className="bg-white rounded-2xl border border-slate-200 overflow-hidden"
    >
      <div className="px-4 py-3 bg-[#0B1C33] text-white flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold">
            {market.name} — {matchTitle}
          </h3>
          <p className="text-[11px] text-slate-300">
            Status: {market.status} · Accepted user ratios are permanently preserved.
          </p>
        </div>

        <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
          <input
            type="checkbox"
            checked={locked}
            onChange={(e) => setLocked(e.target.checked)}
            className="w-4 h-4 rounded"
          />
          <span>Lock Market</span>
        </label>
      </div>

      <div className="p-4 grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Team A Controls */}
        <div className="p-3.5 rounded-xl bg-[#F8FAFC] border border-slate-200 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-bold text-[#111827]">{market.teamA.teamName}</span>
            <select
              aria-label={`${market.teamA.teamName} Selection Status`}
              value={aStatus}
              onChange={(e) => setAStatus(e.target.value as 'ACTIVE' | 'SUSPENDED')}
              className="h-8 px-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold"
            >
              <option value="ACTIVE">ACTIVE</option>
              <option value="SUSPENDED">SUSPENDED</option>
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-xs font-semibold text-[#1667B8] mb-1">
                BACK Ratio
              </label>
              <input
                type="number"
                step="0.01"
                min="1.01"
                value={aBack}
                onChange={(e) => setABack(e.target.value)}
                className="w-full h-10 px-3 rounded-lg bg-[#B8DDFB]/40 border border-[#1B4D89]/40 font-mono font-bold text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#B83254] mb-1">
                LAY Ratio
              </label>
              <input
                type="number"
                step="0.01"
                min="1.01"
                value={aLay}
                onChange={(e) => setALay(e.target.value)}
                className="w-full h-10 px-3 rounded-lg bg-[#FAA9BA]/40 border border-pink-300 font-mono font-bold text-sm tabular-nums"
              />
            </div>
          </div>
        </div>

        {/* Team B Controls */}
        <div className="p-3.5 rounded-xl bg-[#F8FAFC] border border-slate-200 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-bold text-[#111827]">{market.teamB.teamName}</span>
            <select
              aria-label={`${market.teamB.teamName} Selection Status`}
              value={bStatus}
              onChange={(e) => setBStatus(e.target.value as 'ACTIVE' | 'SUSPENDED')}
              className="h-8 px-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold"
            >
              <option value="ACTIVE">ACTIVE</option>
              <option value="SUSPENDED">SUSPENDED</option>
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-xs font-semibold text-[#1667B8] mb-1">
                BACK Ratio
              </label>
              <input
                type="number"
                step="0.01"
                min="1.01"
                value={bBack}
                onChange={(e) => setBBack(e.target.value)}
                className="w-full h-10 px-3 rounded-lg bg-[#B8DDFB]/40 border border-[#1B4D89]/40 font-mono font-bold text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#B83254] mb-1">
                LAY Ratio
              </label>
              <input
                type="number"
                step="0.01"
                min="1.01"
                value={bLay}
                onChange={(e) => setBLay(e.target.value)}
                className="w-full h-10 px-3 rounded-lg bg-[#FAA9BA]/40 border border-pink-300 font-mono font-bold text-sm tabular-nums"
              />
            </div>
          </div>
        </div>
      </div>

      <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex justify-end">
        <button
          type="submit"
          disabled={saving}
          className="h-10 px-5 rounded-xl bg-[#0B8A4E] hover:bg-[#097240] disabled:opacity-60 text-white text-xs font-semibold"
        >
          {saving ? 'Saving...' : `Save ${market.name} Ratios`}
        </button>
      </div>
    </form>
  );
}

function FancySessionRowEditor({
  session,
  onRefresh,
  onFeedback,
}: {
  session: FancySession;
  onRefresh: () => Promise<void>;
  onFeedback: (msg: string, isError?: boolean) => void;
}) {
  const [name, setName] = useState(session.sessionName);
  const [sessionValue, setSessionValue] = useState(String(session.sessionValue));
  const [noValue, setNoValue] = useState(String(session.noValue));
  const [yesValue, setYesValue] = useState(String(session.yesValue));
  const [noRatio, setNoRatio] = useState(String(session.noRatio));
  const [yesRatio, setYesRatio] = useState(String(session.yesRatio));
  const [status, setStatus] = useState(session.status);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setName(session.sessionName);
    setSessionValue(String(session.sessionValue));
    setNoValue(String(session.noValue));
    setYesValue(String(session.yesValue));
    setNoRatio(String(session.noRatio));
    setYesRatio(String(session.yesRatio));
    setStatus(session.status);
  }, [session]);

  const handleSave = async () => {
    setSaving(true);
    try {
      await apiRequest(`/api/admin/sessions/${session.id}`, {
        method: 'PATCH',
        body: {
          sessionName: name,
          sessionValue: Number(sessionValue),
          noValue: Number(noValue),
          yesValue: Number(yesValue),
          noRatio: Number(noRatio),
          yesRatio: Number(yesRatio),
          status,
        },
      });
      await onRefresh();
      onFeedback(`Updated ${name}.`);
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Failed to update session.', true);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    try {
      await apiRequest(`/api/admin/sessions/${session.id}`, { method: 'DELETE' });
      await onRefresh();
      onFeedback(`Removed session ${session.sessionName}.`);
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Failed to delete session.', true);
    }
  };

  return (
    <div className="p-3.5 rounded-xl bg-white border border-slate-200 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 flex-1 min-w-[200px]">
          <input
            aria-label="Session Name"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="flex-1 h-9 px-2.5 rounded-lg border border-slate-300 text-sm font-semibold text-[#111827]"
          />
          <span className="text-xs font-mono text-slate-500 whitespace-nowrap">
            Inn {session.innings} · {session.overMilestone}Ov · {session.result}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <select
            aria-label="Session Status"
            value={status}
            onChange={(e) => setStatus(e.target.value as FancySession['status'])}
            className="h-9 px-2.5 rounded-lg border border-slate-300 text-xs font-semibold bg-white"
          >
            <option value="OPEN">OPEN</option>
            <option value="SUSPENDED">SUSPENDED</option>
            <option value="LOCKED">LOCKED</option>
            <option value="SETTLED">SETTLED</option>
          </select>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="h-9 px-3.5 rounded-lg bg-[#0B8A4E] hover:bg-[#097240] text-white text-xs font-semibold"
          >
            {saving ? '...' : 'Save'}
          </button>
          <button
            type="button"
            aria-label={`Delete ${session.sessionName}`}
            onClick={handleDelete}
            className="h-9 w-9 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 flex items-center justify-center"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
        <div>
          <label className="block text-slate-500 mb-1">Line Value</label>
          <input
            type="number"
            value={sessionValue}
            onChange={(e) => setSessionValue(e.target.value)}
            className="w-full h-9 px-2.5 rounded-lg border border-slate-300 font-mono font-bold tabular-nums"
          />
        </div>
        <div>
          <label className="block text-[#B83254] font-semibold mb-1">NO Line</label>
          <input
            type="number"
            value={noValue}
            onChange={(e) => setNoValue(e.target.value)}
            className="w-full h-9 px-2.5 rounded-lg bg-[#FAA9BA]/35 border border-pink-300 font-mono font-bold tabular-nums"
          />
        </div>
        <div>
          <label className="block text-[#B83254] font-semibold mb-1">NO Ratio</label>
          <input
            type="number"
            value={noRatio}
            onChange={(e) => setNoRatio(e.target.value)}
            className="w-full h-9 px-2.5 rounded-lg bg-[#FAA9BA]/35 border border-pink-300 font-mono font-bold tabular-nums"
          />
        </div>
        <div>
          <label className="block text-[#1667B8] font-semibold mb-1">YES Line</label>
          <input
            type="number"
            value={yesValue}
            onChange={(e) => setYesValue(e.target.value)}
            className="w-full h-9 px-2.5 rounded-lg bg-[#B8DDFB]/35 border border-[#1B4D89]/40 font-mono font-bold tabular-nums"
          />
        </div>
        <div>
          <label className="block text-[#1667B8] font-semibold mb-1">YES Ratio</label>
          <input
            type="number"
            value={yesRatio}
            onChange={(e) => setYesRatio(e.target.value)}
            className="w-full h-9 px-2.5 rounded-lg bg-[#B8DDFB]/35 border border-[#1B4D89]/40 font-mono font-bold tabular-nums"
          />
        </div>
      </div>
    </div>
  );
}

export function AdminMatchMarketsSections({
  section,
  leagues,
  matches,
  onRefresh,
  onFeedback,
}: AdminMatchSectionProps) {
  const [selectedMatchId, setSelectedMatchId] = useState(matches[0]?.id || '');

  useEffect(() => {
    if (!matches.some((m) => m.id === selectedMatchId) && matches.length > 0) {
      setSelectedMatchId(matches[0].id);
    }
  }, [matches, selectedMatchId]);

  const activeMatch = matches.find((m) => m.id === selectedMatchId) || matches[0];

  // Add Match Form state
  const [newLeague, setNewLeague] = useState(leagues[0]?.name || 'International Cricket');
  const [newTeamA, setNewTeamA] = useState('');
  const [newTeamB, setNewTeamB] = useState('');
  const [newDisplayA, setNewDisplayA] = useState('');
  const [newDisplayB, setNewDisplayB] = useState('');
  const [newCategory, setNewCategory] = useState<MatchCategory>('In-Play');
  const [newStatus, setNewStatus] = useState<MatchStatus>('ACTIVE');

  // Edit Match / Score Form state synced to activeMatch
  const [editLeague, setEditLeague] = useState('');
  const [editTeamA, setEditTeamA] = useState('');
  const [editTeamB, setEditTeamB] = useState('');
  const [editDisplayA, setEditDisplayA] = useState('');
  const [editDisplayB, setEditDisplayB] = useState('');
  const [editCategory, setEditCategory] = useState<MatchCategory>('In-Play');
  const [editStatus, setEditStatus] = useState<MatchStatus>('ACTIVE');

  const [scoreA, setScoreA] = useState('0');
  const [wktsA, setWktsA] = useState('0');
  const [scoreB, setScoreB] = useState('0');
  const [wktsB, setWktsB] = useState('0');
  const [currInnings, setCurrInnings] = useState<InningsNumber>(1);
  const [currOver, setCurrOver] = useState('0.0');

  // Add Custom Fancy Session state
  const [customSessionName, setCustomSessionName] = useState('');
  const [customSessionOver, setCustomSessionOver] = useState<OverMilestone>(6);
  const [customSessionVal, setCustomSessionVal] = useState('50');
  const [customYesRatio, setCustomYesRatio] = useState('100');
  const [customNoRatio, setCustomNoRatio] = useState('100');

  useEffect(() => {
    if (!activeMatch) return;
    setEditLeague(activeMatch.leagueName);
    setEditTeamA(activeMatch.teamAName);
    setEditTeamB(activeMatch.teamBName);
    setEditDisplayA(activeMatch.teamADisplay);
    setEditDisplayB(activeMatch.teamBDisplay);
    setEditCategory(activeMatch.category);
    setEditStatus(activeMatch.status);
    setScoreA(String(activeMatch.teamAScore));
    setWktsA(String(activeMatch.teamAWickets));
    setScoreB(String(activeMatch.teamBScore));
    setWktsB(String(activeMatch.teamBWickets));
    setCurrInnings(activeMatch.currentInnings);
    setCurrOver(activeMatch.currentOver);
  }, [activeMatch]);

  const handleAddMatch = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/admin/matches', {
        method: 'POST',
        body: {
          leagueName: newLeague,
          teamAName: newTeamA,
          teamBName: newTeamB,
          teamADisplay: newDisplayA,
          teamBDisplay: newDisplayB,
          category: newCategory,
          status: newStatus,
        },
      });
      setNewTeamA('');
      setNewTeamB('');
      setNewDisplayA('');
      setNewDisplayB('');
      await onRefresh();
      onFeedback('Cricket match added with Match Winner, Toss Winner, and 1st & 2nd Innings Fancy Sessions.');
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Failed to add match.', true);
    }
  };

  const handleUpdateMatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeMatch) return;
    try {
      await apiRequest(`/api/admin/matches/${activeMatch.id}`, {
        method: 'PATCH',
        body: {
          leagueName: editLeague,
          teamAName: editTeamA,
          teamBName: editTeamB,
          teamADisplay: editDisplayA,
          teamBDisplay: editDisplayB,
          category: editCategory,
          status: editStatus,
        },
      });
      await onRefresh();
      onFeedback('Match details updated and reflected immediately in User Panel.');
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Failed to update match.', true);
    }
  };

  const handleUpdateScore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeMatch) return;
    try {
      await apiRequest(`/api/admin/matches/${activeMatch.id}`, {
        method: 'PATCH',
        body: {
          teamAScore: Number(scoreA),
          teamAWickets: Number(wktsA),
          teamBScore: Number(scoreB),
          teamBWickets: Number(wktsB),
          currentInnings: currInnings,
          currentOver: currOver,
          status: editStatus,
        },
      });
      await onRefresh();
      onFeedback('Live cricket score, wickets, overs, and innings updated.');
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Failed to update score.', true);
    }
  };

  const handleToggleLock = async (match: MatchWithMarkets) => {
    try {
      await apiRequest(`/api/admin/matches/${match.id}`, {
        method: 'PATCH',
        body: { locked: !match.locked },
      });
      await onRefresh();
      onFeedback(`${match.teamAName} vs ${match.teamBName} markets ${match.locked ? 'unlocked' : 'locked'}.`);
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Unable to toggle lock.', true);
    }
  };

  const handleToggleActive = async (match: MatchWithMarkets) => {
    const nextStatus: MatchStatus = match.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    try {
      await apiRequest(`/api/admin/matches/${match.id}`, {
        method: 'PATCH',
        body: { status: nextStatus },
      });
      await onRefresh();
      onFeedback(`Match status changed to ${nextStatus}.`);
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Unable to update status.', true);
    }
  };

  const handleDeleteMatch = async (match: MatchWithMarkets) => {
    try {
      await apiRequest(`/api/admin/matches/${match.id}`, { method: 'DELETE' });
      await onRefresh();
      onFeedback(`Deleted ${match.teamAName} vs ${match.teamBName}.`);
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Unable to delete match.', true);
    }
  };

  const handleAddSession = async (innings: InningsNumber) => {
    if (!activeMatch || !customSessionName.trim()) {
      onFeedback('Enter a Session Name first.', true);
      return;
    }
    try {
      await apiRequest(`/api/admin/matches/${activeMatch.id}/sessions`, {
        method: 'POST',
        body: {
          innings,
          overMilestone: customSessionOver,
          sessionName: customSessionName.trim(),
          sessionValue: Number(customSessionVal),
          yesRatio: Number(customYesRatio),
          noRatio: Number(customNoRatio),
        },
      });
      setCustomSessionName('');
      await onRefresh();
      onFeedback(`Added ${innings === 1 ? 'First' : 'Second'} Innings Fancy Session.`);
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Failed to add session.', true);
    }
  };

  const handlePublishMarketResult = async (
    marketId: string,
    teamAResult: ResultStatus,
    teamBResult: ResultStatus
  ) => {
    try {
      const res = await apiRequest<{ settledCount: number; totalPayout: number }>(
        `/api/admin/results/market/${marketId}`,
        {
          method: 'POST',
          body: {
            teamAResult,
            teamBResult,
            idempotencyKey: createIdempotencyKey('res-mk'),
          },
        }
      );
      await onRefresh();
      onFeedback(
        `Result published. Auto-settled ${res.settledCount} bet(s), credited ₹${res.totalPayout.toLocaleString('en-IN')}.`
      );
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Failed to publish result.', true);
    }
  };

  const handlePublishSessionResult = async (sessionId: string, result: ResultStatus) => {
    try {
      const res = await apiRequest<{ settledCount: number; totalPayout: number }>(
        `/api/admin/results/session/${sessionId}`,
        {
          method: 'POST',
          body: {
            result,
            idempotencyKey: createIdempotencyKey('res-fs'),
          },
        }
      );
      await onRefresh();
      onFeedback(
        `Session result set to ${result}. Auto-settled ${res.settledCount} bet(s), credited ₹${res.totalPayout.toLocaleString('en-IN')}.`
      );
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Failed to settle session.', true);
    }
  };

  // 1. ADD MATCH
  if (section === 'add-match') {
    return (
      <form
        onSubmit={handleAddMatch}
        className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4 max-w-2xl"
      >
        <div>
          <h2 className="text-lg font-bold text-[#111827]">Add New Cricket Match</h2>
          <p className="text-xs text-slate-600 mt-0.5">
            Automatically initializes Match Winner, Toss Winner, and 1st & 2nd Innings Fancy Sessions (1st, 6th, 10th, 15th, 20th Over). Team logos are not required.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="sm:col-span-2">
            <label htmlFor="add-league" className="block text-sm font-medium text-[#111827] mb-1">
              League Name
            </label>
            <input
              id="add-league"
              list="mega-leagues-list"
              value={newLeague}
              onChange={(e) => setNewLeague(e.target.value)}
              placeholder="e.g., International Cricket, T20 Leagues..."
              className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm"
            />
            <datalist id="mega-leagues-list">
              {leagues.map((lg) => (
                <option key={lg.id} value={lg.name} />
              ))}
            </datalist>
          </div>

          <div>
            <label htmlFor="add-team-a" className="block text-sm font-medium text-[#111827] mb-1">
              Team A Name
            </label>
            <input
              id="add-team-a"
              type="text"
              required
              value={newTeamA}
              onChange={(e) => setNewTeamA(e.target.value)}
              placeholder="e.g., India"
              className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm"
            />
          </div>

          <div>
            <label htmlFor="add-team-b" className="block text-sm font-medium text-[#111827] mb-1">
              Team B Name
            </label>
            <input
              id="add-team-b"
              type="text"
              required
              value={newTeamB}
              onChange={(e) => setNewTeamB(e.target.value)}
              placeholder="e.g., Sri Lanka"
              className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm"
            />
          </div>

          <div>
            <label htmlFor="add-disp-a" className="block text-sm font-medium text-[#111827] mb-1">
              Team A Text Display
            </label>
            <input
              id="add-disp-a"
              type="text"
              value={newDisplayA}
              onChange={(e) => setNewDisplayA(e.target.value)}
              placeholder="e.g., IND"
              className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm"
            />
          </div>

          <div>
            <label htmlFor="add-disp-b" className="block text-sm font-medium text-[#111827] mb-1">
              Team B Text Display
            </label>
            <input
              id="add-disp-b"
              type="text"
              value={newDisplayB}
              onChange={(e) => setNewDisplayB(e.target.value)}
              placeholder="e.g., SL"
              className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm"
            />
          </div>

          <div>
            <label htmlFor="add-category" className="block text-sm font-medium text-[#111827] mb-1">
              Match Category
            </label>
            <select
              id="add-category"
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value as MatchCategory)}
              className="w-full h-11 px-3.5 rounded-xl border border-slate-300 bg-white text-sm"
            >
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="add-status" className="block text-sm font-medium text-[#111827] mb-1">
              Match Status
            </label>
            <select
              id="add-status"
              value={newStatus}
              onChange={(e) => setNewStatus(e.target.value as MatchStatus)}
              className="w-full h-11 px-3.5 rounded-xl border border-slate-300 bg-white text-sm"
            >
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
        </div>

        <button
          type="submit"
          className="h-11 px-6 rounded-xl bg-[#0B8A4E] hover:bg-[#097240] text-white text-sm font-semibold inline-flex items-center gap-2"
        >
          <Plus className="w-4 h-4" />
          Create Cricket Match
        </button>
      </form>
    );
  }

  // 2. MATCH MANAGEMENT (Activate/Deactivate, Lock/Unlock, Delete)
  if (section === 'match-management') {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="px-4 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-base font-bold text-[#111827]">All Cricket Matches</h2>
          <span className="text-xs text-slate-500 tabular-nums">{matches.length} Total</span>
        </div>
        <div className="divide-y divide-slate-100">
          {matches.map((match) => (
            <div
              key={match.id}
              className="p-4 flex flex-wrap items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <div className="text-xs text-slate-500">
                  {match.leagueName} · {match.category} · {match.status}
                </div>
                <div className="text-sm font-bold text-[#111827] mt-0.5">
                  {match.teamAName} ({match.teamADisplay}) vs {match.teamBName} ({match.teamBDisplay})
                </div>
                <div className="text-xs font-mono text-slate-600 tabular-nums mt-0.5">
                  {match.teamADisplay} {match.teamAScore}/{match.teamAWickets} · {match.teamBDisplay}{' '}
                  {match.teamBScore}/{match.teamBWickets} · Inn {match.currentInnings} ({match.currentOver} ov)
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleToggleActive(match)}
                  className={`h-9 px-3 rounded-lg text-xs font-semibold border ${
                    match.status === 'ACTIVE'
                      ? 'border-amber-300 text-amber-800 bg-amber-50'
                      : 'border-emerald-300 text-emerald-800 bg-emerald-50'
                  }`}
                >
                  {match.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
                </button>
                <button
                  type="button"
                  onClick={() => handleToggleLock(match)}
                  className="h-9 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-[#111827] inline-flex items-center gap-1.5"
                >
                  {match.locked ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                  {match.locked ? 'Unlock Markets' : 'Lock Markets'}
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteMatch(match)}
                  className="h-9 px-3 rounded-lg border border-red-200 text-red-700 hover:bg-red-50 text-xs font-semibold inline-flex items-center gap-1"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (!activeMatch) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-500">
        No cricket matches available. Add a match first.
      </div>
    );
  }

  // 3. EDIT MATCHES
  if (section === 'edit-matches') {
    return (
      <div className="space-y-4">
        <MatchSelectorBar
          matches={matches}
          selectedMatchId={activeMatch.id}
          onChange={setSelectedMatchId}
        />
        <form
          onSubmit={handleUpdateMatch}
          className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4 max-w-2xl"
        >
          <h2 className="text-base font-bold text-[#111827]">Edit Match Details</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">League Name</label>
              <input
                type="text"
                value={editLeague}
                onChange={(e) => setEditLeague(e.target.value)}
                className="w-full h-10 px-3 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Team A Name</label>
              <input
                type="text"
                value={editTeamA}
                onChange={(e) => setEditTeamA(e.target.value)}
                className="w-full h-10 px-3 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Team B Name</label>
              <input
                type="text"
                value={editTeamB}
                onChange={(e) => setEditTeamB(e.target.value)}
                className="w-full h-10 px-3 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Team A Display</label>
              <input
                type="text"
                value={editDisplayA}
                onChange={(e) => setEditDisplayA(e.target.value)}
                className="w-full h-10 px-3 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Team B Display</label>
              <input
                type="text"
                value={editDisplayB}
                onChange={(e) => setEditDisplayB(e.target.value)}
                className="w-full h-10 px-3 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Category</label>
              <select
                value={editCategory}
                onChange={(e) => setEditCategory(e.target.value as MatchCategory)}
                className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white text-sm"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Match Status</label>
              <select
                value={editStatus}
                onChange={(e) => setEditStatus(e.target.value as MatchStatus)}
                className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white text-sm"
              >
                {STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <button
            type="submit"
            className="h-10 px-5 rounded-xl bg-[#0B8A4E] hover:bg-[#097240] text-white text-sm font-semibold"
          >
            Save Match Changes
          </button>
        </form>
      </div>
    );
  }

  // 4. SCORE MANAGEMENT
  if (section === 'score-management') {
    return (
      <div className="space-y-4">
        <MatchSelectorBar
          matches={matches}
          selectedMatchId={activeMatch.id}
          onChange={setSelectedMatchId}
        />
        <form
          onSubmit={handleUpdateScore}
          className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4 max-w-2xl"
        >
          <h2 className="text-base font-bold text-[#111827]">
            Score Management — {activeMatch.teamAName} vs {activeMatch.teamBName}
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {activeMatch.teamAName} Score
              </label>
              <input
                type="number"
                min={0}
                value={scoreA}
                onChange={(e) => setScoreA(e.target.value)}
                className="w-full h-10 px-3 rounded-xl border border-slate-300 font-mono font-bold tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {activeMatch.teamAName} Wickets
              </label>
              <input
                type="number"
                min={0}
                max={10}
                value={wktsA}
                onChange={(e) => setWktsA(e.target.value)}
                className="w-full h-10 px-3 rounded-xl border border-slate-300 font-mono font-bold tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Current Innings
              </label>
              <select
                value={currInnings}
                onChange={(e) => setCurrInnings(Number(e.target.value) as InningsNumber)}
                className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white text-sm font-semibold"
              >
                <option value={1}>1st Innings</option>
                <option value={2}>2nd Innings</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {activeMatch.teamBName} Score
              </label>
              <input
                type="number"
                min={0}
                value={scoreB}
                onChange={(e) => setScoreB(e.target.value)}
                className="w-full h-10 px-3 rounded-xl border border-slate-300 font-mono font-bold tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {activeMatch.teamBName} Wickets
              </label>
              <input
                type="number"
                min={0}
                max={10}
                value={wktsB}
                onChange={(e) => setWktsB(e.target.value)}
                className="w-full h-10 px-3 rounded-xl border border-slate-300 font-mono font-bold tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Current Over
              </label>
              <input
                type="text"
                value={currOver}
                onChange={(e) => setCurrOver(e.target.value)}
                placeholder="e.g., 14.3"
                className="w-full h-10 px-3 rounded-xl border border-slate-300 font-mono font-bold tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Match Status
              </label>
              <select
                value={editStatus}
                onChange={(e) => setEditStatus(e.target.value as MatchStatus)}
                className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white text-sm font-semibold"
              >
                {STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <button
            type="submit"
            className="h-10 px-5 rounded-xl bg-[#0B8A4E] hover:bg-[#097240] text-white text-sm font-semibold"
          >
            Publish Live Score Update
          </button>
        </form>
      </div>
    );
  }

  // 5. MATCH WINNER
  if (section === 'match-winner') {
    return (
      <div className="space-y-4">
        <MatchSelectorBar
          matches={matches}
          selectedMatchId={activeMatch.id}
          onChange={setSelectedMatchId}
        />
        <MarketEditorCard
          market={activeMatch.matchWinner}
          matchTitle={`${activeMatch.teamAName} vs ${activeMatch.teamBName}`}
          onRefresh={onRefresh}
          onFeedback={onFeedback}
        />
      </div>
    );
  }

  // 6. TOSS WINNER
  if (section === 'toss-winner') {
    return (
      <div className="space-y-4">
        <MatchSelectorBar
          matches={matches}
          selectedMatchId={activeMatch.id}
          onChange={setSelectedMatchId}
        />
        <MarketEditorCard
          market={activeMatch.tossWinner}
          matchTitle={`${activeMatch.teamAName} vs ${activeMatch.teamBName}`}
          onRefresh={onRefresh}
          onFeedback={onFeedback}
        />
      </div>
    );
  }

  // 7, 8, 9. FANCY SESSIONS / FIRST INNINGS / SECOND INNINGS
  if (
    section === 'fancy-sessions' ||
    section === 'first-innings' ||
    section === 'second-innings'
  ) {
    const showFirst = section === 'fancy-sessions' || section === 'first-innings';
    const showSecond = section === 'fancy-sessions' || section === 'second-innings';
    const defaultAddInnings: InningsNumber = section === 'second-innings' ? 2 : 1;

    return (
      <div className="space-y-4">
        <MatchSelectorBar
          matches={matches}
          selectedMatchId={activeMatch.id}
          onChange={setSelectedMatchId}
        />

        {/* Quick Add Custom Fancy Session */}
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
          <h3 className="text-sm font-bold text-[#111827]">
            Add Custom {defaultAddInnings === 1 ? 'First Innings' : 'Second Innings'} Fancy Session
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-5 gap-2.5">
            <input
              type="text"
              value={customSessionName}
              onChange={(e) => setCustomSessionName(e.target.value)}
              placeholder="Session name (e.g., 12th Over Runs)"
              className="sm:col-span-2 h-10 px-3 rounded-xl border border-slate-300 text-sm"
            />
            <select
              value={customSessionOver}
              onChange={(e) => setCustomSessionOver(Number(e.target.value) as OverMilestone)}
              className="h-10 px-2.5 rounded-xl border border-slate-300 bg-white text-sm"
            >
              <option value={1}>1st Over</option>
              <option value={6}>6th Over</option>
              <option value={10}>10th Over</option>
              <option value={15}>15th Over</option>
              <option value={20}>20th Over</option>
            </select>
            <input
              type="number"
              value={customSessionVal}
              onChange={(e) => setCustomSessionVal(e.target.value)}
              placeholder="Line Value"
              className="h-10 px-3 rounded-xl border border-slate-300 font-mono text-sm tabular-nums"
            />
            <button
              type="button"
              onClick={() => handleAddSession(defaultAddInnings)}
              className="h-10 px-4 rounded-xl bg-[#0B8A4E] hover:bg-[#097240] text-white text-xs font-semibold"
            >
              Add Session
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
            <div>
              <label className="text-slate-500">Default YES Ratio</label>
              <input
                type="number"
                value={customYesRatio}
                onChange={(e) => setCustomYesRatio(e.target.value)}
                className="w-full mt-1 h-9 px-2.5 rounded-lg border border-slate-300 font-mono"
              />
            </div>
            <div>
              <label className="text-slate-500">Default NO Ratio</label>
              <input
                type="number"
                value={customNoRatio}
                onChange={(e) => setCustomNoRatio(e.target.value)}
                className="w-full mt-1 h-9 px-2.5 rounded-lg border border-slate-300 font-mono"
              />
            </div>
          </div>
        </div>

        {showFirst && (
          <div className="space-y-2.5">
            <h3 className="text-sm font-bold text-[#0B1C33] px-1">
              First Innings Fancy Sessions ({activeMatch.teamAName}) — Strictly Separate
            </h3>
            {activeMatch.firstInningsSessions.map((s) => (
              <FancySessionRowEditor
                key={s.id}
                session={s}
                onRefresh={onRefresh}
                onFeedback={onFeedback}
              />
            ))}
          </div>
        )}

        {showSecond && (
          <div className="space-y-2.5">
            <h3 className="text-sm font-bold text-[#0B1C33] px-1">
              Second Innings Fancy Sessions ({activeMatch.teamBName}) — Strictly Separate
            </h3>
            {activeMatch.secondInningsSessions.map((s) => (
              <FancySessionRowEditor
                key={s.id}
                session={s}
                onRefresh={onRefresh}
                onFeedback={onFeedback}
              />
            ))}
          </div>
        )}
      </div>
    );
  }

  // 10. RATIO MANAGEMENT (Dedicated Unified Hub)
  if (section === 'ratio-management') {
    return (
      <div className="space-y-4">
        <MatchSelectorBar
          matches={matches}
          selectedMatchId={activeMatch.id}
          onChange={setSelectedMatchId}
        />
        <div className="rounded-xl bg-[#EDF3FA] border border-[#C6D8EC] px-4 py-2.5 text-xs text-[#0B1C33]">
          All ratio updates reflect immediately in the User Panel. Previously accepted bet ratios are permanently preserved in My Bets.
        </div>
        <MarketEditorCard
          market={activeMatch.matchWinner}
          matchTitle={`${activeMatch.teamAName} vs ${activeMatch.teamBName}`}
          onRefresh={onRefresh}
          onFeedback={onFeedback}
        />
        <MarketEditorCard
          market={activeMatch.tossWinner}
          matchTitle={`${activeMatch.teamAName} vs ${activeMatch.teamBName}`}
          onRefresh={onRefresh}
          onFeedback={onFeedback}
        />
        <div className="space-y-2.5">
          <h3 className="text-sm font-bold text-[#0B1C33]">First Innings Fancy Ratios</h3>
          {activeMatch.firstInningsSessions.map((s) => (
            <FancySessionRowEditor
              key={s.id}
              session={s}
              onRefresh={onRefresh}
              onFeedback={onFeedback}
            />
          ))}
        </div>
        <div className="space-y-2.5">
          <h3 className="text-sm font-bold text-[#0B1C33]">Second Innings Fancy Ratios</h3>
          {activeMatch.secondInningsSessions.map((s) => (
            <FancySessionRowEditor
              key={s.id}
              session={s}
              onRefresh={onRefresh}
              onFeedback={onFeedback}
            />
          ))}
        </div>
      </div>
    );
  }

  // 11. RESULT MANAGEMENT (Independent PASS / FAIL / PENDING + Automatic Settlement)
  return (
    <div className="space-y-4">
      <MatchSelectorBar
        matches={matches}
        selectedMatchId={activeMatch.id}
        onChange={setSelectedMatchId}
      />

      {/* Match Winner & Toss Winner Result Controls */}
      {[activeMatch.matchWinner, activeMatch.tossWinner].map((market) => (
        <section
          key={market.id}
          className="bg-white rounded-2xl border border-slate-200 overflow-hidden"
        >
          <div className="px-4 py-3 bg-[#0B1C33] text-white flex items-center justify-between">
            <h3 className="text-sm font-bold">
              {market.name} Result — {activeMatch.teamAName} vs {activeMatch.teamBName}
            </h3>
            <span className="text-xs text-slate-300">Current: {market.result}</span>
          </div>

          <div className="p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="text-sm space-y-1">
              <div>
                <span className="font-semibold">{market.teamA.teamName}:</span>{' '}
                <span className="font-mono font-bold">{market.teamA.result}</span>
              </div>
              <div>
                <span className="font-semibold">{market.teamB.teamName}:</span>{' '}
                <span className="font-mono font-bold">{market.teamB.result}</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handlePublishMarketResult(market.id, 'PASS', 'FAIL')}
                className="h-9 px-3.5 rounded-lg bg-[#0B8A4E] hover:bg-[#097240] text-white text-xs font-semibold"
              >
                {market.teamA.teamName} PASS
              </button>
              <button
                type="button"
                onClick={() => handlePublishMarketResult(market.id, 'FAIL', 'PASS')}
                className="h-9 px-3.5 rounded-lg bg-[#1B4D89] hover:bg-[#143A68] text-white text-xs font-semibold"
              >
                {market.teamB.teamName} PASS
              </button>
              <button
                type="button"
                onClick={() => handlePublishMarketResult(market.id, 'FAIL', 'FAIL')}
                className="h-9 px-3.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold"
              >
                Both FAIL
              </button>
              <button
                type="button"
                onClick={() => handlePublishMarketResult(market.id, 'PENDING', 'PENDING')}
                className="h-9 px-3.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700"
              >
                Reset PENDING
              </button>
            </div>
          </div>
        </section>
      ))}

      {/* Independent Fancy Session Results: First Innings & Second Innings */}
      {[
        { title: 'First Innings Fancy Results', sessions: activeMatch.firstInningsSessions },
        { title: 'Second Innings Fancy Results', sessions: activeMatch.secondInningsSessions },
      ].map(({ title, sessions }) => (
        <section
          key={title}
          className="bg-white rounded-2xl border border-slate-200 overflow-hidden"
        >
          <div className="px-4 py-3 bg-[#0B8A4E] text-white">
            <h3 className="text-sm font-bold">{title}</h3>
          </div>
          <div className="divide-y divide-slate-100">
            {sessions.map((session) => (
              <div
                key={session.id}
                className="px-4 py-3 flex flex-wrap items-center justify-between gap-3"
              >
                <div>
                  <div className="text-sm font-bold text-[#111827]">{session.sessionName}</div>
                  <div className="text-xs text-slate-500 tabular-nums">
                    Line {session.sessionValue} · Current Result:{' '}
                    <span className="font-bold text-[#111827]">{session.result}</span>
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  {(['PASS', 'FAIL', 'PENDING'] as ResultStatus[]).map((statusOption) => (
                    <button
                      key={statusOption}
                      type="button"
                      onClick={() => handlePublishSessionResult(session.id, statusOption)}
                      className={`h-9 px-3 rounded-lg text-xs font-semibold transition-colors ${
                        session.result === statusOption
                          ? statusOption === 'PASS'
                            ? 'bg-[#0B8A4E] text-white'
                            : statusOption === 'FAIL'
                              ? 'bg-red-600 text-white'
                              : 'bg-[#0B1C33] text-white'
                          : 'bg-[#F3F5F8] text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      {statusOption}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
