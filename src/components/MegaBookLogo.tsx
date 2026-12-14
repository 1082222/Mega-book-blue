interface MegaBookLogoProps {
  variant?: 'light' | 'dark' | 'compact';
  className?: string;
}

export function MegaBookLogo({ variant = 'light', className = '' }: MegaBookLogoProps) {
  const isDarkBg = variant === 'dark';
  const isCompact = variant === 'compact';

  return (
    <div className={`inline-flex items-center gap-2 shrink-0 select-none ${className}`}>
      <svg
        width={isCompact ? 30 : 36}
        height={isCompact ? 30 : 36}
        viewBox="0 0 40 40"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        {/* Executive Navy Cricket Shield */}
        <rect
          x="2"
          y="2"
          width="36"
          height="36"
          rx="10"
          fill="#0B1C33"
          stroke={isDarkBg ? '#60A5FA' : '#1B4D89'}
          strokeWidth="1.5"
        />
        {/* Stylized Three Stumps */}
        <rect x="13" y="10" width="2.5" height="19" rx="1.25" fill="#FFFFFF" opacity="0.94" />
        <rect x="18.75" y="10" width="2.5" height="19" rx="1.25" fill="#FFFFFF" opacity="0.94" />
        <rect x="24.5" y="10" width="2.5" height="19" rx="1.25" fill="#FFFFFF" opacity="0.94" />
        {/* Royal Blue Bails */}
        <rect x="12" y="8" width="7.2" height="2.4" rx="1.2" fill="#3B82F6" />
        <rect x="20.8" y="8" width="7.2" height="2.4" rx="1.2" fill="#3B82F6" />
        {/* Dynamic Royal Blue Cricket Ball with Seam */}
        <circle cx="27" cy="26" r="8.5" fill="#2563EB" stroke="#0B1C33" strokeWidth="2" />
        <path
          d="M22.2 22.8C24.5 24.4 26.8 26.7 28.4 29.8"
          stroke="#FFFFFF"
          strokeWidth="1.4"
          strokeLinecap="round"
          strokeDasharray="2 2"
        />
        <path
          d="M24.2 20.8C26.5 22.4 28.8 24.7 30.4 27.8"
          stroke="#FFFFFF"
          strokeWidth="1.4"
          strokeLinecap="round"
          strokeDasharray="2 2"
        />
      </svg>

      <span className="inline-flex items-baseline gap-1 font-extrabold tracking-tight leading-none whitespace-nowrap">
        <span
          className={`${isCompact ? 'text-lg' : 'text-xl'} ${
            isDarkBg ? 'text-white' : 'text-[#0B1C33]'
          }`}
          style={{ fontFamily: 'var(--font-display)' }}
        >
          MEGA
        </span>
        <span
          className={`${isCompact ? 'text-lg' : 'text-xl'} ${
            isDarkBg ? 'text-[#60A5FA]' : 'text-[#1B4D89]'
          }`}
          style={{ fontFamily: 'var(--font-display)' }}
        >
          BOOK
        </span>
      </span>
    </div>
  );
}
