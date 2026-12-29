import { useCallback, useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { ErrorBoundary } from './components/ErrorBoundary';
import { MatchOverlay } from './components/MatchOverlay';
import { ScoreboardHUD } from './components/ScoreboardHUD';
import { signInWithGoogle, signOutUser, subscribeToAuth } from './firebase';
import {
  fetchGlobalLeaderboard,
  loadCloudCareerProfile,
  syncCareerToCloud,
} from './game/cloudSync';
import { FootballEngine, MatchStartOptions } from './game/engine';
import { gpSetMuteHandler } from './game/gamepix';
import {
  GuestAction,
  normalizeRoomCode,
  OnlineErrorKind,
  OnlineSession,
  OnlineStatus,
  onlineStatusText,
} from './game/online';
import { getClubName } from './game/i18n';
import {
  advanceTournamentAfterPlayerMatch,
  loadCareerProfile,
  normalizeCareerProfile,
  recordCompletedMatch,
  saveCareerProfile,
} from './game/storage';
import {
  CameraMode,
  CareerProfile,
  ClubKit,
  CLUBS,
  createEmptyTeamStats,
  DEFAULT_FORMATION,
  DifficultyLevel,
  FormationId,
  GameHudSnapshot,
  Language,
  LeaderboardEntry,
  MatchContext,
  MatchRewardSummary,
  StadiumLighting,
  StadiumTheme,
  TacticMode,
  WeatherType,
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
  skillCooldown: 0,
  tactic: 'balanced',
  formation: DEFAULT_FORMATION,
  weather: 'clear',
  stadiumTheme: 'european',
  isReplay: false,
  isKnockout: false,
  subsRemaining: 3,
  activeHomePlayers: [],
  homeBench: [],
  shootout: null,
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

function ChampionsPitchApp() {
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
    weather: profile.preferredWeather || 'clear',
    stadiumTheme: profile.preferredStadium || 'european',
  }));

  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(0.72);
  const [showRulesModal, setShowRulesModal] = useState(false);
  const [lastCoinsEarned, setLastCoinsEarned] = useState<number | null>(null);
  const [lastRewards, setLastRewards] = useState<MatchRewardSummary | null>(null);
  // Why the current match was started (league fixture / daily challenge),
  // so its real result feeds those systems in recordCompletedMatch.
  const matchContextRef = useRef<MatchContext>({ kind: 'friendly' });

  // Firebase Auth + Cloud Save + Global Leaderboard State
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [cloudSyncing, setCloudSyncing] = useState(false);
  const [cloudSynced, setCloudSynced] = useState(false);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);

  // ---- Online vs friend (room code, host-authoritative; see game/online.ts) ----
  const [onlineOpen, setOnlineOpen] = useState(false);
  const [onlineStatus, setOnlineStatus] = useState<OnlineStatus>('idle');
  const [onlineError, setOnlineError] = useState<OnlineErrorKind | null>(null);
  const [onlineRole, setOnlineRole] = useState<'host' | 'guest' | null>(null);
  const [roomCode, setRoomCode] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [onlineRtt, setOnlineRtt] = useState<number | null>(null);
  const [codeCopied, setCodeCopied] = useState(false);
  const sessionRef = useRef<OnlineSession | null>(null);
  const onlineRoleRef = useRef<'host' | 'guest' | null>(null);
  onlineRoleRef.current = onlineRole;
  const onlineMatchRef = useRef(false);
  const hudRef = useRef(hud);
  hudRef.current = hud;
  const guestInputRef = useRef({ moveX: 0, moveZ: 0, sprint: false, seq: 0 });
  const guestInputSentAtRef = useRef(0);

  const sendGuestInput = useCallback((force = false) => {
    const now = performance.now();
    if (!force && now - guestInputSentAtRef.current < 33) return;
    guestInputSentAtRef.current = now;
    const input = guestInputRef.current;
    let { moveX, moveZ } = input;
    // Behind-camera guest: joystick is camera-relative; convert to world
    // axes for the away team's attack direction before sending to the host.
    if (hudRef.current.cameraMode === 'behind') {
      const dir = hudRef.current.half === 1 ? -1 : 1; // away attack dir
      const wx = -moveZ * dir;
      const wz = moveX * dir;
      moveX = wx;
      moveZ = wz;
    }
    sessionRef.current?.send({
      type: 'input',
      input: { moveX, moveZ, sprint: input.sprint, seq: ++input.seq },
    });
  }, []);

  const sendGuestAction = useCallback((action: GuestAction) => {
    sessionRef.current?.send({ type: 'action', action });
  }, []);

  const ensureOnlineSession = useCallback((): OnlineSession => {
    if (sessionRef.current) return sessionRef.current;
    const session = new OnlineSession({
      onStatus: (status, errorKind) => {
        setOnlineStatus(status);
        setOnlineError(errorKind);
        if ((status === 'disconnected' || status === 'error') && onlineMatchRef.current) {
          // Friend dropped mid-match: guest returns to menu; host keeps
          // playing the same match against the AI (away control reverts).
          onlineMatchRef.current = false;
          if (onlineRoleRef.current === 'guest') engineRef.current?.returnToMenu();
          engineRef.current?.setOnlineRole('off');
        }
      },
      onRtt: (rtt) => setOnlineRtt(rtt),
      onMessage: (msg) => {
        const engine = engineRef.current;
        if (!engine) return;
        if (onlineRoleRef.current === 'host') {
          if (msg.type === 'input') engine.applyGuestInput(msg.input);
          else if (msg.type === 'action') engine.applyGuestAction(msg.action);
          else if (msg.type === 'toMenu') {
            engine.applyGuestInput({ moveX: 0, moveZ: 0, sprint: false, seq: 0 });
          }
          return;
        }
        if (onlineRoleRef.current !== 'guest') return;
        if (msg.type === 'start') {
          const home =
            CLUBS.find((c) => c.id === msg.config.homeClubId) ?? CLUBS[0];
          const away =
            CLUBS.find((c) => c.id === msg.config.awayClubId) ?? CLUBS[2];
          setLastCoinsEarned(null);
          setLastRewards(null);
          matchContextRef.current = { kind: 'friendly' };
          onlineMatchRef.current = true;
          engine.setOnlineRole('guest');
          engine.startNewMatch(home, away, msg.config.difficulty, msg.config.halfMinutes, {
            weather: msg.config.weather,
            stadiumTheme: msg.config.stadiumTheme,
          });
          setOnlineOpen(false);
        } else if (msg.type === 'snapshot') {
          if (onlineMatchRef.current) engine.applyOnlineSnapshot(msg.snapshot);
        } else if (msg.type === 'toMenu') {
          onlineMatchRef.current = false;
          engine.returnToMenu();
          engine.setOnlineRole('off');
        }
      },
    });
    sessionRef.current = session;
    return session;
  }, []);

  const handleCreateRoom = useCallback(async () => {
    setCodeCopied(false);
    setOnlineRole('host');
    try {
      const code = await ensureOnlineSession().hostRoom();
      setRoomCode(code);
    } catch {
      // Status line already shows the reason.
    }
  }, [ensureOnlineSession]);

  const handleJoinRoom = useCallback(async () => {
    setOnlineRole('guest');
    try {
      await ensureOnlineSession().joinRoom(joinCode);
      setRoomCode(normalizeRoomCode(joinCode));
    } catch {
      // Status line already shows the reason.
    }
  }, [ensureOnlineSession, joinCode]);

  const handleLeaveOnline = useCallback(() => {
    sessionRef.current?.close();
    if (onlineRoleRef.current === 'guest' && onlineMatchRef.current) {
      engineRef.current?.returnToMenu();
    }
    onlineMatchRef.current = false;
    engineRef.current?.setOnlineRole('off');
    setOnlineRole(null);
    setRoomCode('');
    setOnlineRtt(null);
    setOnlineOpen(false);
  }, []);

  const handleStartOnlineMatch = useCallback(() => {
    const engine = engineRef.current;
    const session = sessionRef.current;
    if (!engine || !session?.connected) return;
    const home = hudRef.current.homeClub;
    const away = hudRef.current.awayClub;
    const weather = profileRef.current.preferredWeather || 'clear';
    const stadiumTheme = profileRef.current.preferredStadium || 'european';
    setLastCoinsEarned(null);
    setLastRewards(null);
    matchContextRef.current = { kind: 'friendly' };
    onlineMatchRef.current = true;
    engine.setOnlineRole('host');
    engine.startNewMatch(home, away, 'medium', 3, { weather, stadiumTheme });
    session.send({
      type: 'start',
      config: {
        homeClubId: home.id,
        awayClubId: away.id,
        difficulty: 'medium',
        halfMinutes: 3,
        weather,
        stadiumTheme,
      },
    });
    setOnlineOpen(false);
  }, []);

  // Host streams authoritative snapshots at ~20 Hz during the match.
  useEffect(() => {
    if (onlineRole !== 'host' || onlineStatus !== 'connected') return;
    const timer = window.setInterval(() => {
      if (!onlineMatchRef.current || hudRef.current.phase === 'menu') return;
      const engine = engineRef.current;
      if (engine) {
        sessionRef.current?.send({ type: 'snapshot', snapshot: engine.getOnlineSnapshot() });
      }
    }, 50);
    return () => window.clearInterval(timer);
  }, [onlineRole, onlineStatus]);

  // Guest input heartbeat (also keeps the host's stale-input failsafe fed).
  useEffect(() => {
    if (onlineRole !== 'guest' || onlineStatus !== 'connected') return;
    const timer = window.setInterval(() => {
      if (onlineMatchRef.current) sendGuestInput(true);
    }, 100);
    return () => window.clearInterval(timer);
  }, [onlineRole, onlineStatus, sendGuestInput]);

  // Guest keyboard: same keys as solo, but sent to the host.
  useEffect(() => {
    if (onlineRole !== 'guest' || onlineStatus !== 'connected') return;
    const keys = new Set<string>();
    const updateMove = () => {
      let x = 0;
      let z = 0;
      if (keys.has('KeyW') || keys.has('ArrowUp')) z -= 1;
      if (keys.has('KeyS') || keys.has('ArrowDown')) z += 1;
      if (keys.has('KeyA') || keys.has('ArrowLeft')) x -= 1;
      if (keys.has('KeyD') || keys.has('ArrowRight')) x += 1;
      guestInputRef.current.moveX = x;
      guestInputRef.current.moveZ = z;
      guestInputRef.current.sprint = keys.has('ShiftLeft') || keys.has('ShiftRight');
      engineRef.current?.setVirtualInput({ moveX: x, moveZ: z, sprint: guestInputRef.current.sprint });
      sendGuestInput();
    };
    const isFormTarget = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      return t?.tagName === 'INPUT' || t?.tagName === 'TEXTAREA';
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (isFormTarget(e) || !onlineMatchRef.current) return;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Tab'].includes(e.code)) {
        e.preventDefault();
      }
      keys.add(e.code);
      updateMove();
      if (e.repeat) return;
      if (e.code === 'Space' || e.code === 'KeyL') sendGuestAction('shootStart');
      else if (e.code === 'KeyJ' || e.code === 'KeyX' || e.code === 'Enter') sendGuestAction('pass');
      else if (e.code === 'KeyK' || e.code === 'KeyC') sendGuestAction('lob');
      else if (e.code === 'KeyV' || e.code === 'KeyF') sendGuestAction('skill');
      else if (e.code === 'KeyQ' || e.code === 'KeyE' || e.code === 'Tab') sendGuestAction('switch');
      else if (e.code === 'Escape' || e.code === 'KeyP') sendGuestAction('pause');
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keys.delete(e.code);
      updateMove();
      if (e.code === 'Space' || e.code === 'KeyL') sendGuestAction('shootRelease');
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [onlineRole, onlineStatus, sendGuestAction, sendGuestInput]);

  const refreshLeaderboard = useCallback(async () => {
    try {
      const rows = await fetchGlobalLeaderboard();
      setLeaderboard(rows);
    } catch {
      // Logged via handleFirestoreError
    }
  }, []);

  const pushProfileToCloud = useCallback(
    async (next: CareerProfile) => {
      if (!authUser) return;
      setCloudSyncing(true);
      try {
        await syncCareerToCloud(next);
        setCloudSynced(true);
        await refreshLeaderboard();
      } catch {
        // Logged via handleFirestoreError
      } finally {
        setCloudSyncing(false);
      }
    },
    [authUser, refreshLeaderboard],
  );

  // Subscribe to Firebase Auth changes and auto-hydrate cloud career profile
  useEffect(() => {
    const unsub = subscribeToAuth(async (user) => {
      setAuthUser(user);
      if (user) {
        setCloudSyncing(true);
        try {
          const cloudProfile = await loadCloudCareerProfile(user.uid, profileRef.current);
          if (cloudProfile) {
            // Merge keeping whichever has more progress
            const merged: CareerProfile = normalizeCareerProfile(
              cloudProfile.matchesPlayed >= profileRef.current.matchesPlayed
                ? cloudProfile
                : {
                    ...profileRef.current,
                    coins: Math.max(profileRef.current.coins, cloudProfile.coins),
                  },
            );
            setProfile(merged);
            saveCareerProfile(merged);
            setLang(merged.language);
            await syncCareerToCloud(merged);
          } else {
            const namedProfile: CareerProfile = {
              ...profileRef.current,
              managerName:
                profileRef.current.managerName === 'المدرب البطل' && user.displayName
                  ? user.displayName.slice(0, 28)
                  : profileRef.current.managerName,
            };
            setProfile(namedProfile);
            saveCareerProfile(namedProfile);
            await syncCareerToCloud(namedProfile);
          }
          setCloudSynced(true);
        } catch {
          // Handled safely
        } finally {
          setCloudSyncing(false);
        }
      } else {
        setCloudSynced(false);
      }
      void refreshLeaderboard();
    });
    return unsub;
  }, [refreshLeaderboard]);

  // Keep HTML lang & dir synced with active language
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    engineRef.current?.setLanguage(lang);
  }, [lang]);

  // Initialize Three.js WebGL Football Engine inside isolated container ref
  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;

    const engine = new FootballEngine(
      mount,
      (snapshot) => {
        setHud((prev) => ({
          ...snapshot,
          formation: snapshot.formation ?? prev.formation ?? DEFAULT_FORMATION,
        }));
      },
      (homeClub, awayClub, homeStats, awayStats, difficulty, penHome, penAway, isKnockout) => {
        // Online guest: the result belongs to the host's home team, not to
        // this player's career — never record it here.
        if (onlineRoleRef.current === 'guest' && onlineMatchRef.current) return;
        const curProfile = profileRef.current;
        const curLang = curProfile.language || 'ar';

        let updatedTournament = curProfile.tournament;
        let wonCup = false;
        if (isKnockout && curProfile.tournament?.active) {
          const res = advanceTournamentAfterPlayerMatch(
            curProfile.tournament,
            homeStats.goals,
            awayStats.goals,
            penHome,
            penAway,
          );
          updatedTournament = res.nextTournament;
          wonCup = res.wonCup;
        }

        const { nextProfile, coinsEarned, rewards } = recordCompletedMatch(
          { ...curProfile, tournament: updatedTournament },
          getClubName(homeClub, curLang),
          getClubName(awayClub, curLang),
          homeStats.goals,
          awayStats.goals,
          difficulty,
          penHome,
          penAway,
          wonCup,
          matchContextRef.current,
        );
        matchContextRef.current = { kind: 'friendly' };

        setLastCoinsEarned(coinsEarned);
        setLastRewards(rewards);
        setProfile(nextProfile);
        void syncCareerToCloud(nextProfile)
          .then(() => fetchGlobalLeaderboard())
          .then((rows) => setLeaderboard(rows))
          .catch(() => {});
      },
      {
        language: profileRef.current.language || 'ar',
        commentatorEnabled: profileRef.current.commentatorEnabled ?? true,
        weather: profileRef.current.preferredWeather || 'clear',
        stadiumTheme: profileRef.current.preferredStadium || 'european',
      },
    );

    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const handleUpdateProfile = useCallback(
    (next: CareerProfile) => {
      setProfile(next);
      saveCareerProfile(next);
      void pushProfileToCloud(next);
    },
    [pushProfileToCloud],
  );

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
      opts?: MatchStartOptions & { context?: MatchContext; formation?: FormationId },
    ) => {
      setLastCoinsEarned(null);
      setLastRewards(null);
      matchContextRef.current =
        opts?.context ?? (opts?.isKnockout ? { kind: 'tournament' } : { kind: 'friendly' });
      const { context: _context, ...engineOpts } = opts ?? {};
      // engineOpts carries the chosen `formation` through to the engine's
      // start options (consumed there once wired; harmless until then).
      engineRef.current?.startNewMatch(home, away, difficulty, halfMinutes, engineOpts);
      if (engineOpts.formation) {
        const chosen = engineOpts.formation;
        setHud((prev) => ({ ...prev, formation: chosen }));
      }
    },
    [],
  );

  const handleStartStandaloneShootout = useCallback(
    (
      home: ClubKit,
      away: ClubKit,
      difficulty: DifficultyLevel,
      weather: WeatherType,
      stadiumTheme: StadiumTheme,
    ) => {
      setLastCoinsEarned(null);
      setLastRewards(null);
      matchContextRef.current = { kind: 'friendly' };
      engineRef.current?.startStandaloneShootout(home, away, difficulty, weather, stadiumTheme);
    },
    [],
  );

  useEffect(() => {
    gpSetMuteHandler((nextMuted) => {
      const engine = engineRef.current;
      if (!engine) return;
      engine.audio.setMuted(nextMuted);
      engine.commentator.setMuted(nextMuted);
      setMuted(nextMuted);
    });
  }, []);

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

  const handleWeatherChange = useCallback((weather: WeatherType) => {
    engineRef.current?.setWeather(weather);
    const updated: CareerProfile = { ...profileRef.current, preferredWeather: weather };
    setProfile(updated);
    saveCareerProfile(updated);
  }, []);

  const handleStadiumThemeChange = useCallback((theme: StadiumTheme) => {
    engineRef.current?.setStadiumTheme(theme);
    const updated: CareerProfile = { ...profileRef.current, preferredStadium: theme };
    setProfile(updated);
    saveCareerProfile(updated);
  }, []);

  const handleTacticChange = useCallback((tactic: TacticMode) => {
    engineRef.current?.setTactic(tactic);
  }, []);

  const handleFormationChange = useCallback((formation: FormationId) => {
    // Safe until the engine exposes setFormation: optional call on a
    // widened view of the engine, plus an optimistic HUD update so the
    // panel reflects the choice immediately.
    const engine = engineRef.current as
      | (FootballEngine & { setFormation?: (f: FormationId) => void })
      | null;
    engine?.setFormation?.(formation);
    setHud((prev) => ({ ...prev, formation }));
  }, []);

  const handleSubstitute = useCallback((outPlayerId: string, benchIndex: number) => {
    engineRef.current?.substitutePlayer(outPlayerId, benchIndex);
  }, []);

  const handleReturnToMenu = useCallback(() => {
    setShowRulesModal(false);
    if (onlineMatchRef.current && onlineRoleRef.current) {
      // Keep the room connected for a rematch; only the match ends.
      onlineMatchRef.current = false;
      sessionRef.current?.send({ type: 'toMenu' });
    }
    engineRef.current?.returnToMenu();
    engineRef.current?.setOnlineRole('off');
  }, []);

  const handleSignInGoogle = useCallback(async () => {
    try {
      await signInWithGoogle();
    } catch {
      // Popup dismissed or blocked
    }
  }, []);

  const handleSignOut = useCallback(async () => {
    try {
      await signOutUser();
    } catch {
      // Ignore
    }
  }, []);

  return (
    <main className="relative h-full w-full overflow-hidden bg-[#09101f]">
      <div
        ref={canvasMountRef}
        className="h-full w-full touch-none bg-[#09101f]"
        aria-label={lang === 'ar' ? 'ملعب كرة القدم ثلاثي الأبعاد' : '3D Football Stadium'}
      />

      {hud.webglLost && (
        <div className="pointer-events-auto fixed inset-0 z-10 flex items-center justify-center bg-[#09101f]/95 p-4 text-center">
          <div className="max-w-sm rounded-xl border border-white/15 bg-[#0e1729] px-6 py-5 text-slate-100 shadow-2xl">
            <div className="text-base font-extrabold text-white">
              {lang === 'ar'
                ? 'جاري استعادة العرض ثلاثي الأبعاد...'
                : 'Restoring 3D Stadium View...'}
            </div>
            <p className="mt-1.5 text-xs text-slate-300">
              {lang === 'ar'
                ? 'تم تفعيل وضع توفير الذاكرة تلقائياً لضمان سلاسة اللعب على جهازك.'
                : 'Low-memory graphics mode has been enabled automatically for smooth play.'}
            </p>
            <button
              type="button"
              onClick={() => engineRef.current?.recoverWebGLContext()}
              className="mt-4 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-500"
            >
              {lang === 'ar' ? 'إعادة تشغيل العرض الآن' : 'Restore 3D View Now'}
            </button>
          </div>
        </div>
      )}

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
          onWeatherChange={handleWeatherChange}
          onTacticChange={handleTacticChange}
          onFormationChange={handleFormationChange}
          onSubstitute={handleSubstitute}
          onSkipReplay={() =>
            onlineRole === 'guest' ? sendGuestAction('skipReplay') : engineRef.current?.skipReplay()
          }
          onTogglePause={() =>
            onlineRole === 'guest' ? sendGuestAction('pause') : engineRef.current?.togglePause()
          }
          onReturnToMenu={handleReturnToMenu}
          onOpenRules={() => {
            if (!hud.isPaused && hud.phase === 'playing') {
              engineRef.current?.togglePause();
            }
            setShowRulesModal(true);
          }}
          onPassOrSwitch={() =>
            onlineRole === 'guest' ? sendGuestAction('pass') : engineRef.current?.triggerPassOrSwitch()
          }
          onLobOrTackle={() =>
            onlineRole === 'guest' ? sendGuestAction('lob') : engineRef.current?.triggerLobOrTackle()
          }
          onSkillMove={() =>
            onlineRole === 'guest' ? sendGuestAction('skill') : engineRef.current?.triggerSkillMove()
          }
          onShootStart={() =>
            onlineRole === 'guest' ? sendGuestAction('shootStart') : engineRef.current?.triggerShootStart()
          }
          onShootRelease={() =>
            onlineRole === 'guest' ? sendGuestAction('shootRelease') : engineRef.current?.triggerShootRelease()
          }
          onSwitchPlayer={() =>
            onlineRole === 'guest' ? sendGuestAction('switch') : engineRef.current?.switchControlledPlayer()
          }
          onVirtualMove={(x, z) => {
            engineRef.current?.setVirtualInput({ moveX: x, moveZ: z });
            if (onlineRole === 'guest') {
              guestInputRef.current.moveX = x;
              guestInputRef.current.moveZ = z;
              sendGuestInput();
            }
          }}
          onVirtualSprint={(sprint) => {
            engineRef.current?.setVirtualInput({ sprint });
            if (onlineRole === 'guest') {
              guestInputRef.current.sprint = sprint;
              sendGuestInput(true);
            }
          }}
        />
      )}

      <MatchOverlay
        hud={hud}
        lang={lang}
        profile={profile}
        authUser={authUser}
        cloudSyncing={cloudSyncing}
        cloudSynced={cloudSynced}
        leaderboard={leaderboard}
        lastCoinsEarned={lastCoinsEarned}
        lastRewards={lastRewards}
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
        onStartStandaloneShootout={handleStartStandaloneShootout}
        onStartKnockoutShootout={() => engineRef.current?.startPenaltyShootout()}
        onUpdateProfile={handleUpdateProfile}
        onLightingChange={handleLightingChange}
        onWeatherChange={handleWeatherChange}
        onStadiumThemeChange={handleStadiumThemeChange}
        onSignInGoogle={handleSignInGoogle}
        onSignOut={handleSignOut}
        onRefreshLeaderboard={refreshLeaderboard}
        onStartSecondHalf={() =>
          onlineRole === 'guest' ? sendGuestAction('secondHalf') : engineRef.current?.startSecondHalf()
        }
        onResumePause={() =>
          onlineRole === 'guest' ? sendGuestAction('pause') : engineRef.current?.togglePause()
        }
        onReturnToMenu={handleReturnToMenu}
      />

      {/* Online vs friend: entry (menu), live pill (match), room panel */}
      {hud.phase === 'menu' && !onlineOpen && (
        <button
          type="button"
          onClick={() => setOnlineOpen(true)}
          className="fixed bottom-4 left-1/2 z-40 -translate-x-1/2 rounded-full border border-sky-300/50 bg-sky-600/95 px-5 py-2.5 text-sm font-extrabold text-white shadow-2xl hover:bg-sky-500"
        >
          🌐 {lang === 'ar' ? 'أونلاين ضد صديق' : 'Online vs Friend'}
          {onlineStatus === 'connected' ? ' • ✓' : ''}
        </button>
      )}

      {onlineRole && onlineStatus === 'connected' && hud.phase !== 'menu' && (
        <div className="fixed left-1/2 top-[4.5rem] z-30 flex -translate-x-1/2 items-center gap-2 rounded-full border border-sky-300/40 bg-[#0e1729]/90 px-3 py-1 text-[11px] font-bold text-sky-100 shadow-xl">
          <span>
            🌐 {roomCode} •{' '}
            {onlineRole === 'host'
              ? lang === 'ar' ? 'أنت المضيف' : 'You host'
              : lang === 'ar' ? 'أنت الضيف' : 'You are guest'}
            {onlineRtt !== null ? ` • ${onlineRtt}ms` : ''}
          </span>
          <button
            type="button"
            onClick={handleLeaveOnline}
            className="rounded-full bg-rose-600/90 px-2 py-0.5 text-white hover:bg-rose-500"
          >
            {lang === 'ar' ? 'مغادرة' : 'Leave'}
          </button>
        </div>
      )}

      {onlineOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-sm rounded-2xl border border-sky-300/30 bg-[#0e1729] p-5 text-slate-100 shadow-2xl">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-extrabold text-white">
                🌐 {lang === 'ar' ? 'أونلاين ضد صديق' : 'Online vs Friend'}
              </h2>
              <button
                type="button"
                onClick={() => setOnlineOpen(false)}
                className="rounded-lg bg-white/10 px-2.5 py-1 text-xs font-bold hover:bg-white/20"
              >
                ✕
              </button>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-slate-300">
              {lang === 'ar'
                ? 'بدون حساب: أنشئ غرفة وشارك الرمز، أو ادخل رمز صديقك. المضيف يحاكي المباراة والضيف يتحكم بالفريق الثاني — أبقِ الصفحة مفتوحة طوال المباراة.'
                : 'No account: create a room and share the code, or enter your friend\'s code. The host simulates the match and the guest controls the other team — keep this page open.'}
            </p>
            <div
              className={`mt-3 rounded-lg px-3 py-2 text-center text-xs font-bold ${
                onlineStatus === 'connected'
                  ? 'bg-emerald-600/25 text-emerald-200'
                  : onlineStatus === 'error'
                    ? 'bg-rose-600/25 text-rose-200'
                    : 'bg-white/10 text-slate-200'
              }`}
            >
              {onlineStatusText(onlineStatus, lang, onlineError)}
              {onlineStatus === 'connected' && onlineRtt !== null ? ` • ${onlineRtt}ms` : ''}
            </div>

            {(onlineStatus === 'idle' ||
              onlineStatus === 'error' ||
              onlineStatus === 'disconnected') && (
              <>
                <button
                  type="button"
                  onClick={() => void handleCreateRoom()}
                  className="mt-4 w-full rounded-xl bg-sky-600 px-4 py-3 text-sm font-extrabold text-white hover:bg-sky-500"
                >
                  {lang === 'ar' ? 'إنشاء غرفة جديدة' : 'Create a room'}
                </button>
                <div className="my-3 flex items-center gap-2 text-[11px] text-slate-400">
                  <span className="h-px flex-1 bg-white/15" />
                  {lang === 'ar' ? 'أو انضم برمز صديقك' : 'or join with a code'}
                  <span className="h-px flex-1 bg-white/15" />
                </div>
                <div className="flex gap-2">
                  <input
                    value={joinCode}
                    onChange={(e) => setJoinCode(normalizeRoomCode(e.target.value))}
                    placeholder="ABCDE"
                    dir="ltr"
                    autoCapitalize="characters"
                    autoCorrect="off"
                    className="min-w-0 flex-1 rounded-xl border border-white/20 bg-black/40 px-3 py-3 text-center text-lg font-extrabold tracking-[0.3em] text-white outline-none focus:border-sky-400"
                  />
                  <button
                    type="button"
                    disabled={joinCode.length !== 5}
                    onClick={() => void handleJoinRoom()}
                    className="rounded-xl bg-emerald-600 px-4 py-3 text-sm font-extrabold text-white hover:bg-emerald-500 disabled:opacity-40"
                  >
                    {lang === 'ar' ? 'انضمام' : 'Join'}
                  </button>
                </div>
              </>
            )}

            {onlineRole === 'host' && roomCode &&
              (onlineStatus === 'waiting' || onlineStatus === 'connected') && (
                <div className="mt-4 text-center">
                  <div className="text-[11px] font-bold text-slate-300">
                    {lang === 'ar' ? 'رمز الغرفة — شاركه مع صديقك' : 'Room code — share it with your friend'}
                  </div>
                  <div
                    dir="ltr"
                    className="mt-1 rounded-xl border border-sky-300/40 bg-black/40 py-3 text-3xl font-black tracking-[0.35em] text-sky-200"
                  >
                    {roomCode}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(roomCode).catch(() => {});
                      setCodeCopied(true);
                    }}
                    className="mt-2 rounded-lg bg-white/10 px-3 py-1.5 text-xs font-bold hover:bg-white/20"
                  >
                    {codeCopied
                      ? lang === 'ar' ? 'تم النسخ ✓' : 'Copied ✓'
                      : lang === 'ar' ? 'نسخ الرمز' : 'Copy code'}
                  </button>
                </div>
              )}

            {onlineStatus === 'connected' && onlineRole === 'host' && (
              <button
                type="button"
                onClick={handleStartOnlineMatch}
                className="mt-4 w-full rounded-xl bg-emerald-600 px-4 py-3 text-sm font-extrabold text-white hover:bg-emerald-500"
              >
                ▶ {getClubName(hud.homeClub, lang)} × {getClubName(hud.awayClub, lang)}
                {' — '}
                {lang === 'ar' ? 'ابدأ المباراة (٣ دقائق للشوط)' : 'Start match (3-min halves)'}
              </button>
            )}
            {onlineStatus === 'connected' && onlineRole === 'guest' && (
              <p className="mt-4 text-center text-xs font-bold text-slate-200">
                {lang === 'ar'
                  ? `متصل بغرفة ${roomCode} — بانتظار المضيف يبدأ المباراة، وستتحكم بـ${getClubName(hud.awayClub, lang)}`
                  : `Connected to room ${roomCode} — waiting for the host to start; you control the away team`}
              </p>
            )}

            {onlineRole && onlineStatus !== 'idle' && (
              <button
                type="button"
                onClick={handleLeaveOnline}
                className="mt-4 w-full rounded-xl bg-rose-600/85 px-4 py-2.5 text-sm font-extrabold text-white hover:bg-rose-500"
              >
                {lang === 'ar' ? 'مغادرة الغرفة' : 'Leave room'}
              </button>
            )}
          </div>
        </div>
      )}
    </main>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ChampionsPitchApp />
    </ErrorBoundary>
  );
}
