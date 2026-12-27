import { useCallback, useEffect, useRef, useState } from 'react';
import { MatchOverlay } from './components/MatchOverlay';
import { ScoreboardHUD } from './components/ScoreboardHUD';
import { FootballEngine } from './game/engine';
import { getClubName } from './game/i18n';
import {
  loadCareerProfile,
  recordCompletedMatch,
  saveCareerProfile,
} from './game/storage';
import {
  CameraMode,
  CareerProfile,
  ClubKit,
  CLUBS,
  createEmptyTeamStats,
  DifficultyLevel,
  GameHudSnapshot,
  Language,
  StadiumLighting,
} from './game/types';

const INITIAL_HUD: GameHudSnapshot = {
  language: 'ar',
  phase: 'menu',
  half: 1,
  matchMinutes: 0,
  stoppageMinutes: 2,
  isPaused: false,
  homeClub: CLUBS[0],
  awayClub: CLUBS[2],
  homeStats: createEmptyTeamStats(),
  awayStats: createEmptyTeamStats(),
  controlledPlayerName: '',
  controlledPlayerNumber: 9,
  controlledPlayerStamina: 100,
  shotPower: 0,
  bannerTitle: null,
  bannerSubtitle: null,
  bannerAccent: 'emerald',
  commentaryText: null,
  setPieceTeam: null,
  events: [],
  radar: [],
  cameraMode: 'broadcast',
  lighting: 'night',
  crowdExcitement: 0.2,
};

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<FootballEngine | null>(null);

  const [profile, setProfile] = useState<CareerProfile>(() => loadCareerProfile());
  const profileRef = useRef<CareerProfile>(profile);
  profileRef.current = profile;

  const [lang, setLang] = useState<Language>(() => profile.language || 'ar');
  const [commentatorEnabled, setCommentatorEnabled] = useState<boolean>(
    () => profile.commentatorEnabled ?? true,
  );
  const [hud, setHud] = useState<GameHudSnapshot>(() => ({
    ...INITIAL_HUD,
    language: profile.language || 'ar',
  }));

  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(0.72);
  const [showRulesModal, setShowRulesModal] = useState(false);

  // Keep HTML lang & dir synced with active language (RTL for Arabic, LTR for English)
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    engineRef.current?.setLanguage(lang);
  }, [lang]);

  // Initialize Three.js WebGL Football Engine once inside dedicated isolated container ref
  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;

    const engine = new FootballEngine(
      mount,
      (snapshot) => {
        setHud(snapshot);
      },
      (homeClub, awayClub, homeStats, awayStats, difficulty) => {
        const curLang = profileRef.current.language || 'ar';
        const updated = recordCompletedMatch(
          profileRef.current,
          getClubName(homeClub, curLang),
          getClubName(awayClub, curLang),
          homeStats.goals,
          awayStats.goals,
          difficulty,
        );
        setProfile(updated);
      },
    );

    engine.setLanguage(profileRef.current.language || 'ar');
    engine.commentator.setEnabled(profileRef.current.commentatorEnabled ?? true);
    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const handleUpdateProfile = useCallback((next: CareerProfile) => {
    setProfile(next);
    saveCareerProfile(next);
  }, []);

  const handleToggleLanguage = useCallback(() => {
    setLang((prev) => {
      const next: Language = prev === 'ar' ? 'en' : 'ar';
      const updated: CareerProfile = { ...profileRef.current, language: next };
      setProfile(updated);
      saveCareerProfile(updated);
      return next;
    });
  }, []);

  const handleToggleCommentator = useCallback(() => {
    setCommentatorEnabled((prev) => {
      const next = !prev;
      engineRef.current?.commentator.setEnabled(next);
      const updated: CareerProfile = { ...profileRef.current, commentatorEnabled: next };
      setProfile(updated);
      saveCareerProfile(updated);
      return next;
    });
  }, []);

  const handleStartMatch = useCallback(
    (
      home: ClubKit,
      away: ClubKit,
      difficulty: DifficultyLevel,
      halfMinutes: 2 | 3 | 5,
    ) => {
      engineRef.current?.startNewMatch(home, away, difficulty, halfMinutes);
    },
    [],
  );

  const handleToggleMute = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.audio.unlock();
    const nextMuted = !engine.audio.isMuted();
    engine.audio.setMuted(nextMuted);
    engine.commentator.setMuted(nextMuted);
    setMuted(nextMuted);
  }, []);

  const handleVolumeChange = useCallback((v: number) => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.audio.unlock();
    engine.audio.setVolume(v);
    engine.commentator.setVolume(v);
    if (v > 0 && engine.audio.isMuted()) {
      engine.audio.setMuted(false);
      engine.commentator.setMuted(false);
      setMuted(false);
    }
    setVolume(v);
  }, []);

  const handleCameraChange = useCallback((mode: CameraMode) => {
    engineRef.current?.setCameraMode(mode);
  }, []);

  const handleLightingChange = useCallback((mode: StadiumLighting) => {
    engineRef.current?.setLighting(mode);
  }, []);

  const handleTogglePause = useCallback(() => {
    engineRef.current?.togglePause();
  }, []);

  const handleStartSecondHalf = useCallback(() => {
    engineRef.current?.startSecondHalf();
  }, []);

  const handleReturnToMenu = useCallback(() => {
    setShowRulesModal(false);
    engineRef.current?.returnToMenu();
  }, []);

  const handleVirtualMove = useCallback((x: number, z: number) => {
    engineRef.current?.setVirtualInput({ moveX: x, moveZ: z });
  }, []);

  const handleVirtualSprint = useCallback((sprint: boolean) => {
    engineRef.current?.setVirtualInput({ sprint });
  }, []);

  return (
    <main className="relative h-full w-full overflow-hidden bg-[#070b14]">
      {/* Dedicated isolated WebGL canvas container (never re-created on React UI updates) */}
      <div
        ref={canvasMountRef}
        className="h-full w-full"
        aria-label={lang === 'ar' ? 'ملعب كرة القدم ثلاثي الأبعاد' : '3D Football Stadium'}
      />

      {/* Live Match Broadcast HUD (visible whenever a match is active) */}
      {hud.phase !== 'menu' && (
        <ScoreboardHUD
          hud={hud}
          lang={lang}
          muted={muted}
          volume={volume}
          commentatorEnabled={commentatorEnabled}
          onToggleLanguage={handleToggleLanguage}
          onToggleCommentator={handleToggleCommentator}
          onToggleMute={handleToggleMute}
          onVolumeChange={handleVolumeChange}
          onCameraChange={handleCameraChange}
          onLightingChange={handleLightingChange}
          onTogglePause={handleTogglePause}
          onOpenRules={() => {
            if (!hud.isPaused && hud.phase === 'playing') {
              engineRef.current?.togglePause();
            }
            setShowRulesModal(true);
          }}
          onPassOrSwitch={() => engineRef.current?.triggerPassOrSwitch()}
          onLobOrTackle={() => engineRef.current?.triggerLobOrTackle()}
          onShootStart={() => engineRef.current?.triggerShootStart()}
          onShootRelease={() => engineRef.current?.triggerShootRelease()}
          onSwitchPlayer={() => engineRef.current?.switchControlledPlayer()}
          onVirtualMove={handleVirtualMove}
          onVirtualSprint={handleVirtualSprint}
        />
      )}

      {/* Pre-Match Lobby, Club Profile, Rules Guide, Pause, Half-Time & Full-Time Overlays */}
      <MatchOverlay
        hud={hud}
        lang={lang}
        profile={profile}
        showRulesModal={showRulesModal}
        muted={muted}
        commentatorEnabled={commentatorEnabled}
        onToggleLanguage={handleToggleLanguage}
        onToggleCommentator={handleToggleCommentator}
        onCloseRules={() => {
          setShowRulesModal(false);
          if (hud.isPaused) engineRef.current?.togglePause();
        }}
        onToggleMute={handleToggleMute}
        onStartMatch={handleStartMatch}
        onUpdateProfile={handleUpdateProfile}
        onLightingChange={handleLightingChange}
        onStartSecondHalf={handleStartSecondHalf}
        onResumePause={handleTogglePause}
        onReturnToMenu={handleReturnToMenu}
      />
    </main>
  );
}
