import React, { useEffect, useState } from 'react';
import {
  ArrowLeftRight,
  BookOpen,
  Camera,
  ChevronDown,
  ChevronUp,
  Cloud,
  CloudFog,
  CloudRain,
  Snowflake,
  FastForward,
  Globe,
  Mic,
  MicOff,
  Moon,
  Pause,
  Play,
  RefreshCw,
  Sparkles,
  Sun,
  Sunset,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import { getClubName, getClubShort, getPlayerName, getRoleLabel, UI_TEXT } from '../game/i18n';
import {
  CameraMode,
  DEFAULT_FORMATION,
  FORMATIONS,
  FormationId,
  GameHudSnapshot,
  Language,
  StadiumLighting,
  TacticMode,
  WEATHER_TYPES,
  WeatherType,
} from '../game/types';
import { Joystick360 } from './Joystick360';

interface ScoreboardHUDProps {
  hud: GameHudSnapshot;
  lang: Language;
  muted: boolean;
  volume: number;
  commentatorEnabled: boolean;
  onToggleLanguage: () => void;
  onToggleCommentator: () => void;
  onToggleMute: () => void;
  onVolumeChange: (v: number) => void;
  onCameraChange: (mode: CameraMode) => void;
  onLightingChange: (mode: StadiumLighting) => void;
  onWeatherChange: (weather: WeatherType) => void;
  onTacticChange: (tactic: TacticMode) => void;
  onFormationChange: (formation: FormationId) => void;
  onSubstitute: (outPlayerId: string, benchIndex: number) => void;
  onSkipReplay: () => void;
  onTogglePause: () => void;
  onReturnToMenu: () => void;
  onOpenRules: () => void;
  onPassOrSwitch: () => void;
  onLobOrTackle: () => void;
  onSkillMove: () => void;
  onShootStart: () => void;
  onShootRelease: () => void;
  onSwitchPlayer: () => void;
  onVirtualMove: (x: number, z: number) => void;
  onVirtualSprint: (sprint: boolean) => void;
}

export const ScoreboardHUD: React.FC<ScoreboardHUDProps> = ({
  hud,
  lang,
  muted,
  volume,
  commentatorEnabled,
  onToggleLanguage,
  onToggleCommentator,
  onToggleMute,
  onVolumeChange,
  onCameraChange,
  onLightingChange,
  onWeatherChange,
  onTacticChange,
  onFormationChange,
  onSubstitute,
  onSkipReplay,
  onTogglePause,
  onReturnToMenu,
  onOpenRules,
  onPassOrSwitch,
  onLobOrTackle,
  onSkillMove,
  onShootStart,
  onShootRelease,
  onSwitchPlayer,
  onVirtualMove,
  onVirtualSprint,
}) => {
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [camPanelOpen, setCamPanelOpen] = useState(false);
  const [confirmExit, setConfirmExit] = useState(false);
  const [sprinting, setSprinting] = useState(false);
  const [subsOpen, setSubsOpen] = useState(false);
  const [selectedOutId, setSelectedOutId] = useState<string>('');
  const [selectedBenchIdx, setSelectedBenchIdx] = useState<number>(-1);

  const t = UI_TEXT[lang];
  const cameraOptions: { id: CameraMode; label: string }[] = [
    { id: 'broadcast', label: t.camBroadcast },
    { id: 'action', label: t.camAction },
    { id: 'tactical', label: t.camTactical },
    { id: 'behind', label: t.camBehind },
  ];

  const tacticOptions: { id: TacticMode; label: string }[] = [
    { id: 'attacking', label: t.tacticAttack },
    { id: 'balanced', label: t.tacticBalanced },
    { id: 'defensive', label: t.tacticDefense },
  ];

  // Fall back until the engine snapshot carries the live formation.
  const currentFormation: FormationId = hud.formation ?? DEFAULT_FORMATION;
  const currentFormationDef =
    FORMATIONS.find((f) => f.id === currentFormation) ?? FORMATIONS[0];
  const currentCameraLabel =
    cameraOptions.find((c) => c.id === hud.cameraMode)?.label ?? t.camBroadcast;

  // Esc closes the camera/formation panel without pausing play.
  useEffect(() => {
    if (!camPanelOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape') setCamPanelOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [camPanelOpen]);

  const halfLabel = hud.half === 1 ? t.half1 : t.half2;
  const baseLimit = hud.half === 1 ? 45 : 90;
  const inStoppage = hud.matchMinutes > baseLimit;
  const displayClock = inStoppage
    ? `${baseLimit}+${hud.matchMinutes - baseLimit}'`
    : `${String(hud.matchMinutes).padStart(2, '0')}'`;

  const bannerColors = {
    emerald: 'border-emerald-400/50 bg-[#07261c]/95 text-emerald-100',
    amber: 'border-amber-400/50 bg-[#291b06]/95 text-amber-100',
    rose: 'border-rose-400/50 bg-[#2b0b14]/95 text-rose-100',
    sky: 'border-sky-400/50 bg-[#081d33]/95 text-sky-100',
  }[hud.bannerAccent];

  const isHumanSetPiece =
    hud.setPieceTeam === 'home' &&
    ['throw_in', 'corner_kick', 'goal_kick', 'free_kick', 'penalty_kick'].includes(hud.phase);

  const powerRingRadius = 35;
  const powerRingCirc = 2 * Math.PI * powerRingRadius;
  const powerStrokeOffset = powerRingCirc * (1 - hud.shotPower);

  const handleSprintDown = (e: React.PointerEvent) => {
    e.preventDefault();
    setSprinting(true);
    onVirtualSprint(true);
  };

  const handleSprintUp = (e: React.PointerEvent) => {
    e.preventDefault();
    setSprinting(false);
    onVirtualSprint(false);
  };

  const openSubsModal = () => {
    if (!hud.isPaused && hud.phase === 'playing') {
      onTogglePause();
    }
    const outfield = hud.activeHomePlayers.filter((p) => p.role !== 'GK' && !p.sentOff);
    const mostTired = [...outfield].sort((a, b) => a.stamina - b.stamina)[0];
    setSelectedOutId(mostTired?.id || '');
    const firstUnused = hud.homeBench.findIndex((b) => !b.used);
    setSelectedBenchIdx(firstUnused);
    setSubsOpen(true);
  };

  const closeSubsModal = () => {
    setSubsOpen(false);
    if (hud.isPaused) {
      onTogglePause();
    }
  };

  const confirmSub = () => {
    if (selectedOutId && selectedBenchIdx >= 0) {
      onSubstitute(selectedOutId, selectedBenchIdx);
      closeSubsModal();
    }
  };

  const isShootout = hud.phase === 'penalty_shootout' && hud.shootout;

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between select-none">
      {/* Top Broadcast Scoreboard Bar */}
      <div className="hud-top flex flex-col gap-2 px-3 pt-3 sm:px-6">
        <div className="flex flex-wrap items-start justify-between gap-2">
          {/* Compact Broadcast Scorebug */}
          <div className="hud-scorebug pointer-events-auto flex items-center gap-2.5 rounded-lg border border-white/15 bg-[#0a1220]/94 px-3 py-2 shadow-lg sm:gap-3 sm:px-3.5">
            <div className="flex items-center gap-1.5 sm:gap-2">
              <span
                className="h-5 w-1.5 rounded-sm"
                style={{ backgroundColor: hud.homeClub.primaryColor }}
              />
              <span className="text-xs font-bold text-white whitespace-nowrap sm:text-sm">
                {getClubShort(hud.homeClub, lang)}
              </span>
            </div>

            <div className="font-scoreboard flex items-center gap-1.5 rounded bg-black/50 px-2 py-0.5 text-base font-bold tracking-wider text-white sm:px-2.5 sm:text-lg">
              <span>{hud.homeStats.goals}</span>
              <span className="text-slate-500">-</span>
              <span>{hud.awayStats.goals}</span>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2">
              <span className="text-xs font-bold text-white whitespace-nowrap sm:text-sm">
                {getClubShort(hud.awayClub, lang)}
              </span>
              <span
                className="h-5 w-1.5 rounded-sm"
                style={{ backgroundColor: hud.awayClub.primaryColor }}
              />
            </div>

            <span className="h-5 w-px bg-white/15" aria-hidden="true" />

            <div className="flex items-center gap-1.5 text-xs text-slate-300">
              <span className="font-scoreboard text-sm font-bold text-emerald-400">
                {isShootout ? 'PEN' : displayClock}
              </span>
              {!isShootout && (
                <>
                  <span aria-hidden="true" className="hidden text-slate-600 sm:inline">
                    ·
                  </span>
                  <span className="hidden whitespace-nowrap sm:inline">{halfLabel}</span>
                </>
              )}
            </div>
          </div>

          {/* Live Tactics + Subs + Weather + Utility Controls */}
          <div className="hud-controls pointer-events-auto flex flex-wrap items-center gap-1.5 sm:gap-2">
            {/* Camera + formation + tactic panel toggle: always visible,
                including portrait/landscape phones where the bottom dock
                (the old camera switcher) is hidden. */}
            <button
              type="button"
              onClick={() => setCamPanelOpen((open) => !open)}
              aria-expanded={camPanelOpen}
              aria-label={t.camPanelTitle}
              title={t.camPanelTitle}
              className={`flex h-10 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-bold whitespace-nowrap shrink-0 transition-colors ${
                camPanelOpen
                  ? 'border-emerald-400/60 bg-emerald-950/90 text-emerald-200'
                  : 'border-white/15 bg-[#0a1220]/94 text-slate-100 hover:bg-[#132038]'
              }`}
            >
              <Camera className="h-4 w-4 text-emerald-400" />
              <span>{currentCameraLabel}</span>
              <span aria-hidden="true" className="text-slate-500">·</span>
              <span dir="ltr" className="font-scoreboard text-emerald-300">
                {currentFormation}
              </span>
              {camPanelOpen ? (
                <ChevronUp className="h-3.5 w-3.5 text-slate-400" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
              )}
            </button>

            {/* Live Tactics Switcher (hidden during shootout; also in the
                camera panel, and folded away on short landscape phones) */}
            {!isShootout && (
              <div className="hud-tactics hidden items-center gap-0.5 rounded-lg border border-white/15 bg-[#0a1220]/94 p-1 md:flex">
                {tacticOptions.map((tac) => (
                  <button
                    key={tac.id}
                    type="button"
                    onClick={() => onTacticChange(tac.id)}
                    className={`rounded px-2 py-1 text-[11px] font-bold transition-colors whitespace-nowrap ${
                      hud.tactic === tac.id
                        ? tac.id === 'attacking'
                          ? 'bg-rose-600 text-white'
                          : tac.id === 'defensive'
                            ? 'bg-sky-600 text-white'
                            : 'bg-emerald-600 text-white'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {tac.label}
                  </button>
                ))}
              </div>
            )}

            {/* Live Substitutions Button */}
            {!isShootout && (
              <button
                type="button"
                onClick={openSubsModal}
                className="flex h-10 items-center gap-1.5 rounded-lg border border-white/15 bg-[#0a1220]/94 px-2.5 text-xs font-bold text-emerald-300 transition-colors hover:bg-[#132038] whitespace-nowrap shrink-0"
                title={t.subsBtn}
              >
                <ArrowLeftRight className="h-4 w-4" />
                <span className="hidden sm:inline">{t.subsBtn}</span>
                <span className="font-scoreboard text-white">({hud.subsRemaining})</span>
              </button>
            )}

            {/* Quick Weather Cycle (Clear → Rain → Fog → Snow) */}
            <button
              type="button"
              onClick={() =>
                onWeatherChange(
                  WEATHER_TYPES[(WEATHER_TYPES.indexOf(hud.weather) + 1) % WEATHER_TYPES.length],
                )
              }
              className={`hud-secondary flex h-10 w-10 items-center justify-center rounded-lg border transition-colors shrink-0 ${
                hud.weather !== 'clear'
                  ? 'border-sky-400/50 bg-sky-950/90 text-sky-300'
                  : 'border-white/15 bg-[#0a1220]/94 text-slate-300 hover:bg-[#132038]'
              }`}
              title={
                hud.weather === 'rain'
                  ? t.weatherRain
                  : hud.weather === 'fog'
                    ? t.weatherFog
                    : hud.weather === 'snow'
                      ? t.weatherSnow
                      : t.weatherClear
              }
            >
              {hud.weather === 'rain' ? (
                <CloudRain className="h-4 w-4" />
              ) : hud.weather === 'fog' ? (
                <CloudFog className="h-4 w-4" />
              ) : hud.weather === 'snow' ? (
                <Snowflake className="h-4 w-4" />
              ) : (
                <Cloud className="h-4 w-4" />
              )}
            </button>

            <button
              type="button"
              onClick={onToggleLanguage}
              className="hud-secondary flex h-10 items-center gap-1.5 rounded-lg border border-white/15 bg-[#0a1220]/94 px-2.5 text-xs font-bold text-slate-100 transition-colors hover:bg-[#132038] whitespace-nowrap shrink-0"
            >
              <Globe className="h-4 w-4 text-sky-400" />
              <span>{lang === 'ar' ? 'EN' : 'عربي'}</span>
            </button>

            <button
              type="button"
              onClick={onToggleCommentator}
              className="hud-secondary flex h-10 items-center gap-1.5 rounded-lg border border-white/15 bg-[#0a1220]/94 px-2.5 text-xs font-semibold text-slate-200 transition-colors hover:bg-[#132038] whitespace-nowrap shrink-0"
              title={commentatorEnabled ? t.commentatorOn : t.commentatorOff}
            >
              {commentatorEnabled ? (
                <Mic className="h-4 w-4 text-emerald-400" />
              ) : (
                <MicOff className="h-4 w-4 text-rose-400" />
              )}
              <span className="hidden lg:inline">{t.commentatorShort}</span>
            </button>

            <button
              type="button"
              onClick={onOpenRules}
              className="hud-secondary hidden h-10 items-center gap-1.5 rounded-lg border border-white/15 bg-[#0a1220]/94 px-2.5 text-xs font-semibold text-slate-200 transition-colors hover:bg-[#132038] whitespace-nowrap shrink-0 sm:flex"
            >
              <BookOpen className="h-4 w-4 text-amber-400" />
              <span className="hidden xl:inline">{t.rulesBtn}</span>
            </button>

            <button
              type="button"
              onClick={() => setConfirmExit(true)}
              aria-label={lang === 'ar' ? 'رجوع للقائمة' : 'Back to menu'}
              className="flex h-10 items-center gap-1.5 rounded-lg border border-rose-300/40 bg-[#1c0f16]/94 px-2.5 text-xs font-extrabold text-rose-100 transition-colors hover:bg-[#2d1622] whitespace-nowrap shrink-0"
            >
              <span aria-hidden="true">⌂</span>
              <span>{lang === 'ar' ? 'القائمة' : 'Menu'}</span>
            </button>

            <button
              type="button"
              onClick={onTogglePause}
              className="flex h-10 items-center gap-1.5 rounded-lg border border-white/15 bg-[#0a1220]/94 px-2.5 text-xs font-semibold text-slate-200 transition-colors hover:bg-[#132038] whitespace-nowrap shrink-0"
            >
              {hud.isPaused ? (
                <Play className="h-4 w-4 text-emerald-400" />
              ) : (
                <Pause className="h-4 w-4 text-slate-200" />
              )}
              <span className="hidden md:inline">
                {hud.isPaused ? t.resumeBtn : t.pauseBtn}
              </span>
            </button>
          </div>
        </div>

        {/* Live Bilingual Commentator Caption Ticker */}
        {commentatorEnabled && hud.commentaryText && (
          <div className="hud-commentary pointer-events-none flex justify-center">
            <div className="mx-2 flex max-w-[calc(100vw-1rem)] items-center gap-2 rounded-md sm:max-w-2xl border border-white/12 bg-[#09111f]/90 px-3.5 py-1.5 text-xs font-semibold text-slate-100 shadow-lg">
              <Mic className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
              <span className="text-center leading-snug">{hud.commentaryText}</span>
            </div>
          </div>
        )}

        {/* Camera / formation / tactic panel: small sheet under the top
            bar at the inline-end side, so the pitch stays visible and
            play is never blocked. Closes via X, the toggle, or Esc. */}
        {camPanelOpen && (
          <div
            role="dialog"
            aria-label={t.camPanelTitle}
            className="hud-cam-panel pointer-events-auto fixed end-3 top-[7.5rem] z-40 max-h-[calc(100dvh-8.5rem)] w-[min(19rem,calc(100vw-1.5rem))] overflow-y-auto menu-scroll rounded-xl border border-white/15 bg-[#0a1220]/96 p-3 shadow-2xl sm:top-[4.25rem]"
          >
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-xs font-extrabold text-white">
                <Camera className="h-4 w-4 text-emerald-400" />
                {t.camPanelTitle}
              </span>
              <button
                type="button"
                onClick={() => setCamPanelOpen(false)}
                aria-label={t.closePanel}
                title={t.closePanel}
                className="flex h-7 w-7 items-center justify-center rounded-md bg-white/10 text-slate-200 hover:bg-white/20"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-2.5 text-[11px] font-bold text-slate-400">{t.cameraLabel}</div>
            <div className="mt-1 grid grid-cols-4 gap-1 rounded-lg bg-black/40 p-1">
              {cameraOptions.map((cam) => (
                <button
                  key={cam.id}
                  type="button"
                  onClick={() => onCameraChange(cam.id)}
                  aria-pressed={hud.cameraMode === cam.id}
                  className={`rounded-md px-1 py-1.5 text-[11px] font-bold whitespace-nowrap transition-colors ${
                    hud.cameraMode === cam.id
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {cam.label}
                </button>
              ))}
            </div>

            {!isShootout && (
              <>
                <div className="mt-3 text-[11px] font-bold text-slate-400">
                  {t.formationLabel}
                </div>
                <div className="mt-1 grid grid-cols-2 gap-1.5">
                  {FORMATIONS.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => onFormationChange(f.id)}
                      aria-pressed={currentFormation === f.id}
                      title={lang === 'ar' ? f.desc : f.descEn}
                      className={`rounded-lg border px-2 py-1.5 text-start transition-colors ${
                        currentFormation === f.id
                          ? 'border-emerald-400 bg-emerald-950/60 text-white'
                          : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/[0.07]'
                      }`}
                    >
                      <span dir="ltr" className="font-scoreboard block text-sm font-extrabold leading-tight">
                        {f.id}
                      </span>
                      <span className="block text-[11px] font-semibold leading-tight">
                        {lang === 'ar' ? f.name : f.nameEn}
                      </span>
                    </button>
                  ))}
                </div>
                <p className="mt-1.5 text-[11px] leading-snug text-slate-400">
                  {lang === 'ar' ? currentFormationDef.desc : currentFormationDef.descEn}
                </p>

                <div className="mt-3 text-[11px] font-bold text-slate-400">{t.tacticLabel}</div>
                <div className="mt-1 grid grid-cols-3 gap-1 rounded-lg bg-black/40 p-1">
                  {tacticOptions.map((tac) => (
                    <button
                      key={tac.id}
                      type="button"
                      onClick={() => onTacticChange(tac.id)}
                      aria-pressed={hud.tactic === tac.id}
                      className={`rounded-md px-1 py-1.5 text-[11px] font-bold whitespace-nowrap transition-colors ${
                        hud.tactic === tac.id
                          ? tac.id === 'attacking'
                            ? 'bg-rose-600 text-white'
                            : tac.id === 'defensive'
                              ? 'bg-sky-600 text-white'
                              : 'bg-emerald-600 text-white'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {tac.label}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        )}
      </div>

      {confirmExit && (
        <div className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-xs rounded-2xl border border-white/15 bg-[#0b1322] p-5 text-center shadow-2xl">
            <div className="text-base font-extrabold text-white">
              {lang === 'ar' ? 'الخروج إلى القائمة؟' : 'Leave to the menu?'}
            </div>
            <p className="mt-1 text-xs text-slate-300">
              {lang === 'ar'
                ? 'ستنتهي المباراة الحالية، وتقدمك وبطولتك محفوظان.'
                : 'This match will end; your progress and cup are saved.'}
            </p>
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={() => setConfirmExit(false)}
                className="flex-1 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-extrabold text-white hover:bg-emerald-500"
              >
                {lang === 'ar' ? 'أكمل اللعب' : 'Keep playing'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmExit(false);
                  onReturnToMenu();
                }}
                className="flex-1 rounded-lg border border-rose-300/40 bg-rose-950/60 px-4 py-2.5 text-sm font-extrabold text-rose-100 hover:bg-rose-900/60"
              >
                {lang === 'ar' ? '⌂ القائمة' : '⌂ Menu'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Slow-Motion Goal Replay Top Banner & Skip Button */}
      {hud.isReplay && (
        <div className="pointer-events-auto mx-auto mt-2 flex items-center gap-3 rounded-lg border border-amber-400/50 bg-[#0b1322]/95 px-4 py-2 shadow-2xl">
          <span className="text-xs font-extrabold tracking-wide text-amber-400 sm:text-sm">
            {t.replayBadge}
          </span>
          <button
            type="button"
            onClick={onSkipReplay}
            className="flex items-center gap-1.5 rounded-md bg-white/10 px-3 py-1 text-xs font-bold text-white hover:bg-white/20"
          >
            <FastForward className="h-3.5 w-3.5" />
            <span>{t.skipReplay}</span>
          </button>
        </div>
      )}

      {/* Interactive Penalty Shootout Scoreboard */}
      {isShootout && hud.shootout && (
        <div className="pointer-events-none mx-auto mt-2 w-full max-w-md px-3">
          <div className="rounded-xl border border-amber-400/40 bg-[#0a1220]/94 p-3 shadow-2xl">
            <div className="flex items-center justify-between text-xs font-extrabold text-amber-400">
              <span>{t.shootoutTitle}</span>
              <span className="font-scoreboard text-base text-white">
                {hud.shootout.homeScore} - {hud.shootout.awayScore}
              </span>
            </div>

            <div className="mt-2 space-y-1.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-bold text-white">{getClubName(hud.homeClub, lang)}</span>
                <div className="flex items-center gap-1">
                  {Array.from({ length: Math.max(5, hud.shootout.homeHistory.length) }).map(
                    (_, i) => {
                      const r = hud.shootout?.homeHistory[i];
                      return (
                        <span
                          key={i}
                          className={`h-3.5 w-3.5 rounded-full border ${
                            r === 'goal'
                              ? 'border-emerald-300 bg-emerald-500'
                              : r === 'miss'
                                ? 'border-rose-300 bg-rose-600'
                                : 'border-white/25 bg-white/5'
                          }`}
                        />
                      );
                    },
                  )}
                </div>
              </div>

              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-300">{getClubName(hud.awayClub, lang)}</span>
                <div className="flex items-center gap-1">
                  {Array.from({ length: Math.max(5, hud.shootout.awayHistory.length) }).map(
                    (_, i) => {
                      const r = hud.shootout?.awayHistory[i];
                      return (
                        <span
                          key={i}
                          className={`h-3.5 w-3.5 rounded-full border ${
                            r === 'goal'
                              ? 'border-emerald-300 bg-emerald-500'
                              : r === 'miss'
                                ? 'border-rose-300 bg-rose-600'
                                : 'border-white/25 bg-white/5'
                          }`}
                        />
                      );
                    },
                  )}
                </div>
              </div>
            </div>

            {!hud.shootout.finished && (
              <div className="mt-2 rounded bg-black/50 px-2.5 py-1 text-center text-[11px] font-bold text-emerald-300">
                {hud.shootout.turn === 'home' ? t.shootoutYourKick : t.shootoutYourSave}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Transient Rule / Goal / Set-Piece Broadcast Banner */}
      {hud.bannerTitle && !hud.isReplay && (
        <div className="hud-banner pointer-events-none mx-auto mt-1 flex flex-col items-center px-4 text-center">
          <div className={`rounded-lg border px-5 py-2 shadow-2xl ${bannerColors}`}>
            <div className="text-lg font-extrabold tracking-tight sm:text-2xl">
              {hud.bannerTitle}
            </div>
            {hud.bannerSubtitle && (
              <div className="mt-0.5 text-xs font-medium opacity-90 sm:text-sm">
                {hud.bannerSubtitle}
              </div>
            )}
          </div>
          {isHumanSetPiece && (
            <div className="mt-1.5 rounded border border-amber-400/30 bg-[#0a1220]/92 px-3 py-1 text-xs font-semibold text-amber-300">
              {hud.phase === 'penalty_kick' ? t.penaltyHint : t.setPieceHint}
            </div>
          )}
        </div>
      )}

      <div className="flex-1" />

      {/* Live Substitutions Modal */}
      {subsOpen && (
        <div className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-black/75 p-4">
          <div className="max-h-[88vh] w-full max-w-xl overflow-y-auto menu-scroll rounded-xl border border-white/15 bg-[#0c1424] p-5 text-slate-100 shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div>
                <h3 className="text-lg font-extrabold text-white">{t.subsModalTitle}</h3>
                <p className="text-xs text-emerald-400">
                  {t.subsRemainingLabel}: {hud.subsRemaining} / 3
                </p>
              </div>
              <button
                type="button"
                onClick={closeSubsModal}
                className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 text-slate-200 hover:bg-white/20"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {hud.subsRemaining <= 0 ? (
              <div className="py-8 text-center text-sm text-slate-400">{t.subsNoneLeft}</div>
            ) : (
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <div>
                  <div className="mb-2 text-xs font-bold text-rose-300">{t.subsOutLabel}</div>
                  <div className="space-y-1.5">
                    {hud.activeHomePlayers
                      .filter((p) => p.role !== 'GK' && !p.sentOff)
                      .map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => setSelectedOutId(p.id)}
                          className={`flex w-full items-center justify-between rounded-lg border px-3 py-2 text-xs transition-colors ${
                            selectedOutId === p.id
                              ? 'border-rose-400 bg-rose-950/50 text-white'
                              : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/[0.07]'
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            <span className="font-scoreboard font-bold text-amber-400">
                              #{p.number}
                            </span>
                            <span className="font-semibold">{getPlayerName(p, lang)}</span>
                          </div>
                          <span
                            className={`font-scoreboard font-bold ${
                              p.stamina > 50
                                ? 'text-emerald-400'
                                : p.stamina > 25
                                  ? 'text-amber-400'
                                  : 'text-rose-400'
                            }`}
                          >
                            {p.stamina}%
                          </span>
                        </button>
                      ))}
                  </div>
                </div>

                <div>
                  <div className="mb-2 text-xs font-bold text-emerald-300">{t.subsInLabel}</div>
                  <div className="space-y-1.5">
                    {hud.homeBench.map((b, idx) => (
                      <button
                        key={`${b.number}-${idx}`}
                        type="button"
                        disabled={b.used}
                        onClick={() => setSelectedBenchIdx(idx)}
                        className={`flex w-full items-center justify-between rounded-lg border px-3 py-2 text-xs transition-colors ${
                          b.used
                            ? 'cursor-not-allowed border-white/5 bg-black/30 opacity-40'
                            : selectedBenchIdx === idx
                              ? 'border-emerald-400 bg-emerald-950/50 text-white'
                              : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/[0.07]'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <span className="font-scoreboard font-bold text-emerald-400">
                            #{b.number}
                          </span>
                          <span className="font-semibold">{getPlayerName(b, lang)}</span>
                        </div>
                        <span className="text-[11px] text-slate-400">
                          {getRoleLabel(b.role, lang)}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={closeSubsModal}
                className="rounded-lg border border-white/15 bg-white/5 px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-white/10"
              >
                {t.resumeBtn}
              </button>
              {hud.subsRemaining > 0 && (
                <button
                  type="button"
                  disabled={!selectedOutId || selectedBenchIdx < 0}
                  onClick={confirmSub}
                  className="rounded-lg bg-emerald-600 px-5 py-2 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-40"
                >
                  {t.subsConfirm}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Universal 360° Gamepad Controls + Collapsible Center Utility Dock */}
      <div
        dir="ltr"
        className="hud-bottom relative flex w-full items-end justify-between px-4 pb-4 sm:px-7 sm:pb-6"
      >
        {/* LEFT ZONE: Full 360° Analog Virtual Joystick */}
        <div className="hud-joystick pointer-events-auto flex flex-col items-center gap-2">
          <Joystick360 onChange={onVirtualMove} size={136} />
        </div>

        {/* CENTER ZONE: Collapsible Broadcast Telemetry, Radar, Camera & Audio Dock */}
        <div dir={lang === 'ar' ? 'rtl' : 'ltr'} className="hud-dock hidden flex-col items-center md:flex">
          <button
            type="button"
            onClick={() => setDockCollapsed((c) => !c)}
            className="pointer-events-auto mb-1 flex items-center gap-1 rounded-t-md border border-b-0 border-white/15 bg-[#0a1220]/92 px-3 py-0.5 text-[11px] font-semibold text-slate-300 hover:text-white"
          >
            {dockCollapsed ? (
              <>
                <ChevronUp className="h-3.5 w-3.5" />
                <span>{t.showBar}</span>
              </>
            ) : (
              <>
                <ChevronDown className="h-3.5 w-3.5" />
                <span>{t.hideBar}</span>
              </>
            )}
          </button>

          {!dockCollapsed && (
            <div className="pointer-events-auto flex items-center gap-3 rounded-xl border border-white/15 bg-[#0a1220]/92 px-3.5 py-2 shadow-2xl">
              {/* Controlled Player Stamina */}
              <div className="min-w-[116px]">
                <div className="flex items-center justify-between text-xs font-bold text-white">
                  <span className="max-w-[92px] truncate">
                    {hud.controlledPlayerName || t.activePlayerFallback}
                  </span>
                  <span className="font-scoreboard text-amber-400">
                    #{hud.controlledPlayerNumber}
                  </span>
                </div>
                <div className="mt-1.5 flex items-center gap-1.5">
                  <span className="text-[10px] text-slate-400">{t.stamina}</span>
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-800">
                    <div
                      className="h-full transition-all duration-100"
                      style={{
                        width: `${hud.controlledPlayerStamina}%`,
                        backgroundColor:
                          hud.controlledPlayerStamina > 45
                            ? '#10b981'
                            : hud.controlledPlayerStamina > 20
                              ? '#f59e0b'
                              : '#ef4444',
                      }}
                    />
                  </div>
                </div>
              </div>

              {/* Compact 2D Pitch Radar */}
              <div
                className="relative h-[44px] w-[72px] overflow-hidden rounded border border-emerald-400/35 bg-[#124524]"
                aria-label="Pitch Radar"
              >
                <div className="absolute inset-y-0 left-1/2 w-px bg-white/30" />
                <div className="absolute left-1/2 top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/30" />
                {hud.radar.map((dot) => {
                  if (dot.sentOff) return null;
                  const leftPct = ((dot.x + 1) / 2) * 100;
                  const topPct = ((dot.z + 1) / 2) * 100;
                  if (dot.team === 'ball') {
                    return (
                      <span
                        key={dot.id}
                        className="absolute h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white ring-1 ring-black"
                        style={{ left: `${leftPct}%`, top: `${topPct}%` }}
                      />
                    );
                  }
                  const color =
                    dot.team === 'home' ? hud.homeClub.accentHex : hud.awayClub.accentHex;
                  return (
                    <span
                      key={dot.id}
                      className={`absolute h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full ${
                        dot.controlled ? 'ring-2 ring-amber-300' : ''
                      }`}
                      style={{
                        left: `${leftPct}%`,
                        top: `${topPct}%`,
                        backgroundColor: color,
                      }}
                    />
                  );
                })}
              </div>

              {/* Camera Mode Switcher */}
              <div className="hidden items-center gap-0.5 rounded-md bg-black/40 p-1 lg:flex">
                <Camera className="mx-1 h-3.5 w-3.5 text-slate-400" />
                {cameraOptions.map((cam) => (
                  <button
                    key={cam.id}
                    type="button"
                    onClick={() => onCameraChange(cam.id)}
                    className={`rounded px-2 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                      hud.cameraMode === cam.id
                        ? 'bg-emerald-600 text-white'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {cam.label}
                  </button>
                ))}
              </div>

              {/* Lighting Switcher */}
              <div className="hidden items-center gap-0.5 rounded-md bg-black/40 p-1 xl:flex">
                <button
                  type="button"
                  onClick={() => onLightingChange('night')}
                  title={t.night}
                  className={`rounded p-1.5 ${
                    hud.lighting === 'night'
                      ? 'bg-sky-600 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <Moon className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onLightingChange('sunset')}
                  title={t.sunset}
                  className={`rounded p-1.5 ${
                    hud.lighting === 'sunset'
                      ? 'bg-amber-600 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <Sunset className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onLightingChange('day')}
                  title={t.day}
                  className={`rounded p-1.5 ${
                    hud.lighting === 'day'
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <Sun className="h-3.5 w-3.5" />
                </button>
              </div>

              {/* Crowd Audio Volume */}
              <div className="flex items-center gap-1.5 rounded-md bg-black/40 px-2 py-1">
                <button
                  type="button"
                  onClick={onToggleMute}
                  title={muted ? t.soundFans : t.muted}
                  className="text-slate-200 hover:text-emerald-400"
                >
                  {muted ? (
                    <VolumeX className="h-4 w-4 text-rose-400" />
                  ) : (
                    <Volume2 className="h-4 w-4 text-emerald-400" />
                  )}
                </button>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={muted ? 0 : volume}
                  onChange={(e) => onVolumeChange(Number(e.target.value))}
                  aria-label={t.soundFans}
                  className="w-12 accent-emerald-500 cursor-pointer"
                />
              </div>
            </div>
          )}
        </div>

        {/* RIGHT ZONE: Pro Football Circular Action Buttons (SHOOT · PASS · SKILL · LOB/TACKLE · SPRINT · SWITCH) */}
        <div
          style={{ touchAction: 'none' }}
          className="hud-actions pointer-events-auto relative h-[170px] w-[212px] sm:h-[182px] sm:w-[230px]"
        >
          {/* Switch Player */}
          <button
            type="button"
            onPointerDown={(e) => {
              e.preventDefault();
              onSwitchPlayer();
            }}
            className="absolute left-0 top-0 flex h-14 w-14 flex-col items-center justify-center rounded-full border-2 border-slate-300/35 bg-[#121d33]/90 text-slate-100 shadow-lg transition-transform active:scale-95 hover:bg-[#1c2d4d]"
            title={t.btnSwitch}
          >
            <RefreshCw className="h-3.5 w-3.5 text-slate-300" />
            <span className="text-[9px] font-bold leading-tight">{t.btnSwitch}</span>
          </button>

          {/* 360° Skill Move / Roulette Button */}
          <button
            type="button"
            onPointerDown={(e) => {
              e.preventDefault();
              onSkillMove();
            }}
            style={{ opacity: hud.skillCooldown > 0.05 ? 0.48 : 1 }}
            className="absolute left-[54px] top-0 flex h-13 w-13 flex-col items-center justify-center rounded-full border-2 border-fuchsia-300/75 bg-fuchsia-700/90 text-white shadow-lg transition-transform active:scale-95 hover:bg-fuchsia-600"
            title={t.btnSkill}
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span className="text-[10px] font-extrabold leading-tight">{t.btnSkill}</span>
          </button>

          {/* Sprint */}
          <button
            type="button"
            onPointerDown={handleSprintDown}
            onPointerUp={handleSprintUp}
            onPointerCancel={handleSprintUp}
            onPointerLeave={handleSprintUp}
            className={`absolute right-1 top-1 flex h-13 w-13 flex-col items-center justify-center rounded-full border-2 shadow-lg transition-transform active:scale-95 ${
              sprinting
                ? 'border-amber-300 bg-amber-500 text-slate-950'
                : 'border-amber-400/55 bg-[#291b06]/90 text-amber-200 hover:bg-[#3b2708]'
            }`}
          >
            <Zap className="h-4 w-4" />
            <span className="text-[10px] font-extrabold leading-tight">{t.btnSprint}</span>
          </button>

          {/* Cross / Slide Tackle */}
          <button
            type="button"
            onPointerDown={(e) => {
              e.preventDefault();
              onLobOrTackle();
            }}
            className="absolute bottom-[56px] left-[6px] flex h-14 w-14 flex-col items-center justify-center rounded-full border-2 border-violet-300/55 bg-[#221642]/90 text-violet-100 shadow-lg transition-transform active:scale-95 hover:bg-[#31205e]"
          >
            <span className="text-[11px] font-extrabold leading-tight">{t.btnLob}</span>
            <span className="text-[9px] font-semibold text-violet-300 leading-tight">
              {t.btnTackle}
            </span>
          </button>

          {/* PASS Button */}
          <button
            type="button"
            onPointerDown={(e) => {
              e.preventDefault();
              onPassOrSwitch();
            }}
            className="absolute bottom-0 left-[44px] flex h-[68px] w-[68px] flex-col items-center justify-center rounded-full border-2 border-sky-300/85 bg-sky-600/94 text-white shadow-2xl transition-transform active:scale-92 hover:bg-sky-500 sm:h-[72px] sm:w-[72px]"
          >
            <span className="text-sm font-extrabold tracking-tight sm:text-base">{t.btnPass}</span>
          </button>

          {/* SHOOT Button with Live Radial Power Ring */}
          <button
            type="button"
            onPointerDown={(e) => {
              e.preventDefault();
              onShootStart();
            }}
            onPointerUp={(e) => {
              e.preventDefault();
              onShootRelease();
            }}
            onPointerCancel={(e) => {
              e.preventDefault();
              onShootRelease();
            }}
            className="absolute bottom-0 right-0 flex h-[78px] w-[78px] items-center justify-center rounded-full border-2 border-emerald-300/90 bg-emerald-600/94 text-white shadow-2xl transition-transform active:scale-92 hover:bg-emerald-500 sm:h-[82px] sm:w-[82px]"
          >
            {hud.shotPower > 0.04 && (
              <svg
                className="pointer-events-none absolute -inset-1.5 h-[calc(100%+12px)] w-[calc(100%+12px)] -rotate-90"
                viewBox="0 0 80 80"
                aria-hidden="true"
              >
                <circle
                  cx="40"
                  cy="40"
                  r={powerRingRadius}
                  fill="none"
                  stroke="rgba(255,255,255,0.2)"
                  strokeWidth="5"
                />
                <circle
                  cx="40"
                  cy="40"
                  r={powerRingRadius}
                  fill="none"
                  stroke={
                    hud.shotPower > 0.85
                      ? '#ef4444'
                      : hud.shotPower > 0.5
                        ? '#facc15'
                        : '#34d399'
                  }
                  strokeWidth="5"
                  strokeLinecap="round"
                  strokeDasharray={powerRingCirc}
                  strokeDashoffset={powerStrokeOffset}
                />
              </svg>
            )}
            <span className="text-sm font-extrabold tracking-tight sm:text-base">
              {t.btnShoot}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
