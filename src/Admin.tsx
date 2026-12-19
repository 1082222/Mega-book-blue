import React from 'react';
import { del, errorMessage, get, patch, post, put } from './api';
import type {
ActivityEntry, AdminDashboard, AdminUserDetail, Market, Match, ResetRequest,
Selection, Settings, ToastKind, Transaction, User, Withdrawal,
} from './types';
import {
COLORS, EmptyState, ErrorState, Field, Icon, LoadingBlock, Logo, Spinner,
StatusChip, fmtDate, inr, normalizeBet, pts, type ConfirmState,
} from './ui';

interface AdminProps {
  user: User;
  settings: Settings;
  toast: (msg: string, kind?: ToastKind) => void;
  askConfirm: (state: ConfirmState) => void;
  matchesTick: number;
  onPreview: () => void;
  onLogout: () => void;
  refreshSettings: () => Promise<void>;
}

const SECTIONS: { id: string; label: string; icon: string }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: 'chart' },
  { id: 'users', label: 'User Management', icon: 'users' },
  { id: 'add-match', label: 'Add Match', icon: 'plus' },
  { id: 'edit-matches', label: 'Edit Matches', icon: 'edit' },
  { id: 'match-management', label: 'Match Management', icon: 'layers' },
  { id: 'score-management', label: 'Score Management', icon: 'target' },
  { id: 'match-winner', label: 'Match Winner', icon: 'trophy' },
  { id: 'toss-winner', label: 'Toss Winner', icon: 'flag' },
  { id: 'fancy-sessions', label: 'Fancy Sessions', icon: 'scale' },
  { id: 'first-innings', label: 'First Innings', icon: 'cricket' },
  { id: 'second-innings', label: 'Second Innings', icon: 'cricket' },
  { id: 'ratio-management', label: 'Ratio Management', icon: 'scale' },
  { id: 'result-management', label: 'Result Management', icon: 'check' },
  { id: 'wallet-management', label: 'Wallet Management', icon: 'wallet' },
  { id: 'withdrawal-management', label: 'Withdrawal Management', icon: 'bank' },
  { id: 'transaction-history', label: 'Transaction History', icon: 'history' },
  { id: 'activity-logs', label: 'Admin Activity Logs', icon: 'list' },
  { id: 'settings', label: 'Settings', icon: 'settings' },
];

const STANDARD_LEAGUES = [
  'Indian Premier League', 'International T20', 'ODI Series', 'Test Championship',
  'Big Bash League', 'Pakistan Super League', 'The Ashes', 'T20 World Cup',
  'County Championship', 'Ranji Trophy', 'Caribbean Premier League', 'SA20',
];
const TAG_OPTIONS = ['Today', 'Early', 'Champion', 'Other Competitions'];
const MATCH_STATUSES = ['In-Play', 'Upcoming', 'Completed'];
const MARKET_STATUSES = ['active', 'suspended', 'locked', 'settled'];
const SESSION_MILESTONES = [1, 6, 10, 15, 20];
const DEFAULT_SESSION_RUNS: Record<number, number> = {
  1: 8,
  6: 48,
  10: 78,
  15: 118,
  20: 162,
};

function SectionHeader({ title, sub }: { title: string; sub?: string }) {
  return (
    <div className="mb-4">
      <h2 className="text-xl font-black" style={{ color: COLORS.navy }}>{title}</h2>
      {sub && <p className="mt-0.5 text-sm text-slate-500">{sub}</p>}
    </div>
  );
}

function StatCard({ icon, label, value, accent }: { icon: string; label: string; value: string; accent: string }) {
  return (
    <div className="card flex items-center gap-2.5 p-3.5">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white" style={{ background: accent }}>
        <Icon name={icon} size={22} />
      </span>
      <div className="min-w-0">
        <p className="text-[10px] font-bold uppercase leading-tight tracking-wide text-slate-400">{label}</p>
        <p className="truncate text-lg font-black" style={{ color: COLORS.navy }}>{value}</p>
      </div>
    </div>
  );
}

function TagsPicker({ tags, setTags }: { tags: string[]; setTags: (t: string[]) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {TAG_OPTIONS.map((tag) => {
        const on = tags.includes(tag);
        return (
          <button key={tag} type="button" aria-pressed={on}
            className={`filter-chip ${on ? 'active' : ''}`}
            onClick={() => setTags(on ? tags.filter((t) => t !== tag) : [...tags, tag])}>
            {tag}
          </button>
        );
      })}
    </div>
  );
}

/* ---------- per-market ratio editor (Match Winner / Toss / Fancy innings) ---------- */
function MarketEditor({ market, kind, toast, onSaved }: {
  market: Market;
  kind: 'fixed' | 'fancy';
  toast: AdminProps['toast'];
  onSaved: () => void;
}) {
  const [selections, setSelections] = React.useState<Selection[]>(market.selections);
  const [status, setStatus] = React.useState<string>(market.status);
  const [runs, setRuns] = React.useState<string>(market.runsLine > 0 ? String(market.runsLine) : '');
  const [dirty, setDirty] = React.useState(false);
  const [saving, setSaving] = React.useState(false);

  React.useEffect(() => {
    if (!dirty) {
      setSelections(market.selections);
      setStatus(market.status);
      setRuns(market.runsLine > 0 ? String(market.runsLine) : '');
    }
  }, [market, dirty]);

  const setRatio = (idx: number, field: 'back' | 'lay' | 'yes' | 'no', value: string) => {
    setDirty(true);
    setSelections((prev) => prev.map((s, i) => (i === idx ? { ...s, [field]: parseFloat(value) || 0 } : s)));
  };

  const save = async () => {
    const runsLine = parseInt(runs, 10);
    if (kind === 'fancy' && (!Number.isInteger(runsLine) || runsLine < 1 || runsLine > 1000)) {
      toast('Enter session runs between 1 and 1000.', 'error');
      return;
    }
    setSaving(true);
    try {
      await patch(`/api/admin/markets/${market.id}`, {
        status,
        selections,
        ...(kind === 'fancy' ? { runsLine } : {}),
      });
      toast(
        kind === 'fancy' ? `${market.name} updated — ${runsLine} runs.` : `${market.name} updated.`,
        'success',
      );
      setDirty(false);
      onSaved();
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const ratioInput = (idx: number, field: 'back' | 'lay' | 'yes' | 'no', label: string, bg: string) => (
    <label className="flex-1">
      <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-400">{label}</span>
      <input
        className="input px-2 py-1.5 text-center font-bold" type="number" step="0.01" min="0"
        style={{ background: bg }}
        value={selections[idx]?.[field] || ''}
        onChange={(e) => setRatio(idx, field, e.target.value)}
        aria-label={`${selections[idx]?.label ?? 'Selection'} ${label} ratio`}
      />
    </label>
  );

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h4 className="flex-1 text-sm font-bold text-slate-800">
          {market.name}
          {kind === 'fancy' && market.runsLine > 0 ? (
            <span className="ml-2 font-black" style={{ color: COLORS.royal }}>{market.runsLine} Runs</span>
          ) : null}
        </h4>
        <StatusChip status={market.status} />
        <select className="input w-36 py-1.5 text-sm" value={status}
          onChange={(e) => { setStatus(e.target.value); setDirty(true); }} aria-label="Market status">
          {MARKET_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
      </div>
      <div className="space-y-2.5">
        {selections.map((sel, idx) => (
          <div key={sel.key} className="flex items-end gap-2">
            <span className="w-24 shrink-0 truncate pb-2 text-sm font-semibold text-slate-700 sm:w-40">
              {kind === 'fancy' ? `${market.milestone ?? ''} Over` : sel.label}
            </span>
            {kind === 'fancy' && (
              <label className="w-[4.6rem] shrink-0">
                <span className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-400">Runs</span>
                <input
                  className="input px-2 py-1.5 text-center font-black" type="number" step="1" min="1" max="1000"
                  inputMode="numeric" placeholder="Runs"
                  value={runs}
                  onChange={(e) => { setRuns(e.target.value); setDirty(true); }}
                  aria-label={`${market.name} session runs`}
                />
              </label>
            )}
            {ratioInput(idx, 'back', 'Back', COLORS.back)}
            {ratioInput(idx, 'lay', 'Lay', COLORS.lay)}
          </div>
        ))}
      </div>
      <div className="mt-3 flex justify-end gap-2">
        {dirty && (
          <button type="button" className="btn btn-ghost btn-sm"
            onClick={() => {
              setSelections(market.selections);
              setStatus(market.status);
              setRuns(market.runsLine > 0 ? String(market.runsLine) : '');
              setDirty(false);
            }}>
            Reset
          </button>
        )}
        <button type="button" className="btn btn-royal btn-sm" onClick={save} disabled={saving}>
          {saving ? <Spinner size={14} color="#fff" /> : <Icon name="check" size={15} />} Save Market
        </button>
      </div>
    </div>
  );
}

/* ---------- wallet action form (user detail + wallet management) ---------- */
function WalletActionForm({ targetUser, toast, askConfirm, onDone }: {
  targetUser: User;
  toast: AdminProps['toast'];
  askConfirm: AdminProps['askConfirm'];
  onDone: () => void;
}) {
  const [action, setAction] = React.useState<'add' | 'deduct' | 'set' | 'reset'>('add');
  const [amount, setAmount] = React.useState('');
  const [reason, setReason] = React.useState('');

  const submit = () => {
    const amountPaise = Math.round((parseFloat(amount) || 0) * 100);
    if (action !== 'reset' && amountPaise <= 0 && !(action === 'set' && amount === '0')) {
      toast('Enter a valid amount.', 'error');
      return;
    }
    if (!reason.trim()) { toast('Enter a reason for this wallet change.', 'error'); return; }
    const verb = { add: 'Add', deduct: 'Deduct', set: 'Set balance to', reset: 'Reset balance of' }[action];
    askConfirm({
      title: 'Confirm Wallet Change',
      body: `${verb} ${action === 'reset' ? '' : `${inr(amountPaise)} `}${action === 'reset' ? `for ${targetUser.fullName} to ₹0` : action === 'set' ? `for ${targetUser.fullName}` : `${action === 'add' ? 'to' : 'from'} ${targetUser.fullName}`}? Current balance: ${inr(targetUser.balancePaise)}. Reason: ${reason.trim()}`,
      confirmLabel: 'Apply Change',
      danger: action === 'reset' || action === 'deduct',
      action: async () => {
        try {
          await post(`/api/admin/users/${targetUser.id}/wallet`, {
            action, amountPaise: action === 'reset' ? 0 : amountPaise, reason: reason.trim(),
          });
          toast('Wallet updated successfully.', 'success');
          setAmount(''); setReason('');
          onDone();
        } catch (err) {
          toast(errorMessage(err), 'error');
        }
      },
    });
  };

  return (
    <div>
      <div className="grid grid-cols-4 rounded-xl bg-slate-100 p-1">
        {(['add', 'deduct', 'set', 'reset'] as const).map((a) => (
          <button key={a} type="button" onClick={() => setAction(a)}
            className="rounded-lg py-2 text-xs font-bold capitalize transition sm:text-sm"
            style={action === a ? { background: COLORS.royal, color: '#fff' } : { color: '#475569' }}>
            {a}
          </button>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {[100, 500, 1000, 5000, 10000].map((amt) => (
          <button key={amt} type="button" className="filter-chip" disabled={action === 'reset'}
            onClick={() => setAmount(String(amt))}>
            ₹{amt.toLocaleString('en-IN')}
          </button>
        ))}
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <Field label="Amount (₹)">
          <input className="input" type="number" inputMode="decimal" min="0" placeholder="Custom amount"
            value={amount} onChange={(e) => setAmount(e.target.value)} disabled={action === 'reset'} />
        </Field>
        <Field label="Reason (required)">
          <input className="input" placeholder="Reason for adjustment" value={reason}
            onChange={(e) => setReason(e.target.value)} />
        </Field>
      </div>
      <button type="button" className={`btn mt-4 ${action === 'reset' || action === 'deduct' ? 'btn-danger' : 'btn-emerald'}`} onClick={submit}>
        <Icon name="wallet" size={16} />
        {action === 'add' ? 'Add Funds' : action === 'deduct' ? 'Deduct Funds' : action === 'set' ? 'Set Balance' : 'Reset Balance'}
      </button>
    </div>
  );
}

/* ---------- edit match form ---------- */
function EditMatchForm({ match, toast, onSaved }: {
  match: Match; toast: AdminProps['toast']; onSaved: () => void;
}) {
  const [league, setLeague] = React.useState(match.league);
  const [teamA, setTeamA] = React.useState(match.teamA);
  const [teamB, setTeamB] = React.useState(match.teamB);
  const [category, setCategory] = React.useState<string>(match.category);
  const [tags, setTags] = React.useState<string[]>(match.tags || []);
  const [status, setStatus] = React.useState<string>(match.status);
  const [innings, setInnings] = React.useState(match.innings || 1);
  const [active, setActive] = React.useState(match.active);
  const [visible, setVisible] = React.useState(match.visible);
  const [scoreA, setScoreA] = React.useState({ ...match.scoreA });
  const [scoreB, setScoreB] = React.useState({ ...match.scoreB });
  const [saving, setSaving] = React.useState(false);

  const scoreFields = (
    label: string,
    score: Match['scoreA'],
    set: (s: Match['scoreA']) => void,
  ) => (
    <fieldset className="rounded-xl border border-slate-200 p-3.5">
      <legend className="px-1 text-xs font-bold uppercase tracking-wider text-slate-500">{label}</legend>
      <div className="grid grid-cols-3 gap-2.5">
        <Field label="Runs">
          <input className="input" type="number" min="0" value={score.runs}
            onChange={(e) => set({ ...score, runs: parseInt(e.target.value, 10) || 0 })} />
        </Field>
        <Field label="Wickets">
          <input className="input" type="number" min="0" max="10" value={score.wickets}
            onChange={(e) => set({ ...score, wickets: parseInt(e.target.value, 10) || 0 })} />
        </Field>
        <Field label="Overs">
          <input className="input" type="number" step="0.1" min="0" value={score.overs}
            onChange={(e) => set({ ...score, overs: parseFloat(e.target.value) || 0 })} />
        </Field>
      </div>
    </fieldset>
  );

  const save = async () => {
    if (!league.trim() || !teamA.trim() || !teamB.trim()) {
      toast('League and both team names are required.', 'error');
      return;
    }
    setSaving(true);
    try {
      await patch(`/api/admin/matches/${match.id}`, {
        league: league.trim(), teamA: teamA.trim(), teamB: teamB.trim(),
        category, tags, status, innings, active, visible, scoreA, scoreB,
      });
      toast('Match updated successfully.', 'success');
      onSaved();
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="League">
          <input className="input" list="mb-leagues" value={league} onChange={(e) => setLeague(e.target.value)} />
          <datalist id="mb-leagues">{STANDARD_LEAGUES.map((l) => <option key={l} value={l} />)}</datalist>
        </Field>
        <Field label="Category">
          <select className="input" value={category} onChange={(e) => setCategory(e.target.value)}>
            {['Fancy', 'Fixed', 'Both'].map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </Field>
        <Field label="Team A"><input className="input" value={teamA} onChange={(e) => setTeamA(e.target.value)} /></Field>
        <Field label="Team B"><input className="input" value={teamB} onChange={(e) => setTeamB(e.target.value)} /></Field>
        <Field label="Status">
          <select className="input" value={status} onChange={(e) => setStatus(e.target.value)}>
            {MATCH_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </Field>
        <Field label="Innings">
          <select className="input" value={innings} onChange={(e) => setInnings(parseInt(e.target.value, 10))}>
            <option value={1}>First Innings</option>
            <option value={2}>Second Innings</option>
          </select>
        </Field>
      </div>
      <Field label="Tags"><TagsPicker tags={tags} setTags={setTags} /></Field>
      <div className="grid gap-4 sm:grid-cols-2">
        {scoreFields(teamA || 'Team A', scoreA, setScoreA)}
        {scoreFields(teamB || 'Team B', scoreB, setScoreB)}
      </div>
      <div className="flex flex-wrap gap-6">
        <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
          <input type="checkbox" className="h-4 w-4 accent-[#1B4D89]" checked={active} onChange={(e) => setActive(e.target.checked)} />
          Active
        </label>
        <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
          <input type="checkbox" className="h-4 w-4 accent-[#1B4D89]" checked={visible} onChange={(e) => setVisible(e.target.checked)} />
          Visible to users
        </label>
      </div>
      <button type="button" className="btn btn-royal" onClick={save} disabled={saving}>
        {saving ? <Spinner size={16} color="#fff" /> : <Icon name="check" size={16} />} Save Match
      </button>
    </div>
  );
}

/* ---------- score editor with quick controls ---------- */
function ScoreEditor({ match, toast, onSaved }: {
  match: Match; toast: AdminProps['toast']; onSaved: () => void;
}) {
  const [scoreA, setScoreA] = React.useState({ runs: match.scoreA.runs, wickets: match.scoreA.wickets, overs: String(match.scoreA.overs) });
  const [scoreB, setScoreB] = React.useState({ runs: match.scoreB.runs, wickets: match.scoreB.wickets, overs: String(match.scoreB.overs) });
  const [innings, setInnings] = React.useState(match.innings || 1);
  const [status, setStatus] = React.useState<string>(match.status);
  const [saving, setSaving] = React.useState(false);

  type ScoreState = typeof scoreA;
  const panel = (label: string, score: ScoreState, set: (s: ScoreState) => void) => (
    <fieldset className="rounded-xl border border-slate-200 p-4">
      <legend className="px-1 text-sm font-bold" style={{ color: COLORS.navy }}>{label}</legend>
      <p className="mb-3 text-2xl font-black text-slate-900">
        {score.runs}/{score.wickets} <span className="text-base font-semibold text-slate-500">({score.overs || 0} ov)</span>
      </p>
      <div className="flex flex-wrap gap-1.5">
        {[1, 2, 3, 4, 6].map((n) => (
          <button key={n} type="button" className="filter-chip" onClick={() => set({ ...score, runs: score.runs + n })}>+{n}</button>
        ))}
        <button type="button" className="filter-chip" onClick={() => set({ ...score, runs: Math.max(0, score.runs - 1) })}>−1 Run</button>
        <button type="button" className="filter-chip" onClick={() => set({ ...score, wickets: Math.min(10, score.wickets + 1) })}>+ Wicket</button>
        <button type="button" className="filter-chip" onClick={() => set({ ...score, wickets: Math.max(0, score.wickets - 1) })}>− Wicket</button>
      </div>
      <div className="mt-3 grid grid-cols-3 gap-2.5">
        <Field label="Runs">
          <input className="input" type="number" min="0" value={score.runs}
            onChange={(e) => set({ ...score, runs: parseInt(e.target.value, 10) || 0 })} />
        </Field>
        <Field label="Wickets">
          <input className="input" type="number" min="0" max="10" value={score.wickets}
            onChange={(e) => set({ ...score, wickets: parseInt(e.target.value, 10) || 0 })} />
        </Field>
        <Field label="Overs">
          <input className="input" type="number" step="0.1" min="0" placeholder="e.g. 12.3" value={score.overs}
            onChange={(e) => set({ ...score, overs: e.target.value })} />
        </Field>
      </div>
    </fieldset>
  );

  const save = async () => {
    setSaving(true);
    try {
      await post(`/api/admin/matches/${match.id}/score`, {
        scoreA: { runs: scoreA.runs, wickets: scoreA.wickets, overs: parseFloat(scoreA.overs) || 0 },
        scoreB: { runs: scoreB.runs, wickets: scoreB.wickets, overs: parseFloat(scoreB.overs) || 0 },
        innings, status,
      });
      toast('Score updated. Users see it live.', 'success');
      onSaved();
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-2">
        {panel(match.teamA, scoreA, setScoreA)}
        {panel(match.teamB, scoreB, setScoreB)}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Current Innings">
          <select className="input" value={innings} onChange={(e) => setInnings(parseInt(e.target.value, 10))}>
            <option value={1}>First Innings</option>
            <option value={2}>Second Innings</option>
          </select>
        </Field>
        <Field label="Match Status">
          <select className="input" value={status} onChange={(e) => setStatus(e.target.value)}>
            {MATCH_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </Field>
      </div>
      <button type="button" className="btn btn-emerald" onClick={save} disabled={saving}>
        {saving ? <Spinner size={16} color="#fff" /> : <Icon name="check" size={16} />} Save Score
      </button>
    </div>
  );
}

/* ============================ admin panel ============================ */
export default function AdminPanel(props: AdminProps) {
  const { user, settings, toast, askConfirm, matchesTick, onPreview, onLogout, refreshSettings } = props;
  const [section, setSection] = React.useState('dashboard');
  const [sidebarOpen, setSidebarOpen] = React.useState(false);
  const [matches, setMatches] = React.useState<Match[]>([]);
  const [matchesLoading, setMatchesLoading] = React.useState(true);
  const [matchesError, setMatchesError] = React.useState('');

  const [dashboard, setDashboard] = React.useState<AdminDashboard | null>(null);
  const [dashLoading, setDashLoading] = React.useState(false);
  const [dashError, setDashError] = React.useState('');

  const [usersList, setUsersList] = React.useState<User[]>([]);
  const [userSearch, setUserSearch] = React.useState('');
  const [usersLoading, setUsersLoading] = React.useState(false);
  const [selectedUserId, setSelectedUserId] = React.useState('');
  const [userDetail, setUserDetail] = React.useState<AdminUserDetail | null>(null);
  const [detailLoading, setDetailLoading] = React.useState(false);
  const [resetRequests, setResetRequests] = React.useState<ResetRequest[]>([]);
  const [newUserPassword, setNewUserPassword] = React.useState('');

  const [addForm, setAddForm] = React.useState({ league: '', teamA: '', teamB: '', category: 'Both', status: 'Upcoming' });
  const [addTags, setAddTags] = React.useState<string[]>(['Today']);
  const [adding, setAdding] = React.useState(false);
  const [addSessionRuns, setAddSessionRuns] = React.useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    [1, 2].forEach((inn) => SESSION_MILESTONES.forEach((ov) => {
      init[`${inn}-${ov}`] = String(DEFAULT_SESSION_RUNS[ov] ?? '');
    }));
    return init;
  });
  const [sessionRunsEdits, setSessionRunsEdits] = React.useState<Record<string, string>>({});
  const [savingRunsId, setSavingRunsId] = React.useState('');

  const [editMatchId, setEditMatchId] = React.useState('');
  const [scoreMatchId, setScoreMatchId] = React.useState('');
  const [matchBusy, setMatchBusy] = React.useState('');

  const [ratioEdits, setRatioEdits] = React.useState<Record<string, Selection[]>>({});
  const [ratioRunsEdits, setRatioRunsEdits] = React.useState<Record<string, string>>({});
  const [applyingRatios, setApplyingRatios] = React.useState(false);

  const [resultMatchId, setResultMatchId] = React.useState('');
  const [resultMarketId, setResultMarketId] = React.useState('');
  const [outcome, setOutcome] = React.useState('');
  const [settling, setSettling] = React.useState(false);

  const [walletSearch, setWalletSearch] = React.useState('');
  const [walletUsers, setWalletUsers] = React.useState<User[]>([]);
  const [walletUserId, setWalletUserId] = React.useState('');
  const [walletLoading, setWalletLoading] = React.useState(false);

  const [withdrawals, setWithdrawals] = React.useState<Withdrawal[]>([]);
  const [wdFilter, setWdFilter] = React.useState<'pending' | 'all'>('pending');
  const [wdNotes, setWdNotes] = React.useState<Record<string, string>>({});
  const [wdLoading, setWdLoading] = React.useState(false);
  const [wdError, setWdError] = React.useState('');

  const [txSearch, setTxSearch] = React.useState('');
  const [txType, setTxType] = React.useState('');
  const [transactions, setTransactions] = React.useState<Transaction[]>([]);
  const [txLoading, setTxLoading] = React.useState(false);
  const [txError, setTxError] = React.useState('');

  const [logs, setLogs] = React.useState<ActivityEntry[]>([]);
  const [logsLoading, setLogsLoading] = React.useState(false);
  const [logsError, setLogsError] = React.useState('');

  const [settingsForm, setSettingsForm] = React.useState({
    minWithdrawal: '', maxWithdrawal: '', welcomeBalance: '',
    kycThreshold: '', minStake: '', maxStake: '', announcement: '',
  });
  const [savingSettings, setSavingSettings] = React.useState(false);
  const [broadcasting, setBroadcasting] = React.useState(false);
  const [adminPw, setAdminPw] = React.useState({ current: '', next: '', confirm: '' });
  const [changingPw, setChangingPw] = React.useState(false);

  /* ---------- loaders ---------- */
  const fetchMatches = React.useCallback(async () => {
    try {
      const data = await get<{ matches: Match[] }>('/api/matches?all=1');
      setMatches(data.matches || []);
      setMatchesError('');
    } catch (err) {
      setMatchesError(errorMessage(err));
    } finally {
      setMatchesLoading(false);
    }
  }, []);

  React.useEffect(() => { fetchMatches(); }, [fetchMatches, matchesTick]);

  const loadDashboard = React.useCallback(async () => {
    setDashLoading(true);
    try {
      setDashboard(await get<AdminDashboard>('/api/admin/dashboard'));
      setDashError('');
    } catch (err) { setDashError(errorMessage(err)); } finally { setDashLoading(false); }
  }, []);

  const searchUsers = React.useCallback(async (query: string) => {
    setUsersLoading(true);
    try {
      const data = await get<{ users: User[] }>(`/api/admin/users?search=${encodeURIComponent(query)}`);
      setUsersList(data.users || []);
    } catch (err) { toast(errorMessage(err), 'error'); } finally { setUsersLoading(false); }
  }, [toast]);

  const loadUserDetail = React.useCallback(async (id: string) => {
    setDetailLoading(true);
    try {
      const data = await get<AdminUserDetail>(`/api/admin/users/${id}`);
      setUserDetail({
        user: data.user,
        bets: (data.bets || []).map(normalizeBet),
        transactions: data.transactions || [],
      });
    } catch (err) { toast(errorMessage(err), 'error'); } finally { setDetailLoading(false); }
  }, [toast]);

  const loadResetRequests = React.useCallback(async () => {
    try {
      const data = await get<{ requests: ResetRequest[] }>('/api/admin/reset-requests');
      setResetRequests(data.requests || []);
    } catch {
      setResetRequests([]);
    }
  }, []);

  const loadWithdrawals = React.useCallback(async () => {
    setWdLoading(true);
    try {
      const data = await get<{ withdrawals: Withdrawal[] }>('/api/admin/withdrawals');
      setWithdrawals(data.withdrawals || []);
      setWdError('');
    } catch (err) { setWdError(errorMessage(err)); } finally { setWdLoading(false); }
  }, []);

  const loadTransactions = React.useCallback(async () => {
    setTxLoading(true);
    try {
      const qs = `search=${encodeURIComponent(txSearch)}&type=${encodeURIComponent(txType)}`;
      const data = await get<{ transactions: Transaction[] }>(`/api/admin/transactions?${qs}`);
      setTransactions(data.transactions || []);
      setTxError('');
    } catch (err) { setTxError(errorMessage(err)); } finally { setTxLoading(false); }
  }, [txSearch, txType]);

  const loadLogs = React.useCallback(async () => {
    setLogsLoading(true);
    try {
      const data = await get<{ logs: ActivityEntry[] }>('/api/admin/logs');
      setLogs(data.logs || []);
      setLogsError('');
    } catch (err) { setLogsError(errorMessage(err)); } finally { setLogsLoading(false); }
  }, []);

  const fillSettingsForm = React.useCallback((s: Settings) => {
    const r = (paise: number) => String((paise || 0) / 100);
    setSettingsForm({
      minWithdrawal: r(s.minWithdrawalPaise), maxWithdrawal: r(s.maxWithdrawalPaise),
      welcomeBalance: r(s.welcomeBalancePaise), kycThreshold: r(s.kycThresholdPaise),
      minStake: r(s.minStakePaise), maxStake: r(s.maxStakePaise),
      announcement: s.announcement || '',
    });
  }, []);

  const loadSettings = React.useCallback(async () => {
    try {
      const data = await get<{ settings: Settings }>('/api/admin/settings');
      fillSettingsForm({ ...settings, ...data.settings });
    } catch {
      fillSettingsForm(settings);
    }
  }, [fillSettingsForm, settings]);

  const searchWalletUsers = React.useCallback(async (query: string) => {
    setWalletLoading(true);
    try {
      const data = await get<{ users: User[] }>(`/api/admin/users?search=${encodeURIComponent(query)}`);
      setWalletUsers(data.users || []);
    } catch (err) { toast(errorMessage(err), 'error'); } finally { setWalletLoading(false); }
  }, [toast]);

  /* lazy-load per section */
  React.useEffect(() => {
    if (section === 'dashboard') loadDashboard();
    else if (section === 'users') { searchUsers(userSearch); loadResetRequests(); }
    else if (section === 'wallet-management') searchWalletUsers(walletSearch);
    else if (section === 'withdrawal-management') loadWithdrawals();
    else if (section === 'transaction-history') loadTransactions();
    else if (section === 'activity-logs') loadLogs();
    else if (section === 'settings') loadSettings();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [section]);

  /* initialise bulk ratio edits when entering the section */
  React.useEffect(() => {
    if (section === 'ratio-management') {
      setRatioEdits((prev) => {
        if (Object.keys(prev).length > 0) return prev;
        const init: Record<string, Selection[]> = {};
        matches.forEach((m) => m.markets.forEach((mk) => { init[mk.id] = mk.selections.map((s) => ({ ...s })); }));
        return init;
      });
    }
  }, [section, matches]);

  const goSection = (id: string) => {
    setSection(id);
    setSidebarOpen(false);
    window.scrollTo({ top: 0 });
  };

  const matchSelect = (value: string, set: (v: string) => void, label = 'Select Match') => (
    <Field label={label}>
      <select className="input" value={value} onChange={(e) => set(e.target.value)}>
        <option value="">— Choose a match —</option>
        {matches.map((m) => (
          <option key={m.id} value={m.id}>{m.league}: {m.teamA} vs {m.teamB} ({m.status})</option>
        ))}
      </select>
    </Field>
  );

  const matchesGate = (content: React.ReactNode) => {
    if (matchesLoading) return <LoadingBlock label="Loading matches…" />;
    if (matchesError) return <ErrorState message={matchesError} onRetry={fetchMatches} />;
    if (matches.length === 0) {
      return (
        <EmptyState icon="cricket" title="No matches yet" body="Add your first match to get started."
          action={<button type="button" className="btn btn-royal" onClick={() => goSection('add-match')}>Add Match</button>} />
      );
    }
    return content;
  };

  /* ---------- 1. Dashboard ---------- */
  const renderDashboard = () => (
    <div className="fade-up">
      <SectionHeader title="Dashboard" sub="Overview of users, wallets, bets and matches." />
      {dashLoading && !dashboard ? <LoadingBlock label="Loading dashboard…" />
        : dashError ? <ErrorState message={dashError} onRetry={loadDashboard} />
        : dashboard && (
          <>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <StatCard icon="users" label="Total Users" value={String(dashboard.totalUsers)} accent={COLORS.royal} />
              <StatCard icon="check" label="Active Users" value={String(dashboard.activeUsers)} accent={COLORS.emerald} />
              <StatCard icon="close" label="Inactive Users" value={String(dashboard.inactiveUsers)} accent="#64748B" />
              <StatCard icon="wallet" label="Total Wallet" value={inr(dashboard.totalWalletPaise)} accent={COLORS.navy} />
              <StatCard icon="bank" label="Pending Withdrawals" value={String(dashboard.pendingWithdrawals)} accent={COLORS.primary} />
              <StatCard icon="list" label="Total Bets" value={String(dashboard.totalBets)} accent={COLORS.darkBlue} />
              <StatCard icon="cricket" label="Active Matches" value={String(dashboard.activeMatches)} accent={COLORS.emerald} />
              <StatCard icon="chart" label="Matches Listed" value={String(matches.length)} accent={COLORS.royal} />
            </div>

            <div className="card mt-4 p-5">
              <h3 className="font-bold" style={{ color: COLORS.navy }}>Quick Actions</h3>
              <div className="mt-3 flex flex-wrap gap-2.5">
                <button type="button" className="btn btn-royal" onClick={() => goSection('add-match')}><Icon name="plus" size={16} /> Add Match</button>
                <button type="button" className="btn btn-outline" onClick={() => goSection('users')}><Icon name="users" size={16} /> Users</button>
                <button type="button" className="btn btn-outline" onClick={() => goSection('withdrawal-management')}><Icon name="bank" size={16} /> Withdrawals</button>
                <button type="button" className="btn btn-outline" onClick={() => goSection('ratio-management')}><Icon name="scale" size={16} /> Ratios</button>
                <button type="button" className="btn btn-ghost" onClick={loadDashboard}><Icon name="refresh" size={16} /> Refresh</button>
              </div>
            </div>

            <div className="card mt-4 overflow-hidden">
              <h3 className="px-5 pt-4 font-bold" style={{ color: COLORS.navy }}>Recent Activity</h3>
              {dashboard.recentActivity.length === 0 ? (
                <p className="px-5 py-6 text-sm text-slate-500">No recent activity.</p>
              ) : (
                <ul className="mt-2 divide-y divide-slate-100">
                  {dashboard.recentActivity.map((a) => (
                    <li key={a.id} className="flex items-start justify-between gap-3 px-5 py-3">
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-800">{a.action}</p>
                        <p className="truncate text-sm text-slate-500">{String(a.details ?? '')}</p>
                      </div>
                      <span className="shrink-0 text-xs text-slate-400">{fmtDate(a.createdAt)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </>
        )}
    </div>
  );

  /* ---------- 2. User Management ---------- */
  const patchUser = (target: User, body: { active?: boolean; kycStatus?: string }, success: string) => {
    askConfirm({
      title: 'Confirm Change',
      body: `${success} for ${target.fullName} (${target.countryCode} ${target.mobile})?`,
      confirmLabel: 'Apply',
      action: async () => {
        try {
          await patch(`/api/admin/users/${target.id}`, body);
          toast(`${success} successfully.`, 'success');
          searchUsers(userSearch);
          if (selectedUserId === String(target.id)) loadUserDetail(target.id);
        } catch (err) { toast(errorMessage(err), 'error'); }
      },
    });
  };

  const renderUsers = () => (
    <div className="fade-up">
      <SectionHeader title="User Management" sub="Search users, manage wallets, KYC and account status." />
      <div className="card p-4">
        <div className="flex gap-2">
          <div className="relative flex-1">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400">
              <Icon name="search" size={17} />
            </span>
            <input aria-label="Search users by name or mobile" className="input pl-10" placeholder="Search by name or mobile…"
              value={userSearch} onChange={(e) => setUserSearch(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') searchUsers(userSearch); }} />
          </div>
          <button type="button" className="btn btn-royal" onClick={() => searchUsers(userSearch)} disabled={usersLoading}>
            {usersLoading ? <Spinner size={16} color="#fff" /> : <Icon name="search" size={16} />} Search
          </button>
        </div>
      </div>

      {resetRequests.length > 0 && (
        <div className="card mt-4 overflow-hidden">
          <h3 className="flex items-center gap-2 px-5 pt-4 font-bold" style={{ color: COLORS.navy }}>
            <Icon name="shield" size={18} /> Password Reset Requests
            <span className="chip" style={{ background: '#DBEAFE', color: '#1E40AF' }}>{resetRequests.length}</span>
          </h3>
          <div className="table-wrap mt-2">
            <table className="tbl min-w-[480px]">
              <thead><tr><th>User</th><th>Mobile</th><th>Status</th><th>Requested</th></tr></thead>
              <tbody>
                {resetRequests.map((r) => (
                  <tr key={r.id}>
                    <td className="font-medium">{r.userName || r.fullName || '—'}</td>
                    <td>{r.mobile || '—'}</td>
                    <td><StatusChip status={r.status || 'Pending'} /></td>
                    <td className="whitespace-nowrap text-slate-500">{fmtDate(r.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="px-5 py-3 text-xs text-slate-500">
            Select the user below and use Reset Password to set a new password for them.
          </p>
        </div>
      )}

      <div className="card mt-4 overflow-hidden">
        {usersLoading ? <LoadingBlock label="Loading users…" />
          : usersList.length === 0 ? (
            <p className="px-5 py-8 text-center text-sm text-slate-500">No users found for this search.</p>
          ) : (
            <div className="table-wrap">
              <table className="tbl min-w-[560px]">
                <thead><tr><th>Name</th><th>Mobile</th><th>Balance</th><th>KYC</th><th>Status</th><th className="hidden md:table-cell">Joined</th><th /></tr></thead>
                <tbody>
                  {usersList.map((u) => (
                    <tr key={u.id} className={selectedUserId === String(u.id) ? 'bg-blue-50/70' : ''}>
                      <td className="font-semibold text-slate-800">{u.fullName}{u.role === 'admin' && <span className="chip ml-2" style={{ background: COLORS.navy, color: '#fff' }}>Admin</span>}</td>
                      <td>{u.countryCode} {u.mobile}</td>
                      <td className="font-semibold">{inr(u.balancePaise)}</td>
                      <td><StatusChip status={(u.kycStatus || 'Not submitted').replace(/_/g, ' ')} /></td>
                      <td><StatusChip status={u.active ? 'Active' : 'Inactive'} /></td>
                      <td className="hidden whitespace-nowrap text-slate-500 md:table-cell">{fmtDate(u.createdAt)}</td>
                      <td>
                        <button type="button" className="btn btn-outline btn-sm"
                          onClick={() => { setSelectedUserId(String(u.id)); loadUserDetail(u.id); }}>
                          View
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
      </div>

      {selectedUserId && (
        <div className="card mt-4 p-5">
          {detailLoading || !userDetail ? <LoadingBlock label="Loading user detail…" /> : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="text-lg font-bold" style={{ color: COLORS.navy }}>{userDetail.user.fullName}</h3>
                  <p className="text-sm text-slate-500">
                    {userDetail.user.countryCode} {userDetail.user.mobile} · Joined {fmtDate(userDetail.user.createdAt)}
                  </p>
                </div>
                <div className="flex gap-2">
                  <StatusChip status={userDetail.user.active ? 'Active' : 'Inactive'} />
                  <StatusChip status={userDetail.user.kycStatus || 'Not submitted'} />
                </div>
              </div>
              <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
                {[
                  { k: 'Balance', v: `${inr(userDetail.user.balancePaise)} (${pts(userDetail.user.balancePaise)})` },
                  { k: 'Total Credits', v: inr(userDetail.user.totalCreditsPaise) },
                  { k: 'Total Withdrawals', v: inr(userDetail.user.totalWithdrawalsPaise) },
                  { k: 'Total Bets', v: String(userDetail.bets.length) },
                ].map((row) => (
                  <div key={row.k} className="rounded-xl bg-slate-50 px-3.5 py-3">
                    <dt className="text-[11px] font-bold uppercase tracking-wider text-slate-400">{row.k}</dt>
                    <dd className="mt-0.5 font-bold text-slate-800">{row.v}</dd>
                  </div>
                ))}
              </dl>

              <div className="mt-5 flex flex-wrap gap-2.5">
                {userDetail.user.active ? (
                  <button type="button" className="btn btn-danger btn-sm"
                    onClick={() => patchUser(userDetail.user, { active: false }, 'Deactivate account')}>
                    Deactivate Account
                  </button>
                ) : (
                  <button type="button" className="btn btn-emerald btn-sm"
                    onClick={() => patchUser(userDetail.user, { active: true }, 'Activate account')}>
                    Activate Account
                  </button>
                )}
                <button type="button" className="btn btn-outline btn-sm"
                  onClick={() => patchUser(userDetail.user, { kycStatus: 'approved' }, 'Approve KYC')}>
                  Approve KYC
                </button>
                <button type="button" className="btn btn-outline btn-sm"
                  onClick={() => patchUser(userDetail.user, { kycStatus: 'rejected' }, 'Reject KYC')}>
                  Reject KYC
                </button>
              </div>

              <h4 className="mt-6 font-bold" style={{ color: COLORS.navy }}>Wallet Adjustment</h4>
              <div className="mt-3">
                <WalletActionForm targetUser={userDetail.user} toast={toast} askConfirm={askConfirm}
                  onDone={() => { loadUserDetail(userDetail.user.id); searchUsers(userSearch); }} />
              </div>

              <h4 className="mt-6 font-bold" style={{ color: COLORS.navy }}>Reset Password</h4>
              <div className="mt-3 flex flex-wrap gap-2">
                <input aria-label="New password for this user" className="input max-w-xs" type="text" placeholder="New password for this user"
                  value={newUserPassword} onChange={(e) => setNewUserPassword(e.target.value)} />
                <button type="button" className="btn btn-royal"
                  onClick={() => {
                    if (newUserPassword.length < 6) { toast('Password must be at least 6 characters.', 'error'); return; }
                    askConfirm({
                      title: 'Reset User Password',
                      body: `Set a new password for ${userDetail.user.fullName}? Share it with them securely.`,
                      confirmLabel: 'Reset Password',
                      action: async () => {
                        try {
                          await post(`/api/admin/users/${userDetail.user.id}/reset-password`, { newPassword: newUserPassword });
                          toast('User password reset successfully.', 'success');
                          setNewUserPassword('');
                          loadResetRequests();
                        } catch (err) { toast(errorMessage(err), 'error'); }
                      },
                    });
                  }}>
                  <Icon name="lock" size={16} /> Reset Password
                </button>
              </div>

              <h4 className="mt-6 font-bold" style={{ color: COLORS.navy }}>Recent Bets</h4>
              {userDetail.bets.length === 0 ? (
                <p className="mt-2 text-sm text-slate-500">This user has not placed any bets.</p>
              ) : (
                <div className="table-wrap mt-2 rounded-xl border border-slate-100">
                  <table className="tbl min-w-[640px]">
                    <thead><tr><th>Match</th><th>Selection</th><th>Side</th><th>Ratio</th><th>Stake</th><th>Status</th></tr></thead>
                    <tbody>
                      {userDetail.bets.slice(0, 15).map((b) => (
                        <tr key={b.id}>
                          <td className="font-medium">{b.matchLabel}<span className="block text-xs text-slate-500">{b.marketName}</span></td>
                          <td>{b.selectionLabel}</td>
                          <td>{b.side}</td>
                          <td>{Number(b.ratio).toFixed(2)}</td>
                          <td>{inr(b.stakePaise)}</td>
                          <td><StatusChip status={b.status} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <h4 className="mt-6 font-bold" style={{ color: COLORS.navy }}>Recent Transactions</h4>
              {userDetail.transactions.length === 0 ? (
                <p className="mt-2 text-sm text-slate-500">No transactions for this user.</p>
              ) : (
                <div className="table-wrap mt-2 rounded-xl border border-slate-100">
                  <table className="tbl min-w-[560px]">
                    <thead><tr><th>Type</th><th>Amount</th><th>Balance After</th><th>Date</th></tr></thead>
                    <tbody>
                      {userDetail.transactions.slice(0, 15).map((t) => (
                        <tr key={t.id}>
                          <td className="font-medium">{t.type}{t.note && <span className="block text-xs text-slate-500">{t.note}</span>}</td>
                          <td className="font-semibold" style={{ color: t.amountPaise >= 0 ? COLORS.emerald : '#DC2626' }}>
                            {t.amountPaise >= 0 ? '+' : '−'}{inr(Math.abs(t.amountPaise))}
                          </td>
                          <td>{inr(t.balanceAfterPaise)}</td>
                          <td className="whitespace-nowrap text-slate-500">{fmtDate(t.createdAt)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );

  /* ---------- 3. Add Match ---------- */
  const submitAddMatch = async () => {
    if (!addForm.league.trim() || !addForm.teamA.trim() || !addForm.teamB.trim()) {
      toast('League and both team names are required.', 'error');
      return;
    }
    const sessionRuns = [1, 2].flatMap((innings) =>
      SESSION_MILESTONES.map((milestone) => ({
        innings,
        milestone,
        runs: parseInt(addSessionRuns[`${innings}-${milestone}`] || '', 10),
      })),
    );
    if (sessionRuns.some((r) => !Number.isInteger(r.runs) || r.runs < 1 || r.runs > 1000)) {
      toast('Enter session runs (1–1000) for every over in both innings.', 'error');
      return;
    }
    setAdding(true);
    try {
      await post('/api/admin/matches', {
        league: addForm.league.trim(), teamA: addForm.teamA.trim(), teamB: addForm.teamB.trim(),
        category: addForm.category, tags: addTags, status: addForm.status, sessionRuns,
      });
      toast('Match added. Match Winner, Toss Winner and Fancy markets were created automatically.', 'success');
      setAddForm((f) => ({ ...f, teamA: '', teamB: '' }));
      fetchMatches();
    } catch (err) { toast(errorMessage(err), 'error'); } finally { setAdding(false); }
  };

  const renderAddMatch = () => (
    <div className="fade-up">
      <SectionHeader title="Add Match" sub="Markets (Match Winner, Toss Winner, Fancy sessions) are created automatically." />
      <div className="card max-w-3xl p-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="League" hint="Pick a standard league or type your own.">
            <input className="input" list="mb-leagues-add" placeholder="League name"
              value={addForm.league} onChange={(e) => setAddForm({ ...addForm, league: e.target.value })} />
            <datalist id="mb-leagues-add">{STANDARD_LEAGUES.map((l) => <option key={l} value={l} />)}</datalist>
          </Field>
          <Field label="Category">
            <select className="input" value={addForm.category}
              onChange={(e) => setAddForm({ ...addForm, category: e.target.value })}>
              {['Fancy', 'Fixed', 'Both'].map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </Field>
          <Field label="Team A">
            <input className="input" placeholder="Team A name" value={addForm.teamA}
              onChange={(e) => setAddForm({ ...addForm, teamA: e.target.value })} />
          </Field>
          <Field label="Team B">
            <input className="input" placeholder="Team B name" value={addForm.teamB}
              onChange={(e) => setAddForm({ ...addForm, teamB: e.target.value })} />
          </Field>
          <Field label="Status">
            <select className="input" value={addForm.status}
              onChange={(e) => setAddForm({ ...addForm, status: e.target.value })}>
              {MATCH_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </Field>
        </div>
        <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50/60 p-4">
          <h3 className="text-sm font-black" style={{ color: COLORS.navy }}>Session Runs</h3>
          <p className="mt-0.5 text-xs text-slate-500">
            Enter runs for each over session. BACK / LAY ratios are set in the Fancy sections,
            and runs can be changed any time after adding.
          </p>
          {[1, 2].map((inn) => (
            <div key={inn} className="mt-3">
              <p className="mb-2 text-xs font-bold uppercase tracking-wider" style={{ color: COLORS.royal }}>
                {inn === 1 ? 'First Innings' : 'Second Innings'}
              </p>
              <div className="grid grid-cols-5 gap-2">
                {SESSION_MILESTONES.map((ov) => (
                  <label key={ov} className="block">
                    <span className="mb-1 block text-center text-[11px] font-bold text-slate-500">{ov} Over</span>
                    <input
                      className="input px-1 py-1.5 text-center font-black" type="number" step="1" min="1" max="1000"
                      inputMode="numeric" placeholder="Runs"
                      value={addSessionRuns[`${inn}-${ov}`] || ''}
                      onChange={(e) => setAddSessionRuns((prev) => ({ ...prev, [`${inn}-${ov}`]: e.target.value }))}
                      aria-label={`${inn === 1 ? 'First' : 'Second'} innings ${ov} over session runs`}
                    />
                    <span className="mt-0.5 block text-center text-[10px] font-semibold text-slate-400">runs</span>
                  </label>
                ))}
              </div>
            </div>
          ))}
        </div>
        <div className="mt-4">
          <Field label="Tags"><TagsPicker tags={addTags} setTags={setAddTags} /></Field>
        </div>
        <button type="button" className="btn btn-emerald mt-5" onClick={submitAddMatch} disabled={adding}>
          {adding ? <Spinner size={16} color="#fff" /> : <Icon name="plus" size={16} />} Add Match
        </button>
        <p className="mt-3 text-sm text-slate-500">
          After adding, set BACK / LAY ratios in Match Winner / Toss Winner / Fancy sections.
          Session runs can be changed in Fancy Sessions, First Innings, Second Innings or Ratio Management.
        </p>
      </div>
    </div>
  );

  /* ---------- 4. Edit Matches ---------- */
  const renderEditMatches = () => (
    <div className="fade-up">
      <SectionHeader title="Edit Matches" sub="Update league, teams, category, tags, status, scores and visibility." />
      {matchesGate(
        <div className="card max-w-4xl p-5">
          {matchSelect(editMatchId, setEditMatchId)}
          {editMatchId ? (
            <div className="mt-5">
              <EditMatchForm
                key={editMatchId}
                match={matches.find((m) => String(m.id) === editMatchId) as Match}
                toast={toast}
                onSaved={fetchMatches}
              />
            </div>
          ) : (
            <p className="mt-5 text-sm text-slate-500">Choose a match above to edit its details.</p>
          )}
        </div>,
      )}
    </div>
  );

  /* ---------- 5. Match Management ---------- */
  const matchAction = async (match: Match, key: string, fn: () => Promise<void>, success: string) => {
    setMatchBusy(`${match.id}:${key}`);
    try {
      await fn();
      toast(success, 'success');
      await fetchMatches();
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setMatchBusy('');
    }
  };

  const renderMatchManagement = () => (
    <div className="fade-up">
      <SectionHeader title="Match Management" sub="Activate, show/hide, lock markets or delete matches." />
      {matchesGate(
        <div className="card overflow-hidden">
          <div className="table-wrap">
            <table className="tbl min-w-[900px]">
              <thead>
                <tr><th>Match</th><th>League</th><th>Status</th><th>Active</th><th>Visible</th><th>Markets</th><th>Actions</th></tr>
              </thead>
              <tbody>
                {matches.map((m) => {
                  const busy = (k: string) => matchBusy === `${m.id}:${k}`;
                  return (
                    <tr key={m.id}>
                      <td className="font-semibold text-slate-800">{m.teamA} vs {m.teamB}</td>
                      <td>{m.league}</td>
                      <td><StatusChip status={m.status} /></td>
                      <td><StatusChip status={m.active ? 'Active' : 'Inactive'} /></td>
                      <td>{m.visible ? 'Shown' : 'Hidden'}</td>
                      <td>{m.markets.length}</td>
                      <td>
                        <div className="flex flex-wrap gap-1.5">
                          <button type="button" className="btn btn-outline btn-sm" disabled={busy('active')}
                            onClick={() => matchAction(m, 'active',
                              () => patch(`/api/admin/matches/${m.id}`, { active: !m.active }),
                              m.active ? 'Match deactivated.' : 'Match activated.')}>
                            {m.active ? 'Deactivate' : 'Activate'}
                          </button>
                          <button type="button" className="btn btn-outline btn-sm" disabled={busy('visible')}
                            onClick={() => matchAction(m, 'visible',
                              () => patch(`/api/admin/matches/${m.id}`, { visible: !m.visible }),
                              m.visible ? 'Match hidden from users.' : 'Match is now visible.')}>
                            {m.visible ? 'Hide' : 'Show'}
                          </button>
                          <button type="button" className="btn btn-outline btn-sm" disabled={busy('lock')}
                            onClick={() => askConfirm({
                              title: 'Lock All Markets',
                              body: `Lock every market for ${m.teamA} vs ${m.teamB}? Users will not be able to place bets until unlocked.`,
                              confirmLabel: 'Lock Markets',
                              action: () => matchAction(m, 'lock', async () => {
                                for (const mk of m.markets.filter((x) => x.status !== 'settled')) {
                                  await patch(`/api/admin/markets/${mk.id}`, { status: 'locked' });
                                }
                              }, 'All markets locked.'),
                            })}>
                            <Icon name="lock" size={14} /> Lock Markets
                          </button>
                          <button type="button" className="btn btn-outline btn-sm" disabled={busy('unlock')}
                            onClick={() => askConfirm({
                              title: 'Unlock All Markets',
                              body: `Re-open every market for ${m.teamA} vs ${m.teamB} for betting?`,
                              confirmLabel: 'Unlock Markets',
                              action: () => matchAction(m, 'unlock', async () => {
                                for (const mk of m.markets.filter((x) => x.status !== 'settled')) {
                                  await patch(`/api/admin/markets/${mk.id}`, { status: 'active' });
                                }
                              }, 'All markets unlocked.'),
                            })}>
                            Unlock Markets
                          </button>
                          <button type="button" className="btn btn-danger btn-sm" disabled={busy('delete')}
                            onClick={() => askConfirm({
                              title: 'Delete Match',
                              body: `Permanently delete ${m.teamA} vs ${m.teamB} (${m.league}) and its markets? This cannot be undone.`,
                              confirmLabel: 'Delete Match',
                              danger: true,
                              action: () => matchAction(m, 'delete',
                                () => del(`/api/admin/matches/${m.id}`), 'Match deleted.'),
                            })}>
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>,
      )}
    </div>
  );

  /* ---------- 6. Score Management ---------- */
  const renderScoreManagement = () => (
    <div className="fade-up">
      <SectionHeader title="Score Management" sub="Update live scores with quick controls. Changes reach users instantly." />
      {matchesGate(
        <div className="card max-w-4xl p-5">
          {matchSelect(scoreMatchId, setScoreMatchId)}
          {scoreMatchId ? (
            <div className="mt-5">
              <ScoreEditor
                key={scoreMatchId}
                match={matches.find((m) => String(m.id) === scoreMatchId) as Match}
                toast={toast}
                onSaved={fetchMatches}
              />
            </div>
          ) : (
            <p className="mt-5 text-sm text-slate-500">Choose a match above to manage its score.</p>
          )}
        </div>,
      )}
    </div>
  );

  /* ---------- 7/8. Match Winner & Toss Winner ---------- */
  const renderFixedMarkets = (type: 'match_winner' | 'toss_winner', title: string) => (
    <div className="fade-up">
      <SectionHeader title={title} sub="Edit BACK and LAY ratios for both teams, and control market status." />
      {matchesGate(
        <div className="grid gap-4 xl:grid-cols-2">
          {matches.map((m) => {
            const market = m.markets.find((mk) => mk.type === type);
            return (
              <section key={m.id} className="card p-4">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-bold uppercase tracking-wider" style={{ color: COLORS.royal }}>{m.league}</p>
                    <h3 className="truncate font-bold text-slate-900">{m.teamA} vs {m.teamB}</h3>
                  </div>
                  <StatusChip status={m.status} />
                </div>
                {market ? (
                  <MarketEditor key={market.id} market={market} kind="fixed" toast={toast} onSaved={fetchMatches} />
                ) : (
                  <p className="rounded-lg bg-slate-50 px-3 py-3 text-sm text-slate-500">No {title} market for this match.</p>
                )}
              </section>
            );
          })}
        </div>,
      )}
    </div>
  );

  /* ---------- 9. Fancy Sessions overview ---------- */
  const setMarketStatus = async (market: Market, status: string) => {
    try {
      await patch(`/api/admin/markets/${market.id}`, { status });
      toast(`${market.name} is now ${status}.`, 'success');
      fetchMatches();
    } catch (err) { toast(errorMessage(err), 'error'); }
  };

  const saveSessionRuns = async (market: Market) => {
    const runsLine = parseInt(sessionRunsEdits[market.id] ?? String(market.runsLine || ''), 10);
    if (!Number.isInteger(runsLine) || runsLine < 1 || runsLine > 1000) {
      toast('Enter session runs between 1 and 1000.', 'error');
      return;
    }
    setSavingRunsId(String(market.id));
    try {
      await patch(`/api/admin/markets/${market.id}`, { runsLine });
      toast(`${market.name} runs changed to ${runsLine}.`, 'success');
      setSessionRunsEdits((prev) => {
        const next = { ...prev };
        delete next[market.id];
        return next;
      });
      fetchMatches();
    } catch (err) { toast(errorMessage(err), 'error'); } finally { setSavingRunsId(''); }
  };

  const renderFancySessions = () => (
    <div className="fade-up">
      <SectionHeader title="Fancy Sessions" sub="Session runs with BACK / LAY ratios. Change runs here and save — users see the new runs immediately." />
      {matchesGate(
        <div className="space-y-4">
          {matches.map((m) => {
            const fancy = m.markets.filter((mk) => mk.type === 'fancy');
            return (
              <section key={m.id} className="card overflow-hidden">
                <div className="flex items-center justify-between gap-2 px-5 pt-4">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-bold uppercase tracking-wider" style={{ color: COLORS.royal }}>{m.league}</p>
                    <h3 className="truncate font-bold text-slate-900">{m.teamA} vs {m.teamB}</h3>
                  </div>
                  <StatusChip status={m.status} />
                </div>
                {fancy.length === 0 ? (
                  <p className="px-5 py-5 text-sm text-slate-500">No fancy markets for this match.</p>
                ) : (
                  <div className="table-wrap mt-2">
                    <table className="tbl min-w-[760px]">
                      <thead><tr><th>Innings</th><th>Session</th><th>Runs</th><th>BACK</th><th>LAY</th><th>Status</th><th>Control</th></tr></thead>
                      <tbody>
                        {fancy
                          .slice()
                          .sort((a, b) => a.innings - b.innings || (a.milestone || 0) - (b.milestone || 0))
                          .map((mk) => (
                            <tr key={mk.id}>
                              <td>{mk.innings === 2 ? 'Second' : 'First'}</td>
                              <td className="font-medium">
                                {mk.milestone ? `${mk.milestone} Over` : mk.name}
                                <span className="block text-xs font-normal text-slate-500">{mk.name}</span>
                              </td>
                              <td>
                                <div className="flex items-center gap-1.5">
                                  <input
                                    className="input w-20 px-2 py-1.5 text-center font-black" type="number" step="1" min="1" max="1000"
                                    inputMode="numeric" placeholder="Runs"
                                    value={sessionRunsEdits[mk.id] ?? (mk.runsLine > 0 ? String(mk.runsLine) : '')}
                                    onChange={(e) => setSessionRunsEdits((prev) => ({ ...prev, [mk.id]: e.target.value }))}
                                    aria-label={`${mk.name} session runs`}
                                  />
                                  <button type="button" className="btn btn-royal btn-sm"
                                    disabled={savingRunsId === String(mk.id) || mk.status === 'settled'}
                                    onClick={() => saveSessionRuns(mk)}>
                                    {savingRunsId === String(mk.id) ? <Spinner size={13} color="#fff" /> : 'Save'}
                                  </button>
                                </div>
                              </td>
                              <td className="font-semibold">{(mk.selections[0]?.back || mk.selections[0]?.yes || 0) > 0 ? (mk.selections[0]?.back || mk.selections[0]?.yes || 0).toFixed(2) : '—'}</td>
                              <td className="font-semibold">{(mk.selections[0]?.lay || mk.selections[0]?.no || 0) > 0 ? (mk.selections[0]?.lay || mk.selections[0]?.no || 0).toFixed(2) : '—'}</td>
                              <td><StatusChip status={mk.status} /></td>
                              <td>
                                <div className="flex gap-1.5">
                                  <button type="button" className="btn btn-outline btn-sm" disabled={mk.status === 'active'}
                                    onClick={() => setMarketStatus(mk, 'active')}>Open</button>
                                  <button type="button" className="btn btn-outline btn-sm" disabled={mk.status === 'suspended'}
                                    onClick={() => setMarketStatus(mk, 'suspended')}>Suspend</button>
                                  <button type="button" className="btn btn-outline btn-sm" disabled={mk.status === 'locked'}
                                    onClick={() => setMarketStatus(mk, 'locked')}>Lock</button>
                                </div>
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            );
          })}
        </div>,
      )}
    </div>
  );

  /* ---------- 10/11. First / Second Innings ---------- */
  const renderInnings = (innings: 1 | 2) => (
    <div className="fade-up">
      <SectionHeader
        title={innings === 1 ? 'First Innings' : 'Second Innings'}
        sub="Enter session runs with BACK / LAY ratios for each over, and open, suspend or lock each session."
      />
      {matchesGate(
        <div className="space-y-4">
          {matches.map((m) => {
            const rows = m.markets
              .filter((mk) => mk.type === 'fancy' && mk.innings === innings)
              .sort((a, b) => (a.milestone || 0) - (b.milestone || 0));
            return (
              <section key={m.id} className="card p-4">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-bold uppercase tracking-wider" style={{ color: COLORS.royal }}>{m.league}</p>
                    <h3 className="truncate font-bold text-slate-900">{m.teamA} vs {m.teamB}</h3>
                  </div>
                  <StatusChip status={m.status} />
                </div>
                {rows.length === 0 ? (
                  <p className="rounded-lg bg-slate-50 px-3 py-3 text-sm text-slate-500">
                    No {innings === 1 ? 'first' : 'second'} innings sessions for this match.
                  </p>
                ) : (
                  <div className="grid gap-3 lg:grid-cols-2">
                    {rows.map((mk) => (
                      <MarketEditor key={mk.id} market={mk} kind="fancy" toast={toast} onSaved={fetchMatches} />
                    ))}
                  </div>
                )}
              </section>
            );
          })}
        </div>,
      )}
    </div>
  );

  /* ---------- 12. Ratio Management (bulk) ---------- */
  const changedMarkets = () => {
    const updates: { marketId: string; runsLine?: number; selections: Selection[] }[] = [];
    matches.forEach((m) => m.markets.forEach((mk) => {
      const edited = ratioEdits[mk.id];
      const runsEdit = ratioRunsEdits[mk.id];
      const runsLine = runsEdit !== undefined ? parseInt(runsEdit, 10) : undefined;
      const runsChanged =
        mk.type === 'fancy' && runsLine !== undefined && runsLine !== mk.runsLine;
      if ((edited && JSON.stringify(edited) !== JSON.stringify(mk.selections)) || runsChanged) {
        updates.push({
          marketId: mk.id,
          ...(runsChanged ? { runsLine } : {}),
          selections: edited || mk.selections,
        });
      }
    }));
    return updates;
  };

  const applyAllRatios = () => {
    const updates = changedMarkets();
    if (updates.length === 0) { toast('No changes to apply.', 'info'); return; }
    if (updates.some((u) => u.runsLine !== undefined && (u.runsLine < 1 || u.runsLine > 1000))) {
      toast('Enter session runs between 1 and 1000.', 'error');
      return;
    }
    askConfirm({
      title: 'Apply All Changes',
      body: `Update session runs / ratios for ${updates.length} market${updates.length === 1 ? '' : 's'}? New runs and ratios apply to bets placed from now on.`,
      confirmLabel: 'Apply All',
      action: async () => {
        setApplyingRatios(true);
        try {
          await post('/api/admin/markets/bulk-ratios', { updates });
          toast(`Updated ${updates.length} market${updates.length === 1 ? '' : 's'}.`, 'success');
          setRatioEdits({});
          setRatioRunsEdits({});
          await fetchMatches();
        } catch (err) { toast(errorMessage(err), 'error'); } finally { setApplyingRatios(false); }
      },
    });
  };

  const setBulkRatio = (marketId: string, idx: number, field: 'back' | 'lay' | 'yes' | 'no', value: string) => {
    setRatioEdits((prev) => {
      const fallback =
        matches.flatMap((m) => m.markets).find((mk) => String(mk.id) === String(marketId))?.selections || [];
      const current = prev[marketId] || fallback;
      return {
        ...prev,
        [marketId]: current.map((s, i) => (i === idx ? { ...s, [field]: parseFloat(value) || 0 } : s)),
      };
    });
  };

  const renderRatioManagement = () => {
    const pending = changedMarkets().length;
    return (
      <div className="fade-up">
        <SectionHeader title="Ratio Management" sub="Edit session runs and every BACK / LAY ratio in one table, then apply all changes together." />
        {matchesGate(
          <>
            <div className="card mb-4 flex flex-wrap items-center gap-3 p-4">
              <p className="flex-1 text-sm font-medium text-slate-600">
                {pending === 0 ? 'No unsaved changes.' : `${pending} market${pending === 1 ? '' : 's'} with unsaved changes.`}
              </p>
              <button type="button" className="btn btn-outline" disabled={pending === 0}
                onClick={() => { setRatioEdits({}); setRatioRunsEdits({}); }}>
                Discard Changes
              </button>
              <button type="button" className="btn btn-emerald" disabled={pending === 0 || applyingRatios} onClick={applyAllRatios}>
                {applyingRatios ? <Spinner size={16} color="#fff" /> : <Icon name="check" size={16} />} Apply All
              </button>
            </div>
            <div className="space-y-4">
              {matches.map((m) => (
                <section key={m.id} className="card overflow-hidden">
                  <div className="flex items-center justify-between gap-2 px-5 pt-4">
                    <div className="min-w-0">
                      <p className="truncate text-xs font-bold uppercase tracking-wider" style={{ color: COLORS.royal }}>{m.league}</p>
                      <h3 className="truncate font-bold text-slate-900">{m.teamA} vs {m.teamB}</h3>
                    </div>
                    <StatusChip status={m.status} />
                  </div>
                  <div className="table-wrap mt-2">
                    <table className="tbl min-w-[800px]">
                      <thead><tr><th>Market</th><th>Selection</th><th>Runs</th><th>BACK</th><th>LAY</th><th>Status</th></tr></thead>
                      <tbody>
                        {m.markets.flatMap((mk) => {
                          const edited = ratioEdits[mk.id] || mk.selections;
                          const fancy = mk.type === 'fancy';
                          return edited.map((sel, idx) => (
                            <tr key={`${mk.id}-${sel.key}`}>
                              <td className="font-medium">
                                {mk.name}
                                {fancy && <span className="block text-xs text-slate-500">{mk.innings === 2 ? '2nd' : '1st'} innings{mk.milestone ? ` · ${mk.milestone} over` : ''}</span>}
                              </td>
                              <td>{fancy ? `${mk.milestone ?? ''} Over Session` : sel.label}</td>
                              <td>
                                {fancy ? (
                                  <input className="input w-20 px-2 py-1.5 text-center font-black" type="number" step="1" min="1" max="1000"
                                    inputMode="numeric" placeholder="Runs"
                                    value={ratioRunsEdits[mk.id] ?? (mk.runsLine > 0 ? String(mk.runsLine) : '')}
                                    onChange={(e) => setRatioRunsEdits((prev) => ({ ...prev, [mk.id]: e.target.value }))}
                                    aria-label={`${mk.name} session runs`} />
                                ) : '—'}
                              </td>
                              <td>
                                <input className="input w-24 px-2 py-1.5 text-center font-bold" type="number" step="0.01" min="0"
                                  style={{ background: COLORS.back }}
                                  value={(sel.back || sel.yes) || ''}
                                  onChange={(e) => setBulkRatio(mk.id, idx, 'back', e.target.value)}
                                  aria-label={`${mk.name} ${sel.label} back`} />
                              </td>
                              <td>
                                <input className="input w-24 px-2 py-1.5 text-center font-bold" type="number" step="0.01" min="0"
                                  style={{ background: COLORS.lay }}
                                  value={(sel.lay || sel.no) || ''}
                                  onChange={(e) => setBulkRatio(mk.id, idx, 'lay', e.target.value)}
                                  aria-label={`${mk.name} ${sel.label} lay`} />
                              </td>
                              <td><StatusChip status={mk.status} /></td>
                            </tr>
                          ));
                        })}
                      </tbody>
                    </table>
                  </div>
                </section>
              ))}
            </div>
          </>,
        )}
      </div>
    );
  };

  /* ---------- 13. Result Management ---------- */
  const resultMatch = matches.find((m) => String(m.id) === resultMatchId);
  const resultMarket = resultMatch?.markets.find((mk) => String(mk.id) === resultMarketId);

  const settleMarket = () => {
    if (!resultMarket || !outcome) { toast('Select a match, market and result first.', 'error'); return; }
    const isAll = outcome === '__PASS__' || outcome === '__FAIL__';
    const outcomeLabel = isAll
      ? `ALL bets ${outcome === '__PASS__' ? 'PASS' : 'FAIL'}`
      : resultMarket.type === 'fancy'
        ? `${outcome} wins (${resultMarket.runsLine} runs)`
        : `${resultMarket.selections.find((s) => s.key === outcome)?.label || outcome} wins`;
    askConfirm({
      title: 'Confirm Final Result',
      body: `Settle “${resultMarket.name}${resultMarket.type === 'fancy' ? ` · ${resultMarket.runsLine} Runs` : ''}” for ${resultMatch?.teamA} vs ${resultMatch?.teamB} with result: ${outcomeLabel}? Winnings and losses are applied to user wallets immediately. This is final and cannot be undone.`,
      confirmLabel: 'Settle Market',
      danger: true,
      action: async () => {
        setSettling(true);
        try {
          const body = isAll
            ? { result: outcome === '__PASS__' ? 'PASS' : 'FAIL' }
            : { outcomeKey: outcome };
          const res = await post<Record<string, unknown>>(`/api/admin/markets/${resultMarket.id}/settle`, body);
          const count = res.settledCount ?? res.count ?? res.betsSettled ?? res.settled;
          toast(
            typeof count === 'number'
              ? `Market settled. ${count} bet${count === 1 ? '' : 's'} resolved.`
              : 'Market settled successfully.',
            'success',
          );
          setOutcome('');
          fetchMatches();
        } catch (err) { toast(errorMessage(err), 'error'); } finally { setSettling(false); }
      },
    });
  };

  const renderResultManagement = () => (
    <div className="fade-up">
      <SectionHeader title="Result Management" sub="Declare results and settle markets. Settlement is final." />
      {matchesGate(
        <div className="card max-w-3xl p-5">
          <div className="grid gap-4 sm:grid-cols-2">
            {matchSelect(resultMatchId, (v) => { setResultMatchId(v); setResultMarketId(''); setOutcome(''); })}
            <Field label="Select Market">
              <select className="input" value={resultMarketId} disabled={!resultMatch}
                onChange={(e) => { setResultMarketId(e.target.value); setOutcome(''); }}>
                <option value="">— Choose a market —</option>
                {(resultMatch?.markets || []).map((mk) => (
                  <option key={mk.id} value={mk.id}>
                    {mk.name}{mk.type === 'fancy' ? ` · ${mk.runsLine} Runs` : ''} — {mk.status}
                  </option>
                ))}
              </select>
            </Field>
          </div>

          {resultMarket && (
            <div className="mt-5">
              <p className="label">Winning Result</p>
              {resultMarket.status === 'settled' ? (
                <p className="rounded-xl bg-slate-50 px-4 py-3 text-sm font-medium text-slate-600">
                  This market is already settled.
                </p>
              ) : (
                <div className="grid gap-2.5 sm:grid-cols-2">
                  {resultMarket.type === 'fancy'
                    ? (['BACK', 'LAY'] as const).map((side) => (
                      <button key={side} type="button" onClick={() => setOutcome(side)}
                        className="flex items-center gap-2.5 rounded-xl border-2 px-4 py-3 text-left font-semibold transition"
                        style={outcome === side
                          ? { borderColor: COLORS.royal, background: side === 'BACK' ? COLORS.back : COLORS.lay, color: COLORS.navy }
                          : { borderColor: '#E2E8F0', color: '#334155' }}>
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2"
                          style={{ borderColor: outcome === side ? COLORS.royal : '#CBD5E1', background: outcome === side ? COLORS.royal : '#fff', color: '#fff' }}>
                          {outcome === side && <Icon name="check" size={12} />}
                        </span>
                        <span>
                          {side} wins
                          <span className="block text-xs font-medium opacity-75">
                            {side === 'BACK'
                              ? `Total reaches ${resultMarket.runsLine} runs or more`
                              : `Total stays below ${resultMarket.runsLine} runs`}
                          </span>
                        </span>
                      </button>
                    ))
                    : resultMarket.selections.map((sel) => (
                      <button key={sel.key} type="button" onClick={() => setOutcome(sel.key)}
                        className="flex items-center gap-2.5 rounded-xl border-2 px-4 py-3 text-left font-semibold transition"
                        style={outcome === sel.key
                          ? { borderColor: COLORS.royal, background: '#EAF2FB', color: COLORS.navy }
                          : { borderColor: '#E2E8F0', color: '#334155' }}>
                        <span className="flex h-5 w-5 items-center justify-center rounded-full border-2"
                          style={{ borderColor: outcome === sel.key ? COLORS.royal : '#CBD5E1', background: outcome === sel.key ? COLORS.royal : '#fff', color: '#fff' }}>
                          {outcome === sel.key && <Icon name="check" size={12} />}
                        </span>
                        {sel.label} wins
                      </button>
                    ))}
                  {resultMarket.type === 'fancy' && (
                    <>
                      <button type="button" onClick={() => setOutcome('__PASS__')}
                        className="flex items-center gap-2.5 rounded-xl border-2 px-4 py-3 text-left font-semibold transition"
                        style={outcome === '__PASS__'
                          ? { borderColor: COLORS.emerald, background: '#ECFDF5', color: '#065F46' }
                          : { borderColor: '#E2E8F0', color: '#334155' }}>
                        <Icon name="check" size={17} /> All Bets PASS
                      </button>
                      <button type="button" onClick={() => setOutcome('__FAIL__')}
                        className="flex items-center gap-2.5 rounded-xl border-2 px-4 py-3 text-left font-semibold transition"
                        style={outcome === '__FAIL__'
                          ? { borderColor: '#DC2626', background: '#FEF2F2', color: '#991B1B' }
                          : { borderColor: '#E2E8F0', color: '#334155' }}>
                        <Icon name="close" size={17} /> All Bets FAIL
                      </button>
                    </>
                  )}
                </div>
              )}
              <button type="button" className="btn btn-danger mt-5" disabled={!outcome || settling || resultMarket.status === 'settled'}
                onClick={settleMarket}>
                {settling ? <Spinner size={16} color="#fff" /> : <Icon name="flag" size={16} />} Settle Market
              </button>
              <p className="mt-2.5 text-sm text-slate-500">
                You will be asked to confirm. Settlement pays winners and closes the market permanently.
              </p>
            </div>
          )}
        </div>,
      )}
    </div>
  );

  /* ---------- 14. Wallet Management ---------- */
  const walletTarget = walletUsers.find((u) => String(u.id) === walletUserId);
  const renderWalletManagement = () => (
    <div className="fade-up">
      <SectionHeader title="Wallet Management" sub="Find a user and add, deduct, set or reset their balance." />
      <div className="card p-4">
        <div className="flex gap-2">
          <div className="relative flex-1">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400">
              <Icon name="search" size={17} />
            </span>
            <input aria-label="Search wallet users by name or mobile" className="input pl-10" placeholder="Search user by name or mobile…"
              value={walletSearch} onChange={(e) => setWalletSearch(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') searchWalletUsers(walletSearch); }} />
          </div>
          <button type="button" className="btn btn-royal" onClick={() => searchWalletUsers(walletSearch)} disabled={walletLoading}>
            {walletLoading ? <Spinner size={16} color="#fff" /> : <Icon name="search" size={16} />} Search
          </button>
        </div>
        {walletLoading ? <LoadingBlock label="Loading users…" />
          : walletUsers.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-500">No users found for this search.</p>
          ) : (
            <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {walletUsers.map((u) => (
                <button key={u.id} type="button" onClick={() => setWalletUserId(String(u.id))}
                  className="rounded-xl border-2 px-4 py-3 text-left transition"
                  style={walletUserId === String(u.id)
                    ? { borderColor: COLORS.royal, background: '#EAF2FB' }
                    : { borderColor: '#E2E8F0', background: '#fff' }}>
                  <span className="block truncate font-bold text-slate-800">{u.fullName}</span>
                  <span className="block text-sm text-slate-500">{u.countryCode} {u.mobile}</span>
                  <span className="mt-1 block font-bold" style={{ color: COLORS.royal }}>{inr(u.balancePaise)}</span>
                </button>
              ))}
            </div>
          )}
      </div>
      {walletTarget && (
        <div className="card mt-4 max-w-3xl p-5">
          <h3 className="font-bold" style={{ color: COLORS.navy }}>
            {walletTarget.fullName}
            <span className="ml-2 text-sm font-semibold text-slate-500">
              Balance {inr(walletTarget.balancePaise)} · {pts(walletTarget.balancePaise)}
            </span>
          </h3>
          <div className="mt-4">
            <WalletActionForm targetUser={walletTarget} toast={toast} askConfirm={askConfirm}
              onDone={() => searchWalletUsers(walletSearch)} />
          </div>
        </div>
      )}
    </div>
  );

  /* ---------- 15. Withdrawal Management ---------- */
  const decideWithdrawal = (w: Withdrawal, decision: 'approve' | 'reject') => {
    const note = (wdNotes[w.id] || '').trim();
    askConfirm({
      title: decision === 'approve' ? 'Approve Withdrawal' : 'Reject Withdrawal',
      body: decision === 'approve'
        ? `Approve ${inr(w.amountPaise)} withdrawal for ${w.userName || 'this user'} to ${w.destinationMasked}? The payout will be marked approved — payout pending provider.`
        : `Reject ${inr(w.amountPaise)} withdrawal for ${w.userName || 'this user'}? The amount will be refunded to their wallet immediately.`,
      confirmLabel: decision === 'approve' ? 'Approve' : 'Reject & Refund',
      danger: decision === 'reject',
      action: async () => {
        try {
          await post(`/api/admin/withdrawals/${w.id}/decision`, { decision, note });
          toast(decision === 'approve' ? 'Withdrawal approved.' : 'Withdrawal rejected and refunded.', 'success');
          loadWithdrawals();
        } catch (err) { toast(errorMessage(err), 'error'); }
      },
    });
  };

  const renderWithdrawals = () => {
    const rows = wdFilter === 'pending'
      ? withdrawals.filter((w) => w.status === 'PENDING')
      : withdrawals;
    const pendingCount = withdrawals.filter((w) => w.status === 'PENDING').length;
    return (
      <div className="fade-up">
        <SectionHeader title="Withdrawal Management" sub="Approve payouts or reject with an automatic refund." />
        <div className="mb-4 flex flex-wrap gap-2">
          <button type="button" className={`filter-chip ${wdFilter === 'pending' ? 'active' : ''}`}
            onClick={() => setWdFilter('pending')}>Pending ({pendingCount})</button>
          <button type="button" className={`filter-chip ${wdFilter === 'all' ? 'active' : ''}`}
            onClick={() => setWdFilter('all')}>All Withdrawals</button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={loadWithdrawals}>
            <Icon name="refresh" size={15} /> Refresh
          </button>
        </div>
        {wdLoading ? <LoadingBlock label="Loading withdrawals…" />
          : wdError ? <ErrorState message={wdError} onRetry={loadWithdrawals} />
          : rows.length === 0 ? (
            <EmptyState icon="bank" title={wdFilter === 'pending' ? 'No pending withdrawals' : 'No withdrawals yet'}
              body={wdFilter === 'pending' ? 'New withdrawal requests will appear here for review.' : undefined} />
          ) : (
            <div className="space-y-3">
              {rows.map((w) => (
                <section key={w.id} className="card p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-lg font-black" style={{ color: COLORS.navy }}>{inr(w.amountPaise)}</p>
                      <p className="text-sm font-semibold text-slate-700">
                        {w.userName || 'User'}{w.userMobile ? ` · ${w.userMobile}` : ''}
                      </p>
                      <p className="text-sm text-slate-500">
                        {w.method} · {w.destinationMasked} · {fmtDate(w.createdAt)}
                      </p>
                      {w.adminNote && <p className="mt-1 text-sm text-slate-500">Note: {w.adminNote}</p>}
                    </div>
                    <StatusChip status={w.status} />
                  </div>
                  {w.status === 'PENDING' && (
                    <div className="mt-3.5 flex flex-wrap items-center gap-2">
                      <input aria-label="Withdrawal note for the user" className="input min-w-52 flex-1" placeholder="Note for the user (optional)"
                        value={wdNotes[w.id] || ''}
                        onChange={(e) => setWdNotes((prev) => ({ ...prev, [w.id]: e.target.value }))} />
                      <button type="button" className="btn btn-emerald" onClick={() => decideWithdrawal(w, 'approve')}>
                        <Icon name="check" size={16} /> Approve
                      </button>
                      <button type="button" className="btn btn-danger" onClick={() => decideWithdrawal(w, 'reject')}>
                        <Icon name="close" size={16} /> Reject
                      </button>
                    </div>
                  )}
                </section>
              ))}
            </div>
          )}
      </div>
    );
  };

  /* ---------- 16. Transaction History ---------- */
  const renderTransactions = () => (
    <div className="fade-up">
      <SectionHeader title="Transaction History" sub="Search the wallet ledger across all users." />
      <div className="card p-4">
        <div className="flex flex-wrap gap-2">
          <div className="relative min-w-52 flex-1">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400">
              <Icon name="search" size={17} />
            </span>
            <input aria-label="Search transactions" className="input pl-10" placeholder="Search user, reference or note…"
              value={txSearch} onChange={(e) => setTxSearch(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') loadTransactions(); }} />
          </div>
          <input aria-label="Transaction type filter" className="input w-44" placeholder="Type filter" list="mb-tx-types"
            value={txType} onChange={(e) => setTxType(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') loadTransactions(); }} />
          <datalist id="mb-tx-types">
            {['welcome', 'bet', 'bet_win', 'bet_loss', 'withdrawal', 'withdrawal_refund', 'admin_credit', 'admin_debit'].map((t) => (
              <option key={t} value={t} />
            ))}
          </datalist>
          <button type="button" className="btn btn-royal" onClick={loadTransactions} disabled={txLoading}>
            {txLoading ? <Spinner size={16} color="#fff" /> : <Icon name="search" size={16} />} Search
          </button>
        </div>
      </div>
      <div className="card mt-4 overflow-hidden">
        {txLoading ? <LoadingBlock label="Loading transactions…" />
          : txError ? <ErrorState message={txError} onRetry={loadTransactions} />
          : transactions.length === 0 ? (
            <p className="px-5 py-8 text-center text-sm text-slate-500">No transactions match this search.</p>
          ) : (
            <div className="table-wrap">
              <table className="tbl min-w-[860px]">
                <thead><tr><th>User</th><th>Type</th><th>Amount</th><th>Balance After</th><th>Reference</th><th>Date</th></tr></thead>
                <tbody>
                  {transactions.map((t) => (
                    <tr key={t.id}>
                      <td className="font-medium">{t.userName || '—'}{t.userMobile && <span className="block text-xs text-slate-500">{t.userMobile}</span>}</td>
                      <td>{t.type}{t.note && <span className="block text-xs text-slate-500">{t.note}</span>}</td>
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
      </div>
    </div>
  );

  /* ---------- 17. Admin Activity Logs ---------- */
  const renderLogs = () => (
    <div className="fade-up">
      <SectionHeader title="Admin Activity Logs" sub="Audit trail of administrative actions." />
      <div className="card overflow-hidden">
        <div className="flex items-center justify-between px-5 pt-4">
          <h3 className="font-bold" style={{ color: COLORS.navy }}>Recent Activity</h3>
          <button type="button" className="btn btn-ghost btn-sm" onClick={loadLogs}>
            <Icon name="refresh" size={15} /> Refresh
          </button>
        </div>
        {logsLoading ? <LoadingBlock label="Loading logs…" />
          : logsError ? <div className="p-5"><ErrorState message={logsError} onRetry={loadLogs} /></div>
          : logs.length === 0 ? (
            <p className="px-5 py-8 text-center text-sm text-slate-500">No admin activity recorded yet.</p>
          ) : (
            <div className="table-wrap mt-2">
              <table className="tbl min-w-[640px]">
                <thead><tr><th>Action</th><th>Details</th><th>Date</th></tr></thead>
                <tbody>
                  {logs.map((log) => (
                    <tr key={log.id}>
                      <td className="font-semibold text-slate-800">{log.action}</td>
                      <td className="text-slate-600">{String(log.details ?? '')}</td>
                      <td className="whitespace-nowrap text-slate-500">{fmtDate(log.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
      </div>
    </div>
  );

  /* ---------- 18. Settings ---------- */
  const saveSettings = async () => {
    const paise = (v: string) => Math.round((parseFloat(v) || 0) * 100);
    setSavingSettings(true);
    try {
      await put('/api/admin/settings', {
        minWithdrawalPaise: paise(settingsForm.minWithdrawal),
        maxWithdrawalPaise: paise(settingsForm.maxWithdrawal),
        welcomeBalancePaise: paise(settingsForm.welcomeBalance),
        kycThresholdPaise: paise(settingsForm.kycThreshold),
        minStakePaise: paise(settingsForm.minStake),
        maxStakePaise: paise(settingsForm.maxStake),
        announcement: settingsForm.announcement.trim(),
      });
      toast('Settings saved successfully.', 'success');
      await refreshSettings();
    } catch (err) { toast(errorMessage(err), 'error'); } finally { setSavingSettings(false); }
  };

  const broadcast = async () => {
    const message = settingsForm.announcement.trim();
    if (!message) { toast('Enter an announcement message first.', 'error'); return; }
    setBroadcasting(true);
    try {
      await post('/api/admin/announce', { message });
      toast('Announcement broadcast to all users.', 'success');
      await refreshSettings();
    } catch (err) { toast(errorMessage(err), 'error'); } finally { setBroadcasting(false); }
  };

  const changeAdminPassword = async () => {
    if (!adminPw.current || adminPw.next.length < 6) {
      toast('Enter your current password and a new password of at least 6 characters.', 'error');
      return;
    }
    if (adminPw.next !== adminPw.confirm) { toast('New passwords do not match.', 'error'); return; }
    setChangingPw(true);
    try {
      await post('/api/admin/password', { currentPassword: adminPw.current, newPassword: adminPw.next });
      toast('Admin password changed successfully.', 'success');
      setAdminPw({ current: '', next: '', confirm: '' });
    } catch (err) { toast(errorMessage(err), 'error'); } finally { setChangingPw(false); }
  };

  const settingsField = (label: string, key: keyof typeof settingsForm, hint?: string) => (
    <Field label={label} hint={hint}>
      <input className="input" type="number" inputMode="decimal" min="0"
        value={settingsForm[key]}
        onChange={(e) => setSettingsForm((f) => ({ ...f, [key]: e.target.value }))} />
    </Field>
  );

  const renderSettings = () => (
    <div className="fade-up">
      <SectionHeader title="Settings" sub="Platform limits, welcome balance, announcement and admin password." />
      <div className="grid max-w-5xl gap-4">
        <section className="card p-5">
          <h3 className="font-bold" style={{ color: COLORS.navy }}>Limits &amp; Balances (₹)</h3>
          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {settingsField('Minimum Withdrawal', 'minWithdrawal')}
            {settingsField('Maximum Withdrawal', 'maxWithdrawal')}
            {settingsField('Welcome Balance', 'welcomeBalance', 'Credited to new accounts on sign up.')}
            {settingsField('KYC Threshold', 'kycThreshold', 'Withdrawals above this may require KYC.')}
            {settingsField('Minimum Stake', 'minStake')}
            {settingsField('Maximum Stake', 'maxStake')}
          </div>
          <button type="button" className="btn btn-royal mt-5" onClick={saveSettings} disabled={savingSettings}>
            {savingSettings ? <Spinner size={16} color="#fff" /> : <Icon name="check" size={16} />} Save Settings
          </button>
        </section>

        <section className="card p-5">
          <h3 className="flex items-center gap-2 font-bold" style={{ color: COLORS.navy }}>
            <Icon name="megaphone" size={18} /> Announcement
          </h3>
          <div className="mt-4">
            <Field label="Announcement Message" hint="Shown as a banner to all users. Leave empty and save to clear.">
              <textarea className="input" rows={3} placeholder="Type an announcement for all users…"
                value={settingsForm.announcement}
                onChange={(e) => setSettingsForm((f) => ({ ...f, announcement: e.target.value }))} />
            </Field>
          </div>
          <div className="mt-4 flex flex-wrap gap-2.5">
            <button type="button" className="btn btn-primary" onClick={broadcast} disabled={broadcasting}>
              {broadcasting ? <Spinner size={16} color="#fff" /> : <Icon name="megaphone" size={16} />} Broadcast Announcement
            </button>
            <button type="button" className="btn btn-outline" onClick={saveSettings} disabled={savingSettings}>
              Save With Settings
            </button>
          </div>
        </section>

        <section className="card p-5">
          <h3 className="flex items-center gap-2 font-bold" style={{ color: COLORS.navy }}>
            <Icon name="lock" size={18} /> Change Admin Password
          </h3>
          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            <Field label="Current Password">
              <input className="input" type="password" value={adminPw.current}
                onChange={(e) => setAdminPw({ ...adminPw, current: e.target.value })} autoComplete="current-password" />
            </Field>
            <Field label="New Password">
              <input className="input" type="password" value={adminPw.next}
                onChange={(e) => setAdminPw({ ...adminPw, next: e.target.value })} autoComplete="new-password" />
            </Field>
            <Field label="Confirm New Password">
              <input className="input" type="password" value={adminPw.confirm}
                onChange={(e) => setAdminPw({ ...adminPw, confirm: e.target.value })} autoComplete="new-password" />
            </Field>
          </div>
          <button type="button" className="btn btn-navy mt-4" onClick={changeAdminPassword} disabled={changingPw}>
            {changingPw ? <Spinner size={16} color="#fff" /> : <Icon name="check" size={16} />} Update Admin Password
          </button>
        </section>
      </div>
    </div>
  );

  /* ---------- shell ---------- */
  const currentLabel = SECTIONS.find((s) => s.id === section)?.label || 'Dashboard';

  return (
    <div className="min-h-dvh" style={{ background: COLORS.bg }}>
      {/* mobile overlay */}
      <button type="button" aria-label="Close admin menu"
        className={`fixed inset-0 z-40 bg-black/50 transition-opacity lg:hidden ${sidebarOpen ? 'opacity-100' : 'pointer-events-none opacity-0'}`}
        onClick={() => setSidebarOpen(false)} />

      {/* deep-navy sidebar */}
      <aside className={`fixed inset-y-0 left-0 z-50 flex w-64 flex-col pb-safe pt-safe shadow-2xl transition-transform duration-300 lg:translate-x-0 ${sidebarOpen ? 'translate-x-0' : '-translate-x-full'}`}
        style={{ background: `linear-gradient(180deg, ${COLORS.navy} 0%, #081426 100%)` }}>
        <div className="flex items-center justify-between border-b border-white/10 px-4 py-4">
          <Logo light size={38} />
          <button type="button" aria-label="Close admin menu" onClick={() => setSidebarOpen(false)}
            className="rounded-full p-1.5 text-blue-200 hover:bg-white/10 lg:hidden">
            <Icon name="close" size={20} />
          </button>
        </div>
        <div className="border-b border-white/10 px-5 py-3.5">
          <p className="truncate font-bold text-white">{user.fullName}</p>
          <p className="text-xs font-semibold uppercase tracking-wider text-sky-300">Administrator</p>
        </div>
        <nav className="thin-scroll flex-1 space-y-0.5 overflow-y-auto p-2.5">
          {SECTIONS.map((s) => (
            <button key={s.id} type="button" onClick={() => goSection(s.id)}
              className={`admin-link ${section === s.id ? 'active' : ''}`}>
              <Icon name={s.icon} size={18} className="shrink-0" />
              <span className="truncate">{s.label}</span>
            </button>
          ))}
        </nav>
        <div className="space-y-2 border-t border-white/10 p-3.5">
          <button type="button" className="btn btn-primary w-full" onClick={onPreview}>
            <Icon name="eye" size={16} /> Preview User Panel
          </button>
          <button type="button" className="btn w-full bg-white/10 text-white hover:bg-white/15" onClick={onLogout}>
            <Icon name="logout" size={16} /> Logout
          </button>
        </div>
      </aside>

      <div className="lg:pl-64">
        <header className="sticky top-0 z-30 flex items-center gap-2 border-b border-slate-200 bg-white px-3 pb-3 pt-safe shadow-sm sm:px-5">
          <button type="button" aria-label="Open admin menu" onClick={() => setSidebarOpen(true)}
            className="rounded-lg p-2 text-slate-700 hover:bg-slate-100 lg:hidden">
            <Icon name="menu" size={22} />
          </button>
          <h1 className="flex-1 truncate text-base font-black sm:text-lg" style={{ color: COLORS.navy }}>
            {currentLabel}
          </h1>
          <span className="hidden items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-bold sm:flex"
            style={{ background: '#EAF2FB', color: COLORS.navy }}>
            <Icon name="wallet" size={16} /> {inr(user.balancePaise)}
          </span>
          <button type="button" className="btn btn-outline btn-sm" onClick={onPreview}>
            <Icon name="eye" size={15} /> <span className="hidden sm:inline">Preview User Panel</span><span className="sm:hidden">Preview</span>
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onLogout} aria-label="Logout">
            <Icon name="logout" size={17} />
          </button>
        </header>

        <main className="mx-auto w-full max-w-6xl px-3 py-5 pb-14 sm:px-5">
          {section === 'dashboard' && renderDashboard()}
          {section === 'users' && renderUsers()}
          {section === 'add-match' && renderAddMatch()}
          {section === 'edit-matches' && renderEditMatches()}
          {section === 'match-management' && renderMatchManagement()}
          {section === 'score-management' && renderScoreManagement()}
          {section === 'match-winner' && renderFixedMarkets('match_winner', 'Match Winner')}
          {section === 'toss-winner' && renderFixedMarkets('toss_winner', 'Toss Winner')}
          {section === 'fancy-sessions' && renderFancySessions()}
          {section === 'first-innings' && renderInnings(1)}
          {section === 'second-innings' && renderInnings(2)}
          {section === 'ratio-management' && renderRatioManagement()}
          {section === 'result-management' && renderResultManagement()}
          {section === 'wallet-management' && renderWalletManagement()}
          {section === 'withdrawal-management' && renderWithdrawals()}
          {section === 'transaction-history' && renderTransactions()}
          {section === 'activity-logs' && renderLogs()}
          {section === 'settings' && renderSettings()}
        </main>
      </div>
    </div>
  );
}
