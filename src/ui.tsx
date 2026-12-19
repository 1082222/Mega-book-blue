import React from 'react';
import type { Bet, Toast } from './types';

export const COLORS = {
  navy: '#0B1C33',
  royal: '#1B4D89',
  darkBlue: '#143A68',
  primary: '#2563EB',
  emerald: '#0B8A4E',
  back: '#B8DDFB',
  lay: '#FAA9BA',
  bg: '#F3F5F8',
  ink: '#0F172A',
};

/** paise -> ₹ display (1 PTS = ₹1) */
export function inr(paise: number): string {
  const rupees = (paise || 0) / 100;
  const formatted = rupees.toLocaleString('en-IN', {
    minimumFractionDigits: Number.isInteger(rupees) ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return `₹${formatted}`;
}

export function pts(paise: number): string {
  return `${((paise || 0) / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })} PTS`;
}

export function fmtDate(iso: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-IN', {
    day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });
}

export function normalizeBet(b: Bet): Bet {
  return {
    ...b,
    matchLabel: b.matchLabel || b.match || 'Match',
    marketName: b.marketName || b.market || 'Market',
    selectionLabel: b.selectionLabel || b.selection || 'Selection',
  };
}

/* ---------------- Logo: stumps + bails + ball emblem, bold wordmark ---------------- */
export function LogoMark({ size = 42 }: { size?: number }) {
  const gradientId = React.useId().replace(/[^a-zA-Z0-9]/g, '');
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" role="img" aria-label="MEGA BOOK logo" className="shrink-0">
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#1B4D89" />
          <stop offset="100%" stopColor="#0B1C33" />
        </linearGradient>
      </defs>
      <rect x="1" y="1" width="46" height="46" rx="11" fill={`url(#${gradientId})`} />
      {/* stumps */}
      <rect x="11" y="15" width="4" height="22" rx="2" fill="#B8DDFB" />
      <rect x="18" y="15" width="4" height="22" rx="2" fill="#FFFFFF" />
      <rect x="25" y="15" width="4" height="22" rx="2" fill="#B8DDFB" />
      {/* bails */}
      <rect x="12" y="11" width="7" height="3.2" rx="1.6" fill="#7DD3FC" />
      <rect x="21.5" y="11" width="7" height="3.2" rx="1.6" fill="#7DD3FC" />
      {/* pitch line */}
      <rect x="8" y="38.5" width="24" height="2" rx="1" fill="#2563EB" />
      {/* ball with seam */}
      <circle cx="35" cy="33" r="8" fill="#FFFFFF" />
      <path d="M30.5 27.5c3.2 3.4 3.2 7.6 0 11" fill="none" stroke="#1B4D89" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M39.5 27.5c-3.2 3.4-3.2 7.6 0 11" fill="none" stroke="#1B4D89" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

export function Logo({ light = false, size = 42 }: { light?: boolean; size?: number }) {
  return (
    <span className="inline-flex items-center gap-2.5 select-none">
      <LogoMark size={size} />
      <span className="leading-none">
        <span
          className="block font-black tracking-tight"
          style={{ fontSize: size * 0.46, color: light ? '#FFFFFF' : COLORS.navy }}
        >
          MEGA{' '}
          <span style={{ color: light ? '#7DD3FC' : COLORS.royal }}>BOOK</span>
        </span>
        <span
          className="block font-bold"
          style={{
            fontSize: Math.max(8, size * 0.2),
            letterSpacing: '0.32em',
            marginTop: 3,
            color: light ? '#B8DDFB' : '#64748B',
          }}
        >
          CRICKET EXCHANGE
        </span>
      </span>
    </span>
  );
}

/* ---------------- inline SVG icons ---------------- */
const ICON_PATHS: Record<string, React.ReactNode> = {
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  bell: <path d="M18 9a6 6 0 1 0-12 0c0 6-2 7-2 7h16s-2-1-2-7ZM10 20a2.2 2.2 0 0 0 4 0" />,
  user: <><circle cx="12" cy="8" r="4" /><path d="M4 21c1.5-4 5-6 8-6s6.5 2 8 6" /></>,
  search: <><circle cx="11" cy="11" r="7" /><path d="m20 20-3.8-3.8" /></>,
  cricket: <><circle cx="12" cy="12" r="9" /><path d="M6 5c3.5 4 3.5 10 0 14M18 5c-3.5 4-3.5 10 0 14" /></>,
  wallet: <><rect x="3" y="6" width="18" height="14" rx="3" /><path d="M3 10h18M16.5 15.5h.01" /></>,
  settings: <><circle cx="12" cy="12" r="3.2" /><path d="M12 2.8v3M12 18.2v3M2.8 12h3M18.2 12h3M5.5 5.5l2.1 2.1M16.4 16.4l2.1 2.1M18.5 5.5l-2.1 2.1M7.6 16.4l-2.1 2.1" /></>,
  logout: <path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 8l-4 4 4 4M6 12h11" />,
  login: <path d="M9 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h3M14 8l4 4-4 4M18 12H7" />,
  chevron: <path d="m9 5 7 7-7 7" />,
  chevronDown: <path d="m5 9 7 7 7-7" />,
  check: <path d="m4.5 12.5 5 5 10-11" />,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3.5 2" /></>,
  list: <path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01" />,
  shield: <path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6l7-3Z" />,
  trophy: <path d="M8 4h8v5a4 4 0 0 1-8 0V4ZM8 5H5a3 3 0 0 0 3 4M16 5h3a3 3 0 0 1-3 4M12 13v4M8.5 21h7M10 17h4l.7 4H9.3L10 17Z" />,
  chart: <path d="M4 20V10M10 20V4M16 20v-8M21 20H3" />,
  users: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c1.2-3.4 4-5 6.5-5s5.3 1.6 6.5 5M16 5a3.5 3.5 0 0 1 0 6.6M18.5 15.4c1.6.7 2.7 2.2 3.3 4.6" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  edit: <path d="M16.5 4.5a2.1 2.1 0 0 1 3 3L8 19l-4 1 1-4L16.5 4.5Z" />,
  target: <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="1.2" /></>,
  refresh: <path d="M20 12a8 8 0 1 1-2.3-5.6M20 3v5h-5" />,
  eye: <><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" /><circle cx="12" cy="12" r="3" /></>,
  lock: <><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></>,
  history: <path d="M3.5 12a8.5 8.5 0 1 1 2.5 6M3.5 12H7M3.5 12l1-3.5M12 8v4.5l3 2" />,
  megaphone: <path d="m3 11 14-6v14L3 13v-2ZM7 13v5a2 2 0 0 0 4 0v-3.5M20.5 9.5a4 4 0 0 1 0 5" />,
  scale: <path d="M12 3v18M6 21h12M12 6H5m7 0h7M5 6l-2.5 6a3.5 3.5 0 0 0 5 0L5 6Zm14 0-2.5 6a3.5 3.5 0 0 0 5 0L19 6Z" />,
  flag: <path d="M5 21V4c4-2 7 2 14 0v9c-7 2-10-2-14 0" />,
  layers: <path d="m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5" />,
  inbox: <path d="M3 13l3-8h12l3 8v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-6Zm0 0h6l1.5 2.5h3L15 13h6" />,
  bank: <path d="m3 9 9-6 9 6M4 9v10M20 9v10M8.5 9v10M15.5 9v10M2.5 21h19" />,
  home: <path d="m4 11 8-7 8 7M6 9.5V21h12V9.5" />,
};

export function Icon({ name, size = 20, className = '' }: { name: string; size?: number; className?: string }) {
  return (
    <svg
      width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true"
    >
      {ICON_PATHS[name] || ICON_PATHS.cricket}
    </svg>
  );
}

/* ---------------- shared bits ---------------- */
export function Spinner({ size = 22, color = COLORS.royal }: { size?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className="animate-spin" aria-label="Loading">
      <circle cx="12" cy="12" r="10" fill="none" stroke="#D7E6F5" strokeWidth="3" />
      <path d="M22 12a10 10 0 0 0-10-10" fill="none" stroke={color} strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

export function LoadingBlock({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-14 text-slate-500">
      <Spinner size={30} />
      <p className="text-sm font-medium">{label}</p>
    </div>
  );
}

export function SkeletonCards({ count = 3 }: { count?: number }) {
  return (
    <div className="space-y-3" aria-hidden="true">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="card p-4 space-y-3">
          <div className="skeleton h-4 w-1/3" />
          <div className="skeleton h-5 w-2/3" />
          <div className="flex gap-2">
            <div className="skeleton h-11 flex-1" />
            <div className="skeleton h-11 flex-1" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function EmptyState({ icon = 'inbox', title, body, action }: {
  icon?: string; title: string; body?: string; action?: React.ReactNode;
}) {
  return (
    <div className="card flex flex-col items-center justify-center text-center px-6 py-12">
      <span className="flex h-14 w-14 items-center justify-center rounded-full" style={{ background: '#EAF2FB', color: COLORS.royal }}>
        <Icon name={icon} size={28} />
      </span>
      <h3 className="mt-4 font-bold text-slate-800">{title}</h3>
      {body && <p className="mt-1 max-w-sm text-sm text-slate-500">{body}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="card flex flex-col items-center justify-center text-center px-6 py-12">
      <span className="flex h-14 w-14 items-center justify-center rounded-full bg-red-50 text-red-600">
        <Icon name="refresh" size={26} />
      </span>
      <h3 className="mt-4 font-bold text-slate-800">Something went wrong</h3>
      <p className="mt-1 max-w-sm text-sm text-slate-500">{message}</p>
      <button type="button" className="btn btn-royal mt-4" onClick={onRetry}>Try again</button>
    </div>
  );
}

export function StatusChip({ status }: { status: string }) {
  const s = (status || '').toUpperCase();
  let bg = '#E2E8F0'; let fg = '#334155';
  if (s === 'IN-PLAY' || s === 'ACTIVE' || s === 'APPROVED' || s === 'PASS') { bg = '#D1FAE5'; fg = '#065F46'; }
  else if (s === 'PENDING' || s === 'UPCOMING') { bg = '#DBEAFE'; fg = '#1E40AF'; }
  else if (s === 'FAIL' || s === 'REJECTED' || s === 'INACTIVE') { bg = '#FEE2E2'; fg = '#991B1B'; }
  else if (s === 'SUSPENDED' || s === 'LOCKED') { bg = '#FEF3C7'; fg = '#92400E'; }
  else if (s === 'COMPLETED' || s === 'SETTLED') { bg = '#E0E7FF'; fg = '#3730A3'; }
  return (
    <span className="chip" style={{ background: bg, color: fg }}>
      {s === 'IN-PLAY' && <span className="live-dot inline-block h-1.5 w-1.5 rounded-full" style={{ background: COLORS.emerald }} />}
      {status}
    </span>
  );
}

export function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <div>
      <label className="block">
        <span className="label">{label}</span>
        {children}
      </label>
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}

export function Toasts({ toasts, dismiss }: { toasts: Toast[]; dismiss: (id: number) => void }) {
  return (
    <div className="pointer-events-none fixed inset-x-0 top-3 z-[90] flex flex-col items-center gap-2 px-4">
      {toasts.map((t) => (
        <button
          key={t.id}
          type="button"
          onClick={() => dismiss(t.id)}
          className="toast-in pointer-events-auto flex max-w-md items-start gap-2.5 rounded-xl px-4 py-3 text-left text-sm font-medium text-white shadow-lg"
          style={{ background: t.kind === 'error' ? '#B91C1C' : t.kind === 'success' ? COLORS.emerald : COLORS.navy }}
        >
          <Icon name={t.kind === 'error' ? 'close' : t.kind === 'success' ? 'check' : 'bell'} size={17} className="mt-0.5 shrink-0" />
          <span>{t.message}</span>
        </button>
      ))}
    </div>
  );
}

export interface ConfirmState {
  title: string;
  body: string;
  confirmLabel?: string;
  danger?: boolean;
  action: () => void | Promise<void>;
}

export function ConfirmModal({ confirm, close }: { confirm: ConfirmState; close: () => void }) {
  const [busy, setBusy] = React.useState(false);
  const run = async () => {
    setBusy(true);
    try {
      await confirm.action();
      close();
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4" role="dialog" aria-modal="true">
      <div className="sheet-in w-full max-w-md rounded-t-2xl bg-white p-5 shadow-2xl sm:rounded-2xl">
        <h3 className="text-lg font-bold" style={{ color: COLORS.navy }}>{confirm.title}</h3>
        <p className="mt-2 text-sm leading-relaxed text-slate-600">{confirm.body}</p>
        <div className="mt-5 flex gap-3">
          <button type="button" className="btn btn-outline flex-1" onClick={close} disabled={busy}>Cancel</button>
          <button
            type="button"
            className={`btn flex-1 ${confirm.danger ? 'btn-danger' : 'btn-royal'}`}
            onClick={run}
            disabled={busy}
          >
            {busy ? <Spinner size={16} color="#fff" /> : null}
            {confirm.confirmLabel || 'Confirm'}
          </button>
        </div>
      </div>
    </div>
  );
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/50 sm:items-center sm:p-4" role="dialog" aria-modal="true">
      <div className="sheet-in max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl">
        <div className="sticky top-0 flex items-center justify-between border-b border-slate-100 bg-white px-5 py-4">
          <h3 className="font-bold" style={{ color: COLORS.navy }}>{title}</h3>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-full p-1.5 text-slate-500 hover:bg-slate-100">
            <Icon name="close" size={20} />
          </button>
        </div>
        <div className="px-5 py-4">{children}</div>
      </div>
    </div>
  );
}
