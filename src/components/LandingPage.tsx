import React from 'react';
import { CalendarDays, Globe, Play, Trophy, Users, Video } from 'lucide-react';
import { UI_TEXT } from '../game/i18n';
import { Language } from '../game/types';
import { BrandWordmark } from './BrandLogo';

interface LandingPageProps {
  lang: Language;
  onPlayNow: () => void;
  onToggleLanguage: () => void;
  onOpenOnline?: () => void;
  onlineConnected?: boolean;
}

/**
 * In-site landing page shown before the first match (and from the About
 * button afterwards). The live 3D stadium orbits behind it; returning
 * players skip it entirely via profile.landingSeen.
 */
export const LandingPage: React.FC<LandingPageProps> = ({ lang, onPlayNow, onToggleLanguage, onOpenOnline, onlineConnected }) => {
  const t = UI_TEXT[lang];
  const features = [
    { icon: Video, title: t.landingFeat3d, sub: t.landingFeat3dSub, color: 'text-emerald-400' },
    { icon: Trophy, title: t.landingFeatLeague, sub: t.landingFeatLeagueSub, color: 'text-amber-400' },
    { icon: CalendarDays, title: t.landingFeatDaily, sub: t.landingFeatDailySub, color: 'text-sky-400' },
    { icon: Users, title: t.landingFeatLeaders, sub: t.landingFeatLeadersSub, color: 'text-fuchsia-400' },
  ];
  return (
    <div className="fixed inset-0 z-40 overflow-y-auto menu-scroll bg-[#04120c]/72">
      <div className="landing-wrap mx-auto flex min-h-full w-full max-w-3xl flex-col items-center justify-center px-4 py-8 text-center">
        <button
          type="button"
          onClick={onToggleLanguage}
          className="landing-lang mb-5 flex items-center gap-1.5 self-end rounded-lg border border-sky-400/35 bg-sky-950/60 px-3 py-1.5 text-xs font-bold text-sky-100 hover:bg-sky-900/70"
        >
          <Globe className="h-4 w-4 text-sky-400" />
          <span>{lang === 'ar' ? 'English' : 'العربية'}</span>
        </button>

        <div className="landing-card rounded-3xl border border-emerald-400/25 bg-[#071a12]/88 px-5 py-7 shadow-2xl backdrop-blur-sm sm:px-10">
          <div className="flex justify-center">
            <BrandWordmark lang={lang} />
          </div>
          <p className="landing-tagline mx-auto mt-4 max-w-xl text-sm leading-relaxed text-slate-200 sm:text-base">
            {t.landingTagline}
          </p>

          <div className="landing-features mt-6 grid grid-cols-2 gap-2.5 text-start">
            {features.map((f) => (
              <div
                key={f.title}
                className="rounded-xl border border-white/10 bg-white/[0.04] px-3.5 py-3"
              >
                <f.icon className={`h-5 w-5 ${f.color}`} />
                <div className="mt-1.5 text-sm font-extrabold text-white">{f.title}</div>
                <div className="mt-0.5 text-[11px] leading-relaxed text-slate-400">{f.sub}</div>
              </div>
            ))}
          </div>

          <button
            type="button"
            onClick={onPlayNow}
            className="landing-play mt-7 flex w-full items-center justify-center gap-2.5 rounded-2xl bg-emerald-500 px-8 py-4 text-xl font-extrabold text-white shadow-[0_10px_36px_rgba(16,185,129,0.45)] transition-colors hover:bg-emerald-400 sm:w-auto sm:min-w-72"
          >
            <Play className="h-6 w-6" />
            <span>{t.landingPlayNow}</span>
          </button>
          {onOpenOnline && (
            <button
              type="button"
              onClick={onOpenOnline}
              className="mt-3 flex w-full items-center justify-center gap-2 rounded-2xl border border-sky-300/50 bg-sky-600/95 px-8 py-3 text-base font-extrabold text-white shadow-lg transition-colors hover:bg-sky-500 sm:w-auto sm:min-w-72"
            >
              🌐 {lang === 'ar' ? 'أونلاين ضد صديق' : 'Online vs Friend'}
              {onlineConnected ? ' • ✓' : ''}
            </button>
          )}
          <p className="landing-controls mt-4 text-[11px] font-semibold text-slate-400">{t.landingControls}</p>
        </div>
      </div>
    </div>
  );
};
