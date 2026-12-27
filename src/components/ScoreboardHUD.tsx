import React, { useState } from 'react';
import {
  BookOpen,
  Camera,
  ChevronDown,
  ChevronUp,
  Globe,
  Mic,
  MicOff,
  Moon,
  Pause,
  Play,
  RefreshCw,
  Sun,
  Sunset,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import { getClubShort, UI_TEXT } from '../game/i18n';
import { CameraMode, GameHudSnapshot, Language, StadiumLighting } from '../game/types';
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
  onTogglePause: () => void;
  onOpenRules: () => void;
  onPassOrSwitch: () => void;
  onLobOrTackle: () => void;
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
  onTogglePause,
  onOpenRules,
  onPassOrSwitch,
  onLobOrTackle,
  onShootStart,
  onShootRelease,
  onSwitchPlayer,
  onVirtualMove,
  onVirtualSprint,
}) => {
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [sprinting, setSprinting] = useState(false);

  const t = UI_TEXT[lang];
  const cameraOptions: { id: CameraMode; label: string }[] = [
    { id: 'broadcast', label: t.camBroadcast },
    { id: 'action', label: t.camAction },
    { id: 'tactical', label: t.camTactical },
    { id: 'behind', label: t.camBehind },
  ];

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

  // Radial SVG ring circumference for live shot-power gauge on the Shoot button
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

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between select-none">
      {/* Top Broadcast Scoreboard Bar */}
      <div className="flex flex-col gap-2 px-3 pt-3 sm:px-6">
        <div className="flex items-start justify-between gap-2">
          {/* Compact Broadcast Scorebug */}
          <div className="pointer-events-auto flex items-center gap-2.5 rounded-lg border border-white/15 bg-[#0a1220]/94 px-3 py-2 shadow-lg sm:gap-3 sm:px-3.5">
            {/* Home Team */}
            <div className="flex items-center gap-1.5 sm:gap-2">
              <span
                className="h-5 w-1.5 rounded-sm"
                style={{ backgroundColor: hud.homeClub.primaryColor }}
              />
              <span className="text-xs font-bold text-white whitespace-nowrap sm:text-sm">
                {getClubShort(hud.homeClub, lang)}
              </span>
            </div>

            {/* Score */}
            <div className="font-scoreboard flex items-center gap-1.5 rounded bg-black/50 px-2 py-0.5 text-base font-bold tracking-wider text-white sm:px-2.5 sm:text-lg">
              <span>{hud.homeStats.goals}</span>
              <span className="text-slate-500">-</span>
              <span>{hud.awayStats.goals}</span>
            </div>

            {/* Away Team */}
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

            {/* Clock & Half */}
            <div className="flex items-center gap-1.5 text-xs text-slate-300">
              <span className="font-scoreboard text-sm font-bold text-emerald-400">
                {displayClock}
              </span>
              <span aria-hidden="true" className="hidden text-slate-600 sm:inline">
                ·
              </span>
              <span className="hidden whitespace-nowrap sm:inline">{halfLabel}</span>
            </div>
          </div>

          {/* Utility Buttons: Language (AR/EN), Commentator Mic, Mute (mobile), Rules, Pause */}
          <div className="pointer-events-auto flex items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={onToggleLanguage}
              className="flex h-10 items-center gap-1.5 rounded-lg border border-white/15 bg-[#0a1220]/94 px-2.5 text-xs font-bold text-slate-100 transition-colors hover:bg-[#132038] whitespace-nowrap shrink-0"
              title={lang === 'ar' ? 'Switch to English' : 'التبديل إلى العربية'}
            >
              <Globe className="h-4 w-4 text-sky-400" />
              <span>{lang === 'ar' ? 'EN' : 'عربي'}</span>
            </button>

            <button
              type="button"
              onClick={onToggleCommentator}
              className="flex h-10 items-center gap-1.5 rounded-lg border border-white/15 bg-[#0a1220]/94 px-2.5 text-xs font-semibold text-slate-200 transition-colors hover:bg-[#132038] whitespace-nowrap shrink-0"
              title={commentatorEnabled ? t.commentatorOn : t.commentatorOff}
            >
              {commentatorEnabled ? (
                <Mic className="h-4 w-4 text-emerald-400" />
              ) : (
                <MicOff className="h-4 w-4 text-rose-400" />
              )}
              <span className="hidden md:inline">{t.commentatorShort}</span>
            </button>

            <button
              type="button"
              onClick={onToggleMute}
              className="flex h-10 w-10 items-center justify-center rounded-lg border border-white/15 bg-[#0a1220]/94 text-slate-200 transition-colors hover:bg-[#132038] sm:hidden"
              title={muted ? t.soundFans : t.muted}
            >
              {muted ? (
                <VolumeX className="h-4 w-4 text-rose-400" />
              ) : (
                <Volume2 className="h-4 w-4 text-emerald-400" />
              )}
            </button>

            <button
              type="button"
              onClick={onOpenRules}
              className="flex h-10 items-center gap-1.5 rounded-lg border border-white/15 bg-[#0a1220]/94 px-2.5 text-xs font-semibold text-slate-200 transition-colors hover:bg-[#132038] whitespace-nowrap shrink-0"
              title={t.rulesBtn}
            >
              <BookOpen className="h-4 w-4 text-amber-400" />
              <span className="hidden sm:inline">{t.rulesBtn}</span>
            </button>

            <button
              type="button"
              onClick={onTogglePause}
              className="flex h-10 items-center gap-1.5 rounded-lg border border-white/15 bg-[#0a1220]/94 px-2.5 text-xs font-semibold text-slate-200 transition-colors hover:bg-[#132038] whitespace-nowrap shrink-0"
              title={hud.isPaused ? t.resumeBtn : t.pauseBtn}
            >
              {hud.isPaused ? (
                <Play className="h-4 w-4 text-emerald-400" />
              ) : (
                <Pause className="h-4 w-4 text-slate-200" />
              )}
              <span className="hidden sm:inline">
                {hud.isPaused ? t.resumeBtn : t.pauseBtn}
              </span>
            </button>
          </div>
        </div>

        {/* Live Bilingual Commentator Broadcast Caption Ticker */}
        {commentatorEnabled && hud.commentaryText && (
          <div className="pointer-events-none flex justify-center">
            <div className="flex max-w-2xl items-center gap-2 rounded-md border border-white/12 bg-[#09111f]/90 px-3.5 py-1.5 text-xs font-semibold text-slate-100 shadow-lg">
              <Mic className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
              <span className="truncate sm:whitespace-normal">{hud.commentaryText}</span>
            </div>
          </div>
        )}
      </div>

      {/* Transient Rule / Goal / Set-Piece Broadcast Banner */}
      {hud.bannerTitle && (
        <div className="pointer-events-none mx-auto mt-1 flex flex-col items-center px-4 text-center">
          <div
            className={`rounded-lg border px-5 py-2 shadow-2xl transition-opacity duration-200 ${bannerColors}`}
          >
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

      {/* Universal 360° Gamepad Controls + Collapsible Center Utility Dock (Mobile, Tablet & Desktop Web) */}
      <div
        dir="ltr"
        className="relative flex w-full items-end justify-between px-4 pb-4 sm:px-7 sm:pb-6"
      >
        {/* LEFT ZONE: Full 360° Analog Virtual Joystick (All Devices) */}
        <div className="pointer-events-auto flex flex-col items-center gap-2">
          <Joystick360 onChange={onVirtualMove} size={136} />
        </div>

        {/* CENTER ZONE: Collapsible Broadcast Telemetry, Radar, Camera & Audio Dock */}
        <div dir={lang === 'ar' ? 'rtl' : 'ltr'} className="hidden flex-col items-center md:flex">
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
                    dot.team === 'home'
                      ? hud.homeClub.accentHex
                      : hud.awayClub.accentHex;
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

        {/* RIGHT ZONE: Pro Football Circular Action Buttons (SHOOT · PASS · LOB/TACKLE · SPRINT · SWITCH) */}
        <div
          style={{ touchAction: 'none' }}
          className="pointer-events-auto relative h-[156px] w-[192px] sm:h-[168px] sm:w-[214px]"
        >
          {/* Switch Player */}
          <button
            type="button"
            onPointerDown={(e) => {
              e.preventDefault();
              onSwitchPlayer();
            }}
            className="absolute left-0 top-1 flex h-12 w-12 flex-col items-center justify-center rounded-full border-2 border-slate-300/35 bg-[#121d33]/88 text-slate-100 shadow-lg transition-transform active:scale-95 hover:bg-[#1c2d4d]"
            title={t.btnSwitch}
          >
            <RefreshCw className="h-3.5 w-3.5 text-slate-300" />
            <span className="text-[10px] font-bold leading-tight">{t.btnSwitch}</span>
          </button>

          {/* Sprint */}
          <button
            type="button"
            onPointerDown={handleSprintDown}
            onPointerUp={handleSprintUp}
            onPointerCancel={handleSprintUp}
            onPointerLeave={handleSprintUp}
            className={`absolute right-1 top-0 flex h-14 w-14 flex-col items-center justify-center rounded-full border-2 shadow-lg transition-transform active:scale-95 ${
              sprinting
                ? 'border-amber-300 bg-amber-500 text-slate-950'
                : 'border-amber-400/55 bg-[#291b06]/88 text-amber-200 hover:bg-[#3b2708]'
            }`}
          >
            <Zap className="h-4 w-4" />
            <span className="text-[11px] font-extrabold leading-tight">{t.btnSprint}</span>
          </button>

          {/* Cross / Slide Tackle */}
          <button
            type="button"
            onPointerDown={(e) => {
              e.preventDefault();
              onLobOrTackle();
            }}
            className="absolute bottom-[58px] left-[36px] flex h-14 w-14 flex-col items-center justify-center rounded-full border-2 border-violet-300/55 bg-[#221642]/88 text-violet-100 shadow-lg transition-transform active:scale-95 hover:bg-[#31205e] sm:left-[44px]"
          >
            <span className="text-xs font-extrabold leading-tight">{t.btnLob}</span>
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
            className="absolute bottom-0 left-[22px] flex h-[68px] w-[68px] flex-col items-center justify-center rounded-full border-2 border-sky-300/80 bg-sky-600/92 text-white shadow-2xl transition-transform active:scale-92 hover:bg-sky-500 sm:h-[72px] sm:w-[72px]"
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
