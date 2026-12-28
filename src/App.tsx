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
  DifficultyLevel,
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
        setHud(snapshot);
      },
      (homeClub, awayClub, homeStats, awayStats, difficulty, penHome, penAway, isKnockout) => {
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
      opts?: MatchStartOptions & { context?: MatchContext },
    ) => {
      setLastCoinsEarned(null);
      setLastRewards(null);
      matchContextRef.current =
        opts?.context ?? (opts?.isKnockout ? { kind: 'tournament' } : { kind: 'friendly' });
      const { context: _context, ...engineOpts } = opts ?? {};
      engineRef.current?.startNewMatch(home, away, difficulty, halfMinutes, engineOpts);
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

  const handleSubstitute = useCallback((outPlayerId: string, benchIndex: number) => {
    engineRef.current?.substitutePlayer(outPlayerId, benchIndex);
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
        className="h-full w-full bg-[#09101f]"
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
          onSubstitute={handleSubstitute}
          onSkipReplay={() => engineRef.current?.skipReplay()}
          onTogglePause={() => engineRef.current?.togglePause()}
          onReturnToMenu={() => engineRef.current?.returnToMenu()}
          onOpenRules={() => {
            if (!hud.isPaused && hud.phase === 'playing') {
              engineRef.current?.togglePause();
            }
            setShowRulesModal(true);
          }}
          onPassOrSwitch={() => engineRef.current?.triggerPassOrSwitch()}
          onLobOrTackle={() => engineRef.current?.triggerLobOrTackle()}
          onSkillMove={() => engineRef.current?.triggerSkillMove()}
          onShootStart={() => engineRef.current?.triggerShootStart()}
          onShootRelease={() => engineRef.current?.triggerShootRelease()}
          onSwitchPlayer={() => engineRef.current?.switchControlledPlayer()}
          onVirtualMove={(x, z) => engineRef.current?.setVirtualInput({ moveX: x, moveZ: z })}
          onVirtualSprint={(sprint) => engineRef.current?.setVirtualInput({ sprint })}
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
        onStartSecondHalf={() => engineRef.current?.startSecondHalf()}
        onResumePause={() => engineRef.current?.togglePause()}
        onReturnToMenu={() => {
          setShowRulesModal(false);
          engineRef.current?.returnToMenu();
        }}
      />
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
