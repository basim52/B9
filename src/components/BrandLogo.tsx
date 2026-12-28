import React from 'react';

/**
 * Unified «ملعب الأبطال 3D / Champions Pitch 3D» mark: an emerald shield
 * with a gold ball and star. Same artwork as public/favicon.svg.
 */
export const BrandLogo: React.FC<{ size?: number; className?: string }> = ({
  size = 40,
  className,
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 64 64"
    className={className}
    role="img"
    aria-label="Champions Pitch 3D"
  >
    <defs>
      <linearGradient id="cp-shield" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#10b981" />
        <stop offset="100%" stopColor="#065f46" />
      </linearGradient>
    </defs>
    <path
      d="M32 3 56 10v20c0 15-10 25-24 31C18 55 8 45 8 30V10Z"
      fill="url(#cp-shield)"
      stroke="#facc15"
      strokeWidth="3"
      strokeLinejoin="round"
    />
    <path d="M8 24h48" stroke="#facc15" strokeWidth="2" opacity="0.55" />
    <circle cx="32" cy="34" r="13" fill="#f8fafc" stroke="#0f172a" strokeWidth="2" />
    <polygon points="32,27 38,31.5 35.7,38.5 28.3,38.5 26,31.5" fill="#0f172a" />
    <path
      d="M32 21v6M45 34h-7M19 34h7M38 45l-2.3-6.5M26 45l2.3-6.5"
      stroke="#0f172a"
      strokeWidth="2"
      strokeLinecap="round"
    />
    <polygon
      points="32,8.5 33.6,12.4 37.8,12.7 34.6,15.4 35.6,19.5 32,17.2 28.4,19.5 29.4,15.4 26.2,12.7 30.4,12.4"
      fill="#facc15"
    />
  </svg>
);

export const BrandWordmark: React.FC<{ lang: 'ar' | 'en'; compact?: boolean }> = ({
  lang,
  compact = false,
}) => (
  <span className="flex items-center gap-2.5">
    <BrandLogo size={compact ? 34 : 44} className="shrink-0 drop-shadow" />
    <span className="leading-tight">
      <span className={`block font-extrabold tracking-tight text-white ${compact ? 'text-sm sm:text-lg' : 'text-2xl sm:text-3xl'}`}>
        {lang === 'ar' ? 'ملعب الأبطال 3D' : 'Champions Pitch 3D'}
      </span>
      {!compact && (
        <span className="block text-xs font-bold text-emerald-300 sm:text-sm">
          {lang === 'ar' ? 'Champions Pitch 3D' : 'ملعب الأبطال 3D'}
        </span>
      )}
    </span>
  </span>
);
