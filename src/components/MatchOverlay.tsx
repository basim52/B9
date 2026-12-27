import React, { useState } from 'react';
import {
  Award,
  BookOpen,
  Globe,
  Mic,
  MicOff,
  Play,
  RotateCcw,
  Shield,
  Trophy,
  User,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  getClubCity,
  getClubName,
  getPlayerName,
  getRoleLabel,
  UI_TEXT,
} from '../game/i18n';
import {
  CareerProfile,
  ClubKit,
  CLUBS,
  DifficultyLevel,
  GameHudSnapshot,
  Language,
  StadiumLighting,
} from '../game/types';

interface MatchOverlayProps {
  hud: GameHudSnapshot;
  lang: Language;
  profile: CareerProfile;
  showRulesModal: boolean;
  muted: boolean;
  commentatorEnabled: boolean;
  onToggleLanguage: () => void;
  onToggleCommentator: () => void;
  onCloseRules: () => void;
  onToggleMute: () => void;
  onStartMatch: (
    home: ClubKit,
    away: ClubKit,
    difficulty: DifficultyLevel,
    halfMinutes: 2 | 3 | 5,
  ) => void;
  onUpdateProfile: (next: CareerProfile) => void;
  onLightingChange: (mode: StadiumLighting) => void;
  onStartSecondHalf: () => void;
  onResumePause: () => void;
  onReturnToMenu: () => void;
}

export const MatchOverlay: React.FC<MatchOverlayProps> = ({
  hud,
  lang,
  profile,
  showRulesModal,
  muted,
  commentatorEnabled,
  onToggleLanguage,
  onToggleCommentator,
  onCloseRules,
  onToggleMute,
  onStartMatch,
  onUpdateProfile,
  onLightingChange,
  onStartSecondHalf,
  onResumePause,
  onReturnToMenu,
}) => {
  const t = UI_TEXT[lang];
  const [activeTab, setActiveTab] = useState<'match' | 'profile' | 'rules'>('match');
  const [homeClubId, setHomeClubId] = useState<string>(profile.selectedClubId || CLUBS[0].id);
  const [awayClubId, setAwayClubId] = useState<string>(
    CLUBS.find((c) => c.id !== (profile.selectedClubId || CLUBS[0].id))?.id || CLUBS[2].id,
  );
  const [difficulty, setDifficulty] = useState<DifficultyLevel>(profile.difficulty);
  const [halfMinutes, setHalfMinutes] = useState<2 | 3 | 5>(profile.preferredHalfMinutes);
  const [managerInput, setManagerInput] = useState<string>(profile.managerName);

  const selectedHome = CLUBS.find((c) => c.id === homeClubId) || CLUBS[0];
  const selectedAway = CLUBS.find((c) => c.id === awayClubId) || CLUBS[2];

  const handleLaunchMatch = () => {
    const updated: CareerProfile = {
      ...profile,
      managerName: managerInput.trim() || profile.managerName,
      selectedClubId: selectedHome.id,
      difficulty,
      preferredHalfMinutes: halfMinutes,
    };
    onUpdateProfile(updated);
    onStartMatch(selectedHome, selectedAway, difficulty, halfMinutes);
  };

  const handleSaveProfile = () => {
    onUpdateProfile({
      ...profile,
      managerName: managerInput.trim() || (lang === 'ar' ? 'المدرب البطل' : 'Champion Manager'),
      selectedClubId: selectedHome.id,
      difficulty,
      preferredHalfMinutes: halfMinutes,
    });
  };

  // 1. Rules Reference Modal (can open during live match too)
  if (showRulesModal) {
    return (
      <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/75 p-4">
        <div className="max-h-[88vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-white/15 bg-[#0c1424] p-6 text-slate-100 shadow-2xl">
          <div className="flex items-center justify-between border-b border-white/10 pb-4">
            <div>
              <h2 className="text-xl font-extrabold text-white">{t.rulesModalTitle}</h2>
              <p className="mt-0.5 text-xs text-slate-400">{t.rulesModalSub}</p>
            </div>
            <button
              type="button"
              onClick={onCloseRules}
              className="flex h-9 w-9 items-center justify-center rounded-lg bg-white/10 text-slate-200 hover:bg-white/20"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="mt-5 grid gap-5 sm:grid-cols-2">
            <div className="space-y-3">
              <h3 className="text-sm font-bold text-emerald-400">{t.activeRulesHeading}</h3>
              <ul className="space-y-2.5 text-xs leading-relaxed text-slate-300">
                {t.ruleList.map((rule) => (
                  <li key={rule.title}>
                    <strong className="text-white">{rule.title}</strong> {rule.body}
                  </li>
                ))}
              </ul>
            </div>

            <div className="space-y-3">
              <h3 className="text-sm font-bold text-amber-400">{t.controlsHeading}</h3>
              <div className="space-y-2 text-xs text-slate-300">
                {t.controlList.map((ctrl, idx) => (
                  <div
                    key={ctrl.label}
                    className={`flex items-center justify-between ${
                      idx < t.controlList.length - 1 ? 'border-b border-white/10 pb-1.5' : ''
                    }`}
                  >
                    <span>{ctrl.label}</span>
                    <span className={`font-bold ${ctrl.color}`}>{ctrl.value}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="mt-6 flex justify-end">
            <button
              type="button"
              onClick={onCloseRules}
              className="rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-emerald-500"
            >
              {t.gotItReturn}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // 2. Pause Overlay
  if (
    hud.isPaused &&
    hud.phase !== 'menu' &&
    hud.phase !== 'halftime' &&
    hud.phase !== 'fulltime'
  ) {
    return (
      <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/70 p-4">
        <div className="w-full max-w-md rounded-xl border border-white/15 bg-[#0c1424] p-6 text-center shadow-2xl">
          <h2 className="text-2xl font-extrabold text-white">{t.pausedTitle}</h2>
          <p className="mt-1 text-sm text-slate-400">
            {getClubName(hud.homeClub, lang)} {hud.homeStats.goals} - {hud.awayStats.goals}{' '}
            {getClubName(hud.awayClub, lang)}
          </p>
          <div className="mt-6 flex flex-col gap-2.5">
            <button
              type="button"
              onClick={onResumePause}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 py-3 text-sm font-bold text-white hover:bg-emerald-500"
            >
              <Play className="h-4 w-4" />
              <span>{t.resumePlay}</span>
            </button>
            <button
              type="button"
              onClick={onReturnToMenu}
              className="flex w-full items-center justify-center gap-2 rounded-lg border border-white/15 bg-white/5 py-3 text-sm font-semibold text-slate-200 hover:bg-white/10"
            >
              <RotateCcw className="h-4 w-4" />
              <span>{t.backToMenu}</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // 3. Half-Time & Full-Time Broadcast Stats Summary
  if (hud.phase === 'halftime' || hud.phase === 'fulltime') {
    const totalPoss = Math.max(1, hud.homeStats.possessionTicks + hud.awayStats.possessionTicks);
    const homePoss = Math.round((hud.homeStats.possessionTicks / totalPoss) * 100);
    const awayPoss = 100 - homePoss;

    const statRows = [
      { label: t.statPossession, home: `${homePoss}%`, away: `${awayPoss}%` },
      {
        label: t.statShots,
        home: `${hud.homeStats.shots} (${hud.homeStats.shotsOnTarget})`,
        away: `${hud.awayStats.shots} (${hud.awayStats.shotsOnTarget})`,
      },
      {
        label: t.statPasses,
        home: hud.homeStats.passesCompleted,
        away: hud.awayStats.passesCompleted,
      },
      { label: t.statCorners, home: hud.homeStats.corners, away: hud.awayStats.corners },
      { label: t.statOffsides, home: hud.homeStats.offsides, away: hud.awayStats.offsides },
      { label: t.statFouls, home: hud.homeStats.fouls, away: hud.awayStats.fouls },
      {
        label: t.statCards,
        home: `${hud.homeStats.yellowCards} / ${hud.homeStats.redCards}`,
        away: `${hud.awayStats.yellowCards} / ${hud.awayStats.redCards}`,
      },
      { label: t.statSaves, home: hud.homeStats.saves, away: hud.awayStats.saves },
    ];

    const verdict =
      hud.homeStats.goals > hud.awayStats.goals
        ? t.verdictWin
        : hud.homeStats.goals < hud.awayStats.goals
          ? t.verdictLoss
          : t.verdictDraw;

    return (
      <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/78 p-4">
        <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-white/15 bg-[#0c1424] p-6 shadow-2xl">
          <div className="text-center">
            <div className="text-xs font-semibold text-emerald-400">
              {hud.phase === 'halftime' ? t.halftimeTag : t.fulltimeTag}
            </div>
            <h2 className="mt-1 text-2xl font-extrabold text-white">
              {hud.phase === 'halftime' ? t.halftimeResult : verdict}
            </h2>

            <div className="mt-4 flex items-center justify-center gap-6 rounded-lg bg-black/40 px-6 py-4">
              <div className="text-center">
                <div
                  className="mx-auto mb-1.5 h-3 w-12 rounded-sm"
                  style={{ backgroundColor: hud.homeClub.primaryColor }}
                />
                <div className="text-base font-bold text-white">
                  {getClubName(hud.homeClub, lang)}
                </div>
              </div>
              <div className="font-scoreboard text-4xl font-extrabold text-white">
                {hud.homeStats.goals} - {hud.awayStats.goals}
              </div>
              <div className="text-center">
                <div
                  className="mx-auto mb-1.5 h-3 w-12 rounded-sm"
                  style={{ backgroundColor: hud.awayClub.primaryColor }}
                />
                <div className="text-base font-bold text-white">
                  {getClubName(hud.awayClub, lang)}
                </div>
              </div>
            </div>
          </div>

          <div className="mt-5 divide-y divide-white/10 text-xs">
            {statRows.map((row) => (
              <div key={row.label} className="grid grid-cols-3 items-center py-2">
                <span className="font-scoreboard text-start font-bold text-white">{row.home}</span>
                <span className="text-center text-slate-400">{row.label}</span>
                <span className="font-scoreboard text-end font-bold text-white">{row.away}</span>
              </div>
            ))}
          </div>

          {hud.events.length > 0 && (
            <div className="mt-5 border-t border-white/10 pt-4">
              <div className="mb-2 text-xs font-bold text-slate-300">{t.highlightsTitle}</div>
              <div className="max-h-28 space-y-1.5 overflow-y-auto text-xs text-slate-300">
                {hud.events.slice(0, 6).map((ev) => (
                  <div key={ev.id} className="flex items-center justify-between">
                    <span>{ev.description}</span>
                    <span className="font-scoreboard text-slate-500">{ev.minute}'</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="mt-6 flex flex-wrap justify-center gap-3">
            {hud.phase === 'halftime' ? (
              <button
                type="button"
                onClick={onStartSecondHalf}
                className="flex items-center gap-2 rounded-lg bg-emerald-600 px-6 py-3 text-sm font-bold text-white hover:bg-emerald-500"
              >
                <Play className="h-4 w-4" />
                <span>{t.startSecondHalf}</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() =>
                    onStartMatch(hud.homeClub, hud.awayClub, difficulty, halfMinutes)
                  }
                  className="flex items-center gap-2 rounded-lg bg-emerald-600 px-6 py-3 text-sm font-bold text-white hover:bg-emerald-500"
                >
                  <RotateCcw className="h-4 w-4" />
                  <span>{t.rematch}</span>
                </button>
                <button
                  type="button"
                  onClick={onReturnToMenu}
                  className="rounded-lg border border-white/15 bg-white/5 px-6 py-3 text-sm font-semibold text-slate-200 hover:bg-white/10"
                >
                  {t.clubAndMenu}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    );
  }

  // 4. Main Pre-Match Menu & Club Profile over live orbiting 3D stadium
  if (hud.phase !== 'menu') return null;

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#060b14]/62 p-4">
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#0b1322]/96 shadow-2xl">
        {/* Top Header Bar */}
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 px-5 py-4 sm:px-6">
          <div className="text-lg font-extrabold tracking-tight text-white whitespace-nowrap shrink-0 sm:text-xl">
            {t.brand}
          </div>

          <nav className="flex items-center gap-1 rounded-lg bg-black/35 p-1">
            <button
              type="button"
              onClick={() => setActiveTab('match')}
              className={`rounded-md px-3 py-1.5 text-xs font-bold transition-colors whitespace-nowrap ${
                activeTab === 'match'
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              {t.tabMatch}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('profile')}
              className={`rounded-md px-3 py-1.5 text-xs font-bold transition-colors whitespace-nowrap ${
                activeTab === 'profile'
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              {t.tabProfile}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('rules')}
              className={`rounded-md px-3 py-1.5 text-xs font-bold transition-colors whitespace-nowrap ${
                activeTab === 'rules'
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              {t.tabRules}
            </button>
          </nav>

          {/* Language Switcher (AR / EN) */}
          <button
            type="button"
            onClick={onToggleLanguage}
            className="flex items-center gap-1.5 rounded-lg border border-sky-400/35 bg-sky-950/50 px-3 py-1.5 text-xs font-bold text-sky-100 transition-colors hover:bg-sky-900/60 whitespace-nowrap shrink-0"
          >
            <Globe className="h-4 w-4 text-sky-400" />
            <span>{lang === 'ar' ? 'English' : 'العربية'}</span>
          </button>
        </header>

        {/* Scrollable Panel Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6">
          {activeTab === 'match' && (
            <div className="space-y-6">
              {/* Hero Lead-in + Audio/Commentator Quick Toggles */}
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <h1 className="text-2xl font-extrabold text-white sm:text-3xl">
                    {t.heroTitle}
                  </h1>
                  <p className="mt-1 text-sm text-slate-400">{t.heroSubtitle}</p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onToggleCommentator}
                    className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                      commentatorEnabled
                        ? 'border-emerald-400/40 bg-emerald-950/50 text-emerald-200'
                        : 'border-white/10 bg-white/5 text-slate-400'
                    }`}
                  >
                    {commentatorEnabled ? (
                      <Mic className="h-3.5 w-3.5 text-emerald-400" />
                    ) : (
                      <MicOff className="h-3.5 w-3.5 text-rose-400" />
                    )}
                    <span>{commentatorEnabled ? t.commentatorOn : t.commentatorOff}</span>
                  </button>

                  <button
                    type="button"
                    onClick={onToggleMute}
                    className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-white/10 whitespace-nowrap"
                  >
                    {muted ? (
                      <VolumeX className="h-3.5 w-3.5 text-rose-400" />
                    ) : (
                      <Volume2 className="h-3.5 w-3.5 text-emerald-400" />
                    )}
                    <span>{muted ? t.muted : t.soundFans}</span>
                  </button>
                </div>
              </div>

              {/* Team Selection 2-Column Grid */}
              <div className="grid gap-6 md:grid-cols-2">
                {/* Home Team Picker */}
                <div>
                  <div className="mb-2.5 flex items-center justify-between text-xs font-bold text-slate-300">
                    <span>{t.yourTeam}</span>
                    <span className="text-emerald-400">{getClubName(selectedHome, lang)}</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    {CLUBS.map((club) => {
                      const active = club.id === homeClubId;
                      return (
                        <button
                          key={club.id}
                          type="button"
                          onClick={() => {
                            setHomeClubId(club.id);
                            if (club.id === awayClubId) {
                              const other = CLUBS.find((c) => c.id !== club.id);
                              if (other) setAwayClubId(other.id);
                            }
                          }}
                          className={`flex flex-col items-start rounded-lg border p-3 text-start transition-colors ${
                            active
                              ? 'border-emerald-400 bg-emerald-950/50'
                              : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.07]'
                          }`}
                        >
                          <div className="flex w-full items-center justify-between">
                            <span
                              className="h-3.5 w-7 rounded-sm"
                              style={{ backgroundColor: club.primaryColor }}
                            />
                            <span className="font-scoreboard text-xs font-bold text-amber-400">
                              {club.rating}
                            </span>
                          </div>
                          <div className="mt-2 text-sm font-bold text-white">
                            {getClubName(club, lang)}
                          </div>
                          <div className="text-[11px] text-slate-400">
                            {getClubCity(club, lang)}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Away Team Picker */}
                <div>
                  <div className="mb-2.5 flex items-center justify-between text-xs font-bold text-slate-300">
                    <span>{t.opponentTeam}</span>
                    <span className="text-amber-400">{getClubName(selectedAway, lang)}</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    {CLUBS.map((club) => {
                      const active = club.id === awayClubId;
                      const sameAsHome = club.id === homeClubId;
                      return (
                        <button
                          key={club.id}
                          type="button"
                          disabled={sameAsHome}
                          onClick={() => setAwayClubId(club.id)}
                          className={`flex flex-col items-start rounded-lg border p-3 text-start transition-colors ${
                            active
                              ? 'border-amber-400 bg-amber-950/40'
                              : sameAsHome
                                ? 'cursor-not-allowed border-white/5 bg-black/20 opacity-40'
                                : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.07]'
                          }`}
                        >
                          <div className="flex w-full items-center justify-between">
                            <span
                              className="h-3.5 w-7 rounded-sm"
                              style={{ backgroundColor: club.primaryColor }}
                            />
                            <span className="font-scoreboard text-xs font-bold text-slate-300">
                              {club.rating}
                            </span>
                          </div>
                          <div className="mt-2 text-sm font-bold text-white">
                            {getClubName(club, lang)}
                          </div>
                          <div className="text-[11px] text-slate-400">
                            {getClubCity(club, lang)}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Match Options Row */}
              <div className="grid gap-4 border-t border-white/10 pt-5 sm:grid-cols-3">
                <div>
                  <div className="mb-1.5 text-xs font-semibold text-slate-400">
                    {t.aiDifficulty}
                  </div>
                  <div className="grid grid-cols-3 gap-1 rounded-lg bg-black/40 p-1">
                    {(
                      [
                        { id: 'easy', label: t.easy },
                        { id: 'medium', label: t.medium },
                        { id: 'hard', label: t.hard },
                      ] as const
                    ).map((d) => (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => setDifficulty(d.id)}
                        className={`rounded-md py-1.5 text-xs font-bold transition-colors ${
                          difficulty === d.id
                            ? 'bg-emerald-600 text-white'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        {d.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="mb-1.5 text-xs font-semibold text-slate-400">
                    {t.halfLength}
                  </div>
                  <div className="grid grid-cols-3 gap-1 rounded-lg bg-black/40 p-1">
                    {([2, 3, 5] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setHalfMinutes(m)}
                        className={`rounded-md py-1.5 text-xs font-bold transition-colors ${
                          halfMinutes === m
                            ? 'bg-emerald-600 text-white'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        {m} {t.mins}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="mb-1.5 text-xs font-semibold text-slate-400">
                    {t.stadiumAtmo}
                  </div>
                  <div className="grid grid-cols-3 gap-1 rounded-lg bg-black/40 p-1">
                    {(
                      [
                        { id: 'night', label: t.night },
                        { id: 'sunset', label: t.sunset },
                        { id: 'day', label: t.day },
                      ] as const
                    ).map((l) => (
                      <button
                        key={l.id}
                        type="button"
                        onClick={() => onLightingChange(l.id)}
                        className={`rounded-md py-1.5 text-xs font-bold transition-colors ${
                          hud.lighting === l.id
                            ? 'bg-emerald-600 text-white'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        {l.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Primary CTA */}
              <div className="flex flex-wrap items-center justify-between gap-4 border-t border-white/10 pt-5">
                <div className="text-xs text-slate-400">{t.controlsTagline}</div>
                <button
                  type="button"
                  onClick={handleLaunchMatch}
                  className="flex items-center gap-2 rounded-lg bg-emerald-600 px-8 py-3 text-base font-extrabold text-white shadow-lg transition-colors hover:bg-emerald-500 whitespace-nowrap"
                >
                  <Play className="h-5 w-5" />
                  <span>{t.kickoffCta}</span>
                </button>
              </div>
            </div>
          )}

          {/* Club & Manager Career Profile Tab */}
          {activeTab === 'profile' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-5">
                <div className="flex items-center gap-3">
                  <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-600/20 text-emerald-400">
                    <User className="h-6 w-6" />
                  </div>
                  <div>
                    <label
                      htmlFor="manager-name-input"
                      className="block text-[11px] font-semibold text-slate-400"
                    >
                      {t.profileManagerInputLabel}
                    </label>
                    <div className="mt-0.5 flex items-center gap-2">
                      <input
                        id="manager-name-input"
                        type="text"
                        value={managerInput}
                        onChange={(e) => setManagerInput(e.target.value)}
                        maxLength={28}
                        className="rounded-md border border-white/15 bg-black/40 px-3 py-1 text-sm font-bold text-white focus:border-emerald-400 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={handleSaveProfile}
                        className="rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-500"
                      >
                        {t.save}
                      </button>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-6 text-center">
                  <div>
                    <div className="font-scoreboard text-2xl font-extrabold text-amber-400">
                      {profile.trophies}
                    </div>
                    <div className="flex items-center justify-center gap-1 text-[11px] text-slate-400">
                      <Trophy className="h-3.5 w-3.5 text-amber-400" />
                      <span>{t.trophies}</span>
                    </div>
                  </div>
                  <div>
                    <div className="font-scoreboard text-2xl font-extrabold text-emerald-400">
                      {profile.wins}
                    </div>
                    <div className="text-[11px] text-slate-400">{t.wins}</div>
                  </div>
                  <div>
                    <div className="font-scoreboard text-2xl font-extrabold text-white">
                      {profile.matchesPlayed}
                    </div>
                    <div className="text-[11px] text-slate-400">{t.matches}</div>
                  </div>
                  <div>
                    <div className="font-scoreboard text-2xl font-extrabold text-sky-400">
                      {profile.goalsFor}
                    </div>
                    <div className="text-[11px] text-slate-400">{t.goalsScored}</div>
                  </div>
                </div>
              </div>

              <div className="grid gap-6 md:grid-cols-2">
                <div>
                  <div className="mb-3 flex items-center justify-between">
                    <h3 className="flex items-center gap-2 text-sm font-bold text-white">
                      <Shield className="h-4 w-4 text-emerald-400" />
                      <span>
                        {t.squadTitle} {getClubName(selectedHome, lang)}
                      </span>
                    </h3>
                    <span className="text-xs text-slate-400">{t.formation}</span>
                  </div>
                  <div className="divide-y divide-white/10 rounded-lg border border-white/10 bg-black/25 text-xs">
                    {selectedHome.roster.map((player) => (
                      <div
                        key={player.number}
                        className="flex items-center justify-between px-3 py-2"
                      >
                        <div className="flex items-center gap-2.5">
                          <span className="font-scoreboard w-5 font-bold text-amber-400">
                            {player.number}
                          </span>
                          <span className="font-semibold text-white">
                            {getPlayerName(player, lang)}
                          </span>
                          <span className="text-[11px] text-slate-400">
                            {getRoleLabel(player.role, lang)}
                          </span>
                        </div>
                        <div className="font-scoreboard flex items-center gap-2 text-[11px] text-slate-300">
                          <span>
                            {t.speedShort} {player.speed}
                          </span>
                          <span className="text-slate-600">/</span>
                          <span>
                            {t.shootShort} {player.shooting}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="mb-3 flex items-center justify-between">
                    <h3 className="flex items-center gap-2 text-sm font-bold text-white">
                      <Award className="h-4 w-4 text-amber-400" />
                      <span>{t.historyTitle}</span>
                    </h3>
                    <span className="text-xs text-slate-400">
                      {t.cleanSheets}: {profile.cleanSheets}
                    </span>
                  </div>

                  {profile.history.length === 0 ? (
                    <div className="flex h-48 items-center justify-center rounded-lg border border-white/10 bg-black/20 p-6 text-center text-xs text-slate-400">
                      {t.noMatchesYet}
                    </div>
                  ) : (
                    <div className="max-h-56 divide-y divide-white/10 overflow-y-auto rounded-lg border border-white/10 bg-black/25 text-xs">
                      {profile.history.map((m) => (
                        <div
                          key={m.id}
                          className="flex items-center justify-between px-3 py-2.5"
                        >
                          <div>
                            <div className="font-semibold text-white">
                              {m.homeName} × {m.awayName}
                            </div>
                            <div className="text-[11px] text-slate-500">{m.date}</div>
                          </div>
                          <div className="flex items-center gap-3">
                            <span className="font-scoreboard text-sm font-bold text-white">
                              {m.homeGoals} - {m.awayGoals}
                            </span>
                            <span
                              className={`text-[11px] font-bold ${
                                m.result === 'win'
                                  ? 'text-emerald-400'
                                  : m.result === 'loss'
                                    ? 'text-rose-400'
                                    : 'text-amber-400'
                              }`}
                            >
                              {m.result === 'win'
                                ? t.resultWin
                                : m.result === 'loss'
                                  ? t.resultLoss
                                  : t.resultDraw}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Rules & Controls Tab */}
          {activeTab === 'rules' && (
            <div className="grid gap-6 md:grid-cols-2">
              <div className="space-y-3">
                <h3 className="flex items-center gap-2 text-base font-bold text-emerald-400">
                  <BookOpen className="h-4 w-4" />
                  <span>{t.activeRulesHeading}</span>
                </h3>
                <ul className="space-y-2.5 text-xs leading-relaxed text-slate-300">
                  {t.ruleList.map((rule) => (
                    <li key={rule.title}>
                      <strong className="text-white">{rule.title}</strong> {rule.body}
                    </li>
                  ))}
                </ul>
              </div>

              <div className="space-y-3">
                <h3 className="text-base font-bold text-amber-400">{t.controlsHeading}</h3>
                <div className="divide-y divide-white/10 rounded-lg border border-white/10 bg-black/25 px-4 text-xs">
                  {t.controlList.map((ctrl) => (
                    <div key={ctrl.label} className="flex items-center justify-between py-2.5">
                      <span className="text-slate-300">{ctrl.label}</span>
                      <span className={`font-bold ${ctrl.color}`}>{ctrl.value}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
