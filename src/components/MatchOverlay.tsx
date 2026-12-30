import React, { useEffect, useRef, useState } from 'react';
import {
  Award,
  BookOpen,
  Clapperboard,
  Cloud,
  CloudFog,
  CloudRain,
  Snowflake,
  Coins,
  Download,
  Info,
  Globe,
  LogIn,
  LogOut,
  Mic,
  MicOff,
  Palette,
  Play,
  RefreshCw,
  Share2,
  RotateCcw,
  Shield,
  Target,
  Trophy,
  TrendingUp,
  User,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { User as FirebaseUser } from 'firebase/auth';
import {
  getClubCity,
  getClubName,
  getPlayerName,
  getRoleLabel,
  UI_TEXT,
} from '../game/i18n';
import { BrandWordmark } from './BrandLogo';
import { LandingPage } from './LandingPage';
import { LeaguePanel } from './LeaguePanel';
import { TeamDevelopment } from './TeamDevelopment';
import {
  ensureDailyChallenge,
  getLeagueClubKit,
  getLeagueOpponentId,
} from '../game/retention';
import { saveResultCardPng, shareResultCardPng } from '../game/resultCard';
import { gpGameStart, gpInit, gpLoaded, gpRewarded, isGamePix } from '../game/gamepix';
import {
  createTournamentBracket,
  getNextTournamentOpponentId,
} from '../game/storage';
import {
  buildEffectiveHomeClub,
  CareerProfile,
  ClubKit,
  CLUBS,
  CustomClubConfig,
  DEFAULT_FORMATION,
  DifficultyLevel,
  FORMATIONS,
  FormationId,
  GameHudSnapshot,
  Language,
  LeaderboardEntry,
  LeagueFixture,
  MatchContext,
  MatchRewardSummary,
  StadiumLighting,
  StadiumTheme,
  TournamentMatchSlot,
  UPGRADE_COSTS,
  WeatherType,
} from '../game/types';

interface MatchOverlayProps {
  hud: GameHudSnapshot;
  lang: Language;
  profile: CareerProfile;
  authUser: FirebaseUser | null;
  cloudSyncing: boolean;
  cloudSynced: boolean;
  leaderboard: LeaderboardEntry[];
  lastCoinsEarned: number | null;
  lastRewards: MatchRewardSummary | null;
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
    opts?: {
      isKnockout?: boolean;
      formation?: FormationId;
      weather?: WeatherType;
      stadiumTheme?: StadiumTheme;
      context?: MatchContext;
    },
  ) => void;
  onStartStandaloneShootout: (
    home: ClubKit,
    away: ClubKit,
    difficulty: DifficultyLevel,
    weather: WeatherType,
    stadiumTheme: StadiumTheme,
  ) => void;
  onStartKnockoutShootout: () => void;
  onUpdateProfile: (next: CareerProfile) => void;
  onLightingChange: (mode: StadiumLighting) => void;
  onWeatherChange: (weather: WeatherType) => void;
  onStadiumThemeChange: (theme: StadiumTheme) => void;
  onSignInGoogle: () => void;
  onSignOut: () => void;
  onRefreshLeaderboard: () => void;
  onStartSecondHalf: () => void;
  onResumePause: () => void;
  onReturnToMenu: () => void;
  onOpenOnline?: () => void;
  onlineConnected?: boolean;
}

const KIT_COLORS = [
  '#1d4ed8',
  '#dc2626',
  '#059669',
  '#d97706',
  '#7c3aed',
  '#0284c7',
  '#111827',
  '#f8fafc',
];

export const MatchOverlay: React.FC<MatchOverlayProps> = ({
  hud,
  lang,
  profile,
  authUser,
  cloudSyncing,
  cloudSynced,
  leaderboard,
  lastCoinsEarned,
  lastRewards,
  showRulesModal,
  muted,
  commentatorEnabled,
  onToggleLanguage,
  onToggleCommentator,
  onCloseRules,
  onToggleMute,
  onStartMatch,
  onStartStandaloneShootout,
  onStartKnockoutShootout,
  onUpdateProfile,
  onLightingChange,
  onWeatherChange,
  onStadiumThemeChange,
  onSignInGoogle,
  onSignOut,
  onRefreshLeaderboard,
  onStartSecondHalf,
  onResumePause,
  onReturnToMenu,
  onOpenOnline,
  onlineConnected,
}) => {
  const t = UI_TEXT[lang];
  const [activeTab, setActiveTab] = useState<
    'match' | 'tournament' | 'league' | 'upgrades' | 'leaderboard' | 'rules'
  >('match');
  // Landing page: first visit only (returning players have landingSeen),
  // reopenable any time from the About button in the header.
  const [showLanding, setShowLanding] = useState<boolean>(() => !profile.landingSeen);
  const [cardSaved, setCardSaved] = useState(false);
  const [homeClubId, setHomeClubId] = useState<string>(profile.selectedClubId || CLUBS[0].id);
  const [awayClubId, setAwayClubId] = useState<string>(
    CLUBS.find((c) => c.id !== (profile.selectedClubId || CLUBS[0].id))?.id || CLUBS[2].id,
  );
  const [difficulty, setDifficulty] = useState<DifficultyLevel>(profile.difficulty);
  const [formation, setFormation] = useState<FormationId>(hud.formation ?? DEFAULT_FORMATION);
  // Returning to the lobby after a match: start from the formation last
  // used in play (it may have been changed mid-match from the HUD panel),
  // without fighting the player's own lobby selection while in the menu.
  const prevPhaseRef = useRef(hud.phase);
  useEffect(() => {
    if (hud.phase === 'menu' && prevPhaseRef.current !== 'menu') {
      setFormation(hud.formation ?? DEFAULT_FORMATION);
    }
    prevPhaseRef.current = hud.phase;
  }, [hud.phase, hud.formation]);
  const [halfMinutes, setHalfMinutes] = useState<2 | 3 | 5>(profile.preferredHalfMinutes);
  const [managerInput, setManagerInput] = useState<string>(profile.managerName);
  const [customDraft, setCustomDraft] = useState<CustomClubConfig>(profile.customClub);
  // GamePix rewarded ad (button carries video icon + "Ad" label; only
  // rendered inside GamePix where the SDK exists, never on Vercel).
  const [adBusy, setAdBusy] = useState(false);
  const [adMsg, setAdMsg] = useState<string | null>(null);
  useEffect(() => {
    gpInit();
    gpLoaded();
  }, []);
  const handleRewardedAd = async () => {
    if (adBusy) return;
    setAdBusy(true);
    setAdMsg(null);
    const ok = await gpRewarded();
    setAdBusy(false);
    if (ok) {
      onUpdateProfile({ ...profile, coins: profile.coins + 100 });
      setAdMsg(lang === 'ar' ? '+100 عملة!' : '+100 coins!');
    } else {
      setAdMsg(lang === 'ar' ? 'الإعلان غير متاح الآن' : 'Ad unavailable now');
    }
  };

  const baseHome = CLUBS.find((c) => c.id === homeClubId) || CLUBS[0];
  const selectedHome = buildEffectiveHomeClub(baseHome, profile.customClub, profile.upgrades, profile.playerStars);
  const selectedAway = CLUBS.find((c) => c.id === awayClubId) || CLUBS[2];

  const handleLaunchMatch = () => {
    gpGameStart();
    const updated: CareerProfile = {
      ...profile,
      managerName: managerInput.trim() || profile.managerName,
      selectedClubId: baseHome.id,
      difficulty,
      preferredHalfMinutes: halfMinutes,
      preferredWeather: hud.weather,
      preferredStadium: hud.stadiumTheme,
    };
    onUpdateProfile(updated);
    onStartMatch(selectedHome, selectedAway, difficulty, halfMinutes, {
      formation,
      isKnockout: false,
      weather: hud.weather,
      stadiumTheme: hud.stadiumTheme,
    });
  };

  const handleLaunchQuickShootout = () => {
    onStartStandaloneShootout(
      selectedHome,
      selectedAway,
      difficulty,
      hud.weather,
      hud.stadiumTheme,
    );
  };

  const handleStartNewTournament = () => {
    const bracket = createTournamentBracket(baseHome.id);
    onUpdateProfile({
      ...profile,
      selectedClubId: baseHome.id,
      tournament: bracket,
    });
  };

  const handlePlayTournamentRound = () => {
    const oppId = getNextTournamentOpponentId(profile.tournament);
    if (!oppId) return;
    const opp = getLeagueClubKit(oppId); // main or second-tier cup opponent
    const homeBase = CLUBS.find((c) => c.id === profile.tournament?.playerClubId) || baseHome;
    const effectiveHome = buildEffectiveHomeClub(homeBase, profile.customClub, profile.upgrades, profile.playerStars);
    onStartMatch(effectiveHome, opp, difficulty, halfMinutes, {
      formation,
      isKnockout: true,
      weather: hud.weather,
      stadiumTheme: hud.stadiumTheme,
    });
  };

  const handlePlayLeagueMatch = (fixture: LeagueFixture) => {
    const league = profile.league;
    const homeBase = CLUBS.find((c) => c.id === league.playerClubId);
    const effectiveHome = homeBase
      ? buildEffectiveHomeClub(homeBase, profile.customClub, profile.upgrades, profile.playerStars)
      : getLeagueClubKit(league.playerClubId);
    const opponent = getLeagueClubKit(getLeagueOpponentId(league, fixture));
    onStartMatch(effectiveHome, opponent, difficulty, halfMinutes, {
      formation,
      isKnockout: false,
      weather: hud.weather,
      stadiumTheme: hud.stadiumTheme,
      context: { kind: 'league', fixtureId: fixture.id },
    });
  };

  const handlePlayDailyChallenge = () => {
    const daily = ensureDailyChallenge(profile.dailyChallenge, profile.selectedClubId);
    if (daily.completed) return;
    // Persist today's challenge first so the result is checked against it.
    if (daily.dateKey !== profile.dailyChallenge.dateKey) {
      onUpdateProfile({ ...profile, dailyChallenge: daily });
    }
    const opponent = CLUBS.find((c) => c.id === daily.opponentId) || selectedAway;
    onStartMatch(selectedHome, opponent, daily.difficulty, halfMinutes, {
      formation,
      isKnockout: false,
      weather: hud.weather,
      stadiumTheme: hud.stadiumTheme,
      context: { kind: 'daily', dateKey: daily.dateKey },
    });
  };

  const handleBuyUpgrade = (stat: 'speedLevel' | 'shootingLevel' | 'passingLevel') => {
    const curLvl = profile.upgrades[stat];
    if (curLvl >= 5) return;
    const cost = UPGRADE_COSTS[curLvl];
    if (profile.coins < cost) return;
    onUpdateProfile({
      ...profile,
      coins: profile.coins - cost,
      upgrades: {
        ...profile.upgrades,
        [stat]: curLvl + 1,
      },
    });
  };

  const handleSaveCustomClub = () => {
    onUpdateProfile({
      ...profile,
      customClub: customDraft,
    });
  };

  const handleSaveProfile = () => {
    onUpdateProfile({
      ...profile,
      managerName: managerInput.trim() || (lang === 'ar' ? 'المدرب البطل' : 'Champion Manager'),
      selectedClubId: baseHome.id,
      difficulty,
      preferredHalfMinutes: halfMinutes,
    });
  };

  const getClubLabelById = (id: string) => {
    if (profile.tournament && id === profile.tournament.playerClubId && profile.customClub.enabled) {
      return lang === 'ar' ? profile.customClub.name : profile.customClub.nameEn;
    }
    return getClubName(getLeagueClubKit(id), lang);
  };

  const renderBracketSlot = (slot: TournamentMatchSlot) => (
    <div
      key={slot.id}
      className={`rounded-lg border px-3 py-2 text-xs ${
        slot.isPlayerMatch
          ? 'border-emerald-400/50 bg-emerald-950/35'
          : 'border-white/10 bg-black/30'
      }`}
    >
      <div className="flex items-center justify-between">
        <span
          className={`font-bold ${
            slot.winnerId === slot.homeId ? 'text-emerald-400' : 'text-white'
          }`}
        >
          {getClubLabelById(slot.homeId)}
        </span>
        <span className="font-scoreboard font-bold text-slate-300">
          {slot.homeGoals !== undefined ? slot.homeGoals : '-'}
          {slot.penHome !== undefined ? ` (${slot.penHome})` : ''}
        </span>
      </div>
      <div className="mt-1 flex items-center justify-between border-t border-white/10 pt-1">
        <span
          className={`font-bold ${
            slot.winnerId === slot.awayId ? 'text-emerald-400' : 'text-slate-300'
          }`}
        >
          {getClubLabelById(slot.awayId)}
        </span>
        <span className="font-scoreboard font-bold text-slate-300">
          {slot.awayGoals !== undefined ? slot.awayGoals : '-'}
          {slot.penAway !== undefined ? ` (${slot.penAway})` : ''}
        </span>
      </div>
    </div>
  );

  // 0. Landing page (first visit / About button); never blocks returners
  if (showLanding && hud.phase === 'menu') {
    return (
      <LandingPage
        lang={lang}
        onToggleLanguage={onToggleLanguage}
        onOpenOnline={onOpenOnline}
        onlineConnected={onlineConnected}
        onPlayNow={() => {
          setShowLanding(false);
          if (!profile.landingSeen) {
            onUpdateProfile({ ...profile, landingSeen: true });
          }
        }}
      />
    );
  }

  // 1. Rules Reference Modal
  if (showRulesModal) {
    return (
      <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/75 p-4">
        <div className="max-h-[88vh] w-full max-w-2xl overflow-y-auto menu-scroll rounded-xl border border-white/15 bg-[#0c1424] p-6 text-slate-100 shadow-2xl">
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

    const needsKnockoutShootout =
      hud.phase === 'fulltime' &&
      hud.isKnockout &&
      hud.homeStats.goals === hud.awayStats.goals &&
      !hud.shootout?.finished;

    const penWinner = hud.shootout?.finished ? hud.shootout.winner : null;
    const verdict = needsKnockoutShootout
      ? t.knockoutDrawNotice
      : penWinner === 'home'
        ? t.shootoutWon
        : penWinner === 'away'
          ? t.shootoutLost
          : hud.homeStats.goals > hud.awayStats.goals
            ? t.verdictWin
            : hud.homeStats.goals < hud.awayStats.goals
              ? t.verdictLoss
              : t.verdictDraw;

    return (
      <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/78 p-4">
        <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto menu-scroll rounded-xl border border-white/15 bg-[#0c1424] p-6 shadow-2xl">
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
              <div>
                <div className="font-scoreboard text-4xl font-extrabold text-white">
                  {hud.homeStats.goals} - {hud.awayStats.goals}
                </div>
                {hud.shootout?.finished && (
                  <div className="font-scoreboard mt-1 text-xs font-bold text-amber-400">
                    PEN: {hud.shootout.homeScore} - {hud.shootout.awayScore}
                  </div>
                )}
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

            {hud.phase === 'fulltime' && !needsKnockoutShootout && lastCoinsEarned !== null && (
              <div className="mt-3 inline-flex items-center gap-2 rounded-md border border-amber-400/35 bg-amber-950/40 px-3.5 py-1.5 text-xs font-bold text-amber-300">
                <Coins className="h-4 w-4" />
                <span>
                  {t.coinsEarnedLabel}: +{lastCoinsEarned}
                </span>
              </div>
            )}
            {hud.phase === 'fulltime' && lastRewards?.dailyCompleted && (
              <div className="mx-auto mt-2 w-fit rounded-md border border-sky-400/40 bg-sky-950/50 px-3.5 py-1.5 text-xs font-bold text-sky-200">
                {t.dailyCompletedBanner} +{lastRewards.dailyRewardCoins}
              </div>
            )}
            {hud.phase === 'fulltime' && lastRewards?.leagueRound !== null && lastRewards && (
              <div className="mx-auto mt-2 w-fit rounded-md border border-emerald-400/40 bg-emerald-950/50 px-3.5 py-1.5 text-xs font-bold text-emerald-200">
                {lastRewards.leagueSeasonFinished
                  ? lastRewards.leagueOutcome === 'champion'
                    ? t.outcomeChampion
                    : lastRewards.leagueOutcome === 'promoted'
                      ? t.outcomePromoted
                      : lastRewards.leagueOutcome === 'relegated'
                        ? t.outcomeRelegated
                        : t.outcomeStayed
                  : `${t.leagueRoundDone} · ${t.roundWord} ${lastRewards.leagueRound}/7 · ${t.yourPosition}: ${lastRewards.leaguePosition}/8`}
              </div>
            )}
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
              <div className="max-h-28 space-y-1.5 overflow-y-auto menu-scroll text-xs text-slate-300">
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
            ) : needsKnockoutShootout ? (
              <button
                type="button"
                onClick={onStartKnockoutShootout}
                className="flex items-center gap-2 rounded-lg bg-amber-600 px-7 py-3 text-sm font-extrabold text-white hover:bg-amber-500"
              >
                <Target className="h-4 w-4" />
                <span>{t.startShootoutBtn}</span>
              </button>
            ) : (
              <>
                {(() => {
                  const cardData = {
                    lang,
                    homeName: getClubName(hud.homeClub, lang),
                    awayName: getClubName(hud.awayClub, lang),
                    homeColor: hud.homeClub.primaryColor,
                    awayColor: hud.awayClub.primaryColor,
                    homeGoals: hud.homeStats.goals,
                    awayGoals: hud.awayStats.goals,
                    penHome: hud.shootout?.finished ? hud.shootout.homeScore : undefined,
                    penAway: hud.shootout?.finished ? hud.shootout.awayScore : undefined,
                    verdict,
                    managerName: profile.managerName,
                    coinsEarned: lastCoinsEarned,
                    possessionHome: homePoss,
                    shotsHome: hud.homeStats.shots,
                    shotsAway: hud.awayStats.shots,
                    dateLabel: new Date().toLocaleDateString(
                      lang === 'ar' ? 'ar-SA' : 'en-US',
                      { day: 'numeric', month: 'long', year: 'numeric' },
                    ),
                  };
                  return (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          void shareResultCardPng(cardData)
                            .then((r) => setCardSaved(r === 'saved'))
                            .catch(() => {});
                        }}
                        className="flex items-center gap-2 rounded-lg border border-fuchsia-400/45 bg-fuchsia-950/50 px-5 py-3 text-sm font-bold text-fuchsia-100 hover:bg-fuchsia-900/60"
                      >
                        <Share2 className="h-4 w-4" />
                        <span>{t.resultCardShare}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          void saveResultCardPng(cardData)
                            .then(() => setCardSaved(true))
                            .catch(() => {});
                        }}
                        className="flex items-center gap-2 rounded-lg border border-white/15 bg-white/5 px-5 py-3 text-sm font-bold text-slate-100 hover:bg-white/10"
                      >
                        <Download className="h-4 w-4" />
                        <span>{cardSaved ? t.resultCardSaved : t.resultCardSave}</span>
                      </button>
                    </>
                  );
                })()}
                {!hud.isKnockout && (
                  <button
                    type="button"
                    onClick={() =>
                      onStartMatch(hud.homeClub, hud.awayClub, difficulty, halfMinutes, {
                        formation,
                        isKnockout: false,
                        weather: hud.weather,
                        stadiumTheme: hud.stadiumTheme,
                      })
                    }
                    className="flex items-center gap-2 rounded-lg bg-emerald-600 px-6 py-3 text-sm font-bold text-white hover:bg-emerald-500"
                  >
                    <RotateCcw className="h-4 w-4" />
                    <span>{t.rematch}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (hud.isKnockout) setActiveTab('tournament');
                    else if (lastRewards?.leagueRound) setActiveTab('league');
                    onReturnToMenu();
                  }}
                  className="rounded-lg border border-white/15 bg-white/10 px-6 py-3 text-sm font-bold text-white hover:bg-white/20"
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

  // 4. Main Pre-Match Lobby over live orbiting 3D stadium
  if (hud.phase !== 'menu') return null;

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#060b14]/62 p-3 sm:p-4">
      <div className="flex max-h-[94vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#0b1322]/96 shadow-2xl">
        {/* Top Header Bar */}
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-4 py-3.5 sm:px-6">
          <div className="flex min-w-0 flex-wrap items-center gap-2 sm:gap-3">
            <div className="shrink-0">
              <BrandWordmark lang={lang} compact />
            </div>
            <button
              type="button"
              onClick={() => setShowLanding(true)}
              className="flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs font-bold text-slate-200 hover:bg-white/10 whitespace-nowrap"
            >
              <Info className="h-3.5 w-3.5 text-emerald-400" />
              <span className="hidden sm:inline">{t.aboutGame}</span>
            </button>
            <div className="flex shrink-0 items-center gap-1.5 rounded-md bg-amber-950/50 px-2.5 py-1 text-xs font-bold text-amber-300">
              <Coins className="h-3.5 w-3.5" />
              <span className="font-scoreboard">{profile.coins}</span>
            </div>
            {onOpenOnline && (
              <button
                type="button"
                onClick={onOpenOnline}
                className="flex shrink-0 items-center gap-1.5 rounded-md border border-sky-300/50 bg-sky-600/95 px-2.5 py-1 text-xs font-extrabold text-white hover:bg-sky-500 whitespace-nowrap"
              >
                🌐 {lang === 'ar' ? 'أونلاين ضد صديق' : 'Online vs Friend'}
                {onlineConnected ? ' • ✓' : ''}
              </button>
            )}
            {isGamePix() && (
              <button
                type="button"
                onClick={handleRewardedAd}
                disabled={adBusy}
                className="flex shrink-0 items-center gap-1.5 rounded-md border border-amber-400/50 bg-amber-500/20 px-2.5 py-1 text-xs font-extrabold text-amber-200 hover:bg-amber-500/35 disabled:opacity-50 whitespace-nowrap"
              >
                <Clapperboard className="h-3.5 w-3.5" />
                <span>Ad</span>
                <span>{lang === 'ar' ? '+100 عملة' : '+100 coins'}</span>
              </button>
            )}
            {adMsg && (
              <span className="shrink-0 text-xs font-bold text-amber-200">{adMsg}</span>
            )}
          </div>

          <nav className="order-last flex w-full min-w-0 max-w-full basis-full items-center gap-1 overflow-x-auto menu-scroll-x rounded-lg bg-black/35 p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {(
              [
                { id: 'match', label: t.tabMatch },
                { id: 'tournament', label: t.tabTournament },
                { id: 'league', label: t.tabLeague },
                { id: 'upgrades', label: t.tabUpgrades },
                { id: 'leaderboard', label: t.tabLeaderboard },
                { id: 'rules', label: t.tabRules },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setActiveTab(tab.id);
                  if (tab.id === 'leaderboard') onRefreshLeaderboard();
                }}
                className={`min-w-0 flex-1 rounded-md px-1 py-1.5 text-[10px] font-bold sm:px-2.5 sm:text-xs transition-colors whitespace-nowrap ${
                  activeTab === tab.id
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </nav>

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
        <div className="flex-1 overflow-y-auto menu-scroll p-4 pb-6 sm:p-6">
          {/* TAB 1: QUICK MATCH */}
          {activeTab === 'match' && (
            <div className="space-y-5">
              {/* Sticky kickoff: start in one tap, no scrolling to the bottom */}
              <div className="sticky top-0 z-20 -mx-1 flex items-center justify-between gap-3 rounded-xl border border-emerald-400/35 bg-[#071a12]/97 px-3 py-2.5 shadow-xl">
                <div className="min-w-0 text-xs font-bold text-emerald-100">
                  <span className="block leading-snug">
                    {getClubName(selectedHome, lang)} × {getClubName(selectedAway, lang)}
                  </span>
                  <span className="text-[11px] font-semibold text-emerald-300/80">
                    {lang === 'ar' ? 'جاهز؟ ابدأ فوراً أو عدّل تحت' : 'Ready? Kick off now or tweak below'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleLaunchMatch}
                  className="flex shrink-0 items-center gap-2 rounded-lg bg-emerald-500 px-4 py-3 text-sm sm:px-6 sm:text-base font-extrabold text-white shadow-lg transition-colors hover:bg-emerald-400 whitespace-nowrap"
                >
                  <Play className="h-5 w-5" />
                  <span>{t.kickoffCta}</span>
                </button>
              </div>
              {/* Top-3 leaders, visible right in the main menu */}
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-xl border border-fuchsia-400/30 bg-fuchsia-950/25 px-3 py-2 text-xs">
                <span className="font-extrabold text-fuchsia-200">🏆 {t.leadersStripTitle}:</span>
                {leaderboard.length === 0 ? (
                  <span className="font-semibold text-slate-300">{t.leadersStripEmpty}</span>
                ) : (
                  leaderboard.slice(0, 3).map((row, idx) => (
                    <span key={row.uid} className="flex items-center gap-1.5 font-semibold text-slate-100">
                      <span className="font-scoreboard font-extrabold text-amber-300">{idx + 1}.</span>
                      <span
                        className="h-2.5 w-4 rounded-sm border border-white/20"
                        style={{ backgroundColor: row.clubColor }}
                      />
                      <span className="max-w-32 truncate">{row.managerName}</span>
                      <span className="font-scoreboard text-slate-400">
                        {row.points} {t.pointsShort}
                      </span>
                    </span>
                  ))
                )}
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('leaderboard');
                    onRefreshLeaderboard();
                  }}
                  className="ms-auto rounded-md bg-fuchsia-600 px-3 py-1.5 font-extrabold text-white hover:bg-fuchsia-500"
                >
                  {t.leadersStripBtn}
                </button>
              </div>
              {/* Cup stage ladder: where you are, what is next */}
              <button
                type="button"
                onClick={() => setActiveTab('tournament')}
                className="flex w-full flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/30 bg-amber-950/30 px-3 py-2 text-xs font-extrabold text-amber-100"
              >
                <span>{lang === 'ar' ? '🏆 مراحل الكأس:' : '🏆 Cup stages:'}</span>
                {(['round16', 'quarter', 'semi', 'final', 'champion'] as const).map((r) => {
                  const order = ['round16', 'quarter', 'semi', 'final', 'champion'];
                  const cur = profile.tournament ? order.indexOf(profile.tournament.round) : -1;
                  const idx = order.indexOf(r);
                  const label =
                    r === 'round16' ? t.round16 : r === 'quarter' ? t.roundQuarter : r === 'semi' ? t.roundSemi : r === 'final' ? t.roundFinal : '🏆';
                  return (
                    <span
                      key={r}
                      className={`rounded-md px-2 py-1 ${idx === cur ? 'bg-amber-400 text-black' : idx < cur ? 'bg-emerald-600/70 text-white' : 'bg-white/5 text-slate-400'}`}
                    >
                      {label}
                    </span>
                  );
                })}
              </button>

              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h1 className="text-xl font-extrabold text-white sm:text-2xl">{t.heroTitle}</h1>
                  <p className="mt-1 text-xs text-slate-400 sm:text-sm">{t.heroSubtitle}</p>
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

              {/* Team Selection 2-Column Grid (8 Clubs) */}
              <div className="grid gap-5 md:grid-cols-2">
                <div>
                  <div className="mb-2 flex items-center justify-between text-xs font-bold text-slate-300">
                    <span>{t.yourTeam}</span>
                    <span className="text-emerald-400">
                      {getClubName(selectedHome, lang)} ({selectedHome.rating})
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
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
                          className={`flex flex-col items-start rounded-lg border p-2.5 text-start transition-colors ${
                            active
                              ? 'border-emerald-400 bg-emerald-950/50'
                              : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.07]'
                          }`}
                        >
                          <div className="flex w-full items-center justify-between">
                            <span
                              className="h-3 w-6 rounded-sm border border-white/15"
                              style={{ backgroundColor: club.primaryColor }}
                            />
                            <span className="font-scoreboard text-xs font-bold text-amber-400">
                              {club.rating}
                            </span>
                          </div>
                          <div className="mt-1.5 text-xs font-bold text-white sm:text-sm">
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

                <div>
                  <div className="mb-2 flex items-center justify-between text-xs font-bold text-slate-300">
                    <span>{t.opponentTeam}</span>
                    <span className="text-amber-400">
                      {getClubName(selectedAway, lang)} ({selectedAway.rating})
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {CLUBS.map((club) => {
                      const active = club.id === awayClubId;
                      const sameAsHome = club.id === homeClubId;
                      return (
                        <button
                          key={club.id}
                          type="button"
                          disabled={sameAsHome}
                          onClick={() => setAwayClubId(club.id)}
                          className={`flex flex-col items-start rounded-lg border p-2.5 text-start transition-colors ${
                            active
                              ? 'border-amber-400 bg-amber-950/40'
                              : sameAsHome
                                ? 'cursor-not-allowed border-white/5 bg-black/20 opacity-40'
                                : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.07]'
                          }`}
                        >
                          <div className="flex w-full items-center justify-between">
                            <span
                              className="h-3 w-6 rounded-sm border border-white/15"
                              style={{ backgroundColor: club.primaryColor }}
                            />
                            <span className="font-scoreboard text-xs font-bold text-slate-300">
                              {club.rating}
                            </span>
                          </div>
                          <div className="mt-1.5 text-xs font-bold text-white sm:text-sm">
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

              {/* Match Options Row: Difficulty, Half Length, Lighting, Weather, Stadium Theme */}
              <div className="grid gap-3 border-t border-white/10 pt-4 sm:grid-cols-2 lg:grid-cols-5">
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
                        className={`rounded-md py-1.5 text-[11px] font-bold transition-colors ${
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
                  <div className="mb-1.5 text-xs font-semibold text-slate-400">{t.halfLength}</div>
                  <div className="grid grid-cols-3 gap-1 rounded-lg bg-black/40 p-1">
                    {([2, 3, 5] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setHalfMinutes(m)}
                        className={`rounded-md py-1.5 text-[11px] font-bold transition-colors ${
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
                        className={`rounded-md py-1.5 text-[11px] font-bold transition-colors ${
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

                <div>
                  <div className="mb-1.5 text-xs font-semibold text-slate-400">
                    {t.weatherLabel}
                  </div>
                  <div className="grid grid-cols-4 gap-1 rounded-lg bg-black/40 p-1">
                    {(
                      [
                        { id: 'clear', label: t.weatherClear, Icon: Cloud },
                        { id: 'rain', label: t.weatherRain, Icon: CloudRain },
                        { id: 'fog', label: t.weatherFog, Icon: CloudFog },
                        { id: 'snow', label: t.weatherSnow, Icon: Snowflake },
                      ] as const
                    ).map((w) => (
                      <button
                        key={w.id}
                        type="button"
                        onClick={() => onWeatherChange(w.id)}
                        className={`flex items-center justify-center gap-1 rounded-md py-1.5 text-[11px] font-bold transition-colors ${
                          hud.weather === w.id
                            ? 'bg-sky-600 text-white'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        <w.Icon className="h-3.5 w-3.5" />
                        <span>{w.label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="mb-1.5 text-xs font-semibold text-slate-400">
                    {t.stadiumLabel}
                  </div>
                  <div className="grid grid-cols-3 gap-1 rounded-lg bg-black/40 p-1">
                    {(
                      [
                        { id: 'european', label: t.stadiumEuropean },
                        { id: 'desert', label: t.stadiumDesert },
                        { id: 'classic', label: t.stadiumClassic },
                        { id: 'coastal', label: t.stadiumCoastal },
                        { id: 'alpine', label: t.stadiumAlpine },
                      ] as const
                    ).map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => onStadiumThemeChange(s.id)}
                        className={`rounded-md py-1.5 text-[11px] font-bold transition-colors ${
                          hud.stadiumTheme === s.id
                            ? 'bg-amber-600 text-white'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Formation picker (7v7: GK + 6, digits sum to 6) */}
              <div className="border-t border-white/10 pt-4">
                <div className="mb-1.5 text-xs font-semibold text-slate-400">
                  {t.formationLabel}
                </div>
                <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
                  {FORMATIONS.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setFormation(f.id)}
                      aria-pressed={formation === f.id}
                      className={`rounded-lg border p-2.5 text-start transition-colors ${
                        formation === f.id
                          ? 'border-emerald-400 bg-emerald-950/40'
                          : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.07]'
                      }`}
                    >
                      <span
                        dir="ltr"
                        className="font-scoreboard block text-base font-extrabold leading-tight text-white"
                      >
                        {f.id}
                      </span>
                      <span className="mt-0.5 block text-xs font-bold text-emerald-300">
                        {lang === 'ar' ? f.name : f.nameEn}
                      </span>
                      <span className="mt-0.5 block text-[11px] leading-snug text-slate-400">
                        {lang === 'ar' ? f.desc : f.descEn}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Primary CTAs */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-4">
                <div className="text-xs text-slate-400">{t.controlsTagline}</div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={handleLaunchQuickShootout}
                    className="flex items-center gap-2 rounded-lg border border-amber-400/45 bg-amber-950/50 px-5 py-3 text-sm font-bold text-amber-200 transition-colors hover:bg-amber-900/60 whitespace-nowrap"
                  >
                    <Target className="h-4 w-4" />
                    <span>{t.shootoutQuickCta}</span>
                  </button>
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
            </div>
          )}

          {/* TAB 2: KNOCKOUT CUP TOURNAMENT */}
          {activeTab === 'tournament' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-4">
                <div>
                  <h2 className="flex items-center gap-2 text-xl font-extrabold text-white">
                    <Trophy className="h-5 w-5 text-amber-400" />
                    <span>{t.tournamentTitle}</span>
                  </h2>
                  <p className="mt-1 text-xs text-slate-400">{t.tournamentSub}</p>
                </div>

                <div className="flex items-center gap-2">
                  {profile.tournament?.active && (
                    <button
                      type="button"
                      onClick={handlePlayTournamentRound}
                      className="flex items-center gap-2 rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-extrabold text-white hover:bg-emerald-500"
                    >
                      <Play className="h-4 w-4" />
                      <span>{t.playNextRoundCta}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleStartNewTournament}
                    className="flex items-center gap-1.5 rounded-lg border border-amber-400/40 bg-amber-950/40 px-4 py-2.5 text-xs font-bold text-amber-200 hover:bg-amber-900/50"
                  >
                    <RotateCcw className="h-4 w-4" />
                    <span>
                      {profile.tournament ? t.resetTournamentCta : t.startTournamentCta}
                    </span>
                  </button>
                </div>
              </div>

              {!profile.tournament ? (
                <div className="flex flex-col items-center justify-center rounded-xl border border-white/10 bg-black/25 py-14 text-center">
                  <Trophy className="h-12 w-12 text-amber-400" />
                  <p className="mt-3 max-w-md text-sm text-slate-300">{t.tournamentSub}</p>
                  <button
                    type="button"
                    onClick={handleStartNewTournament}
                    className="mt-5 flex items-center gap-2 rounded-lg bg-emerald-600 px-7 py-3 text-sm font-extrabold text-white hover:bg-emerald-500"
                  >
                    <Trophy className="h-4 w-4" />
                    <span>{t.startTournamentCta}</span>
                  </button>
                </div>
              ) : (
                <div className="space-y-4">
                  {profile.tournament.round === 'champion' && (
                    <div className="rounded-xl border border-amber-400/50 bg-amber-950/45 p-4 text-center">
                      <Trophy className="mx-auto h-9 w-9 text-amber-400" />
                      <div className="mt-1 text-lg font-extrabold text-amber-200">
                        {t.roundChampion}
                      </div>
                    </div>
                  )}
                  {profile.tournament.round === 'eliminated' && (
                    <div className="rounded-xl border border-rose-400/40 bg-rose-950/40 p-4 text-center text-sm font-bold text-rose-200">
                      {t.roundEliminated}
                    </div>
                  )}

                  {/* Visual Knockout Bracket (Round of 16 → Final) */}
                  <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
                    {(profile.tournament.roundOf16?.length ?? 0) > 0 && (
                      <div className="space-y-2.5">
                        <div className="text-xs font-extrabold text-cyan-300">{t.round16}</div>
                        {profile.tournament.roundOf16!.map(renderBracketSlot)}
                      </div>
                    )}
                    <div className="space-y-2.5">
                      <div className="text-xs font-extrabold text-amber-400">{t.roundQuarter}</div>
                      {profile.tournament.quarterFinals.length > 0 ? (
                        profile.tournament.quarterFinals.map(renderBracketSlot)
                      ) : (
                        <div className="rounded-lg border border-dashed border-white/15 p-6 text-center text-xs text-slate-500">
                          —
                        </div>
                      )}
                    </div>

                    <div className="space-y-2.5">
                      <div className="text-xs font-extrabold text-sky-400">{t.roundSemi}</div>
                      {profile.tournament.semiFinals.length > 0 ? (
                        profile.tournament.semiFinals.map(renderBracketSlot)
                      ) : (
                        <div className="rounded-lg border border-dashed border-white/15 p-6 text-center text-xs text-slate-500">
                          —
                        </div>
                      )}
                    </div>

                    <div className="space-y-2.5">
                      <div className="text-xs font-extrabold text-emerald-400">{t.roundFinal}</div>
                      {profile.tournament.finalMatch ? (
                        renderBracketSlot(profile.tournament.finalMatch)
                      ) : (
                        <div className="rounded-lg border border-dashed border-white/15 p-6 text-center text-xs text-slate-500">
                          —
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB: SEASON LEAGUE + DAILY + WEEKLY */}
          {activeTab === 'league' && (
            <LeaguePanel
              profile={profile}
              lang={lang}
              onUpdateProfile={onUpdateProfile}
              onPlayLeagueMatch={handlePlayLeagueMatch}
              onPlayDailyChallenge={handlePlayDailyChallenge}
            />
          )}

          {/* TAB 3: PLAYER UPGRADES & CUSTOM CLUB DESIGNER */}
          {activeTab === 'upgrades' && (
            <div className="space-y-8">
            <div className="grid gap-6 md:grid-cols-2">
              {/* Squad Upgrades */}
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="flex items-center gap-2 text-base font-extrabold text-white">
                      <TrendingUp className="h-4 w-4 text-emerald-400" />
                      <span>{t.upgradesTitle}</span>
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-400">{t.upgradesSub}</p>
                  </div>
                  <div className="flex items-center gap-1.5 rounded-lg border border-amber-400/35 bg-amber-950/50 px-3 py-1.5 text-sm font-extrabold text-amber-300">
                    <Coins className="h-4 w-4" />
                    <span className="font-scoreboard">{profile.coins}</span>
                  </div>
                </div>

                {(
                  [
                    { key: 'speedLevel', label: t.statSpeed, color: 'bg-emerald-500' },
                    { key: 'shootingLevel', label: t.statShooting, color: 'bg-amber-500' },
                    { key: 'passingLevel', label: t.statPassing, color: 'bg-sky-500' },
                  ] as const
                ).map((item) => {
                  const lvl = profile.upgrades[item.key];
                  const isMax = lvl >= 5;
                  const cost = isMax ? 0 : UPGRADE_COSTS[lvl];
                  const canAfford = !isMax && profile.coins >= cost;
                  return (
                    <div
                      key={item.key}
                      className="rounded-xl border border-white/10 bg-black/30 p-4"
                    >
                      <div className="flex items-center justify-between">
                        <div>
                          <div className="text-sm font-bold text-white">{item.label}</div>
                          <div className="text-xs text-slate-400">
                            {t.levelWord} {lvl} / 5 (+{lvl * 3})
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={!canAfford}
                          onClick={() => handleBuyUpgrade(item.key)}
                          className={`flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-extrabold transition-colors ${
                            isMax
                              ? 'bg-white/10 text-emerald-300'
                              : canAfford
                                ? 'bg-emerald-600 text-white hover:bg-emerald-500'
                                : 'cursor-not-allowed bg-white/5 text-slate-500'
                          }`}
                        >
                          {isMax ? (
                            <span>{t.maxLevel}</span>
                          ) : (
                            <>
                              <span>{t.upgradeBtn}</span>
                              <span className="font-scoreboard text-amber-200">({cost})</span>
                            </>
                          )}
                        </button>
                      </div>
                      <div className="mt-3 grid grid-cols-5 gap-1.5">
                        {[0, 1, 2, 3, 4].map((seg) => (
                          <div
                            key={seg}
                            className={`h-2 rounded-sm ${
                              seg < lvl ? item.color : 'bg-slate-800'
                            }`}
                          />
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Custom Club Designer */}
              <div className="space-y-4 rounded-xl border border-white/10 bg-black/30 p-4">
                <div className="flex items-center justify-between">
                  <h2 className="flex items-center gap-2 text-base font-extrabold text-white">
                    <Palette className="h-4 w-4 text-sky-400" />
                    <span>{t.customClubTitle}</span>
                  </h2>
                  <label className="flex cursor-pointer items-center gap-2 text-xs font-bold text-emerald-300">
                    <input
                      type="checkbox"
                      checked={customDraft.enabled}
                      onChange={(e) =>
                        setCustomDraft((d) => ({ ...d, enabled: e.target.checked }))
                      }
                      className="h-4 w-4 accent-emerald-500"
                    />
                    <span>{t.customClubToggle}</span>
                  </label>
                </div>

                {/* Live Mini Kit Preview */}
                <div className="flex items-center justify-center gap-5 rounded-lg bg-[#08111f] py-4">
                  <div className="flex flex-col items-center">
                    <div
                      className="flex h-16 w-16 items-center justify-center rounded-lg border-2 font-scoreboard text-xl font-extrabold shadow-lg"
                      style={{
                        backgroundColor: customDraft.primaryColor,
                        borderColor: customDraft.secondaryColor,
                        color: customDraft.secondaryColor,
                      }}
                    >
                      10
                    </div>
                    <div
                      className="mt-1 h-5 w-12 rounded-sm border border-white/15"
                      style={{ backgroundColor: customDraft.shortsColor }}
                    />
                  </div>
                  <div className="text-start">
                    <div className="text-base font-extrabold text-white">
                      {lang === 'ar' ? customDraft.name : customDraft.nameEn}
                    </div>
                    <div className="font-scoreboard text-xs text-amber-400">
                      {lang === 'ar' ? customDraft.shortName : customDraft.shortNameEn}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5 text-xs">
                  <div>
                    <label className="mb-1 block text-slate-400">{t.clubNameAr}</label>
                    <input
                      type="text"
                      maxLength={24}
                      value={customDraft.name}
                      onChange={(e) => setCustomDraft((d) => ({ ...d, name: e.target.value }))}
                      className="w-full rounded-md border border-white/15 bg-black/50 px-2.5 py-1.5 font-bold text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-slate-400">{t.clubNameEn}</label>
                    <input
                      type="text"
                      maxLength={24}
                      value={customDraft.nameEn}
                      onChange={(e) => setCustomDraft((d) => ({ ...d, nameEn: e.target.value }))}
                      className="w-full rounded-md border border-white/15 bg-black/50 px-2.5 py-1.5 font-bold text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-slate-400">{t.clubShortAr}</label>
                    <input
                      type="text"
                      maxLength={6}
                      value={customDraft.shortName}
                      onChange={(e) =>
                        setCustomDraft((d) => ({ ...d, shortName: e.target.value }))
                      }
                      className="w-full rounded-md border border-white/15 bg-black/50 px-2.5 py-1.5 font-bold text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-slate-400">{t.clubShortEn}</label>
                    <input
                      type="text"
                      maxLength={4}
                      value={customDraft.shortNameEn}
                      onChange={(e) =>
                        setCustomDraft((d) => ({ ...d, shortNameEn: e.target.value }))
                      }
                      className="w-full rounded-md border border-white/15 bg-black/50 px-2.5 py-1.5 font-bold uppercase text-white"
                    />
                  </div>
                </div>

                {/* Swatches */}
                <div className="space-y-2.5 text-xs">
                  {(
                    [
                      { key: 'primaryColor', label: t.kitPrimary },
                      { key: 'secondaryColor', label: t.kitSecondary },
                      { key: 'shortsColor', label: t.kitShorts },
                    ] as const
                  ).map((row) => (
                    <div key={row.key} className="flex items-center justify-between">
                      <span className="text-slate-300">{row.label}</span>
                      <div className="flex items-center gap-1.5">
                        {KIT_COLORS.map((hex) => (
                          <button
                            key={hex}
                            type="button"
                            onClick={() =>
                              setCustomDraft((d) => ({
                                ...d,
                                [row.key]: hex,
                                ...(row.key === 'primaryColor' ? { accentHex: hex } : {}),
                              }))
                            }
                            className={`h-6 w-6 rounded-full border-2 ${
                              customDraft[row.key] === hex
                                ? 'border-emerald-400 scale-110'
                                : 'border-white/25'
                            }`}
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                      </div>
                    </div>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={handleSaveCustomClub}
                  className="w-full rounded-lg bg-emerald-600 py-2.5 text-xs font-extrabold text-white hover:bg-emerald-500"
                >
                  {t.saveCustomClub}
                </button>
              </div>
            </div>
            {/* Per-player stars & special skills (TeamDevelopment.tsx) */}
            <TeamDevelopment
              profile={profile}
              lang={lang}
              club={baseHome}
              onUpdateProfile={onUpdateProfile}
            />
            </div>
          )}

          {/* TAB 4: CLOUD SAVE, GLOBAL LEADERBOARD & PROFILE */}
          {activeTab === 'leaderboard' && (
            <div className="space-y-6">
              {/* Cloud Auth & Sync Card */}
              <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-sky-400/30 bg-sky-950/30 p-4">
                <div className="flex items-center gap-3">
                  <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-sky-500/20 text-sky-400">
                    <Cloud className="h-5 w-5" />
                  </div>
                  <div>
                    <div className="text-sm font-extrabold text-white">{t.cloudTitle}</div>
                    <p className="mt-0.5 text-xs text-slate-300">
                      {authUser
                        ? `${authUser.displayName || profile.managerName} · ${
                            cloudSyncing ? t.syncingStatus : cloudSynced ? t.syncedStatus : ''
                          }`
                        : t.cloudSignedOut}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {authUser ? (
                    <>
                      <button
                        type="button"
                        onClick={onRefreshLeaderboard}
                        className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/10 px-3 py-2 text-xs font-bold text-white hover:bg-white/20"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        <span>{t.syncNow}</span>
                      </button>
                      <button
                        type="button"
                        onClick={onSignOut}
                        className="flex items-center gap-1.5 rounded-lg border border-rose-400/35 bg-rose-950/40 px-3 py-2 text-xs font-bold text-rose-200 hover:bg-rose-900/50"
                      >
                        <LogOut className="h-3.5 w-3.5" />
                        <span>{t.signOut}</span>
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={onSignInGoogle}
                      className="flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-xs font-extrabold text-white hover:bg-emerald-500"
                    >
                      <LogIn className="h-4 w-4" />
                      <span>{t.signInGoogle}</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Manager Name & Career Summary */}
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-5">
                <div className="flex items-center gap-3">
                  <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-600/20 text-emerald-400">
                    <User className="h-5 w-5" />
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

                <div className="flex items-center gap-5 text-center">
                  <div>
                    <div className="font-scoreboard text-xl font-extrabold text-amber-400">
                      {profile.trophies}
                    </div>
                    <div className="text-[11px] text-slate-400">{t.trophies}</div>
                  </div>
                  <div>
                    <div className="font-scoreboard text-xl font-extrabold text-emerald-400">
                      {profile.wins}
                    </div>
                    <div className="text-[11px] text-slate-400">{t.wins}</div>
                  </div>
                  <div>
                    <div className="font-scoreboard text-xl font-extrabold text-white">
                      {profile.matchesPlayed}
                    </div>
                    <div className="text-[11px] text-slate-400">{t.matches}</div>
                  </div>
                  <div>
                    <div className="font-scoreboard text-xl font-extrabold text-sky-400">
                      {profile.goalsFor}
                    </div>
                    <div className="text-[11px] text-slate-400">{t.goalsScored}</div>
                  </div>
                </div>
              </div>

              {/* Global Leaderboard + Squad & History */}
              <div className="grid gap-6 lg:grid-cols-2">
                {/* Global Leaderboard Table */}
                <div>
                  <div className="mb-2.5 flex items-center justify-between">
                    <h3 className="flex items-center gap-2 text-sm font-bold text-white">
                      <Trophy className="h-4 w-4 text-amber-400" />
                      <span>{t.leaderboardTitle}</span>
                    </h3>
                  </div>

                  {leaderboard.length === 0 ? (
                    <div className="flex h-48 items-center justify-center rounded-lg border border-white/10 bg-black/25 p-6 text-center text-xs text-slate-400">
                      {t.leaderboardEmpty}
                    </div>
                  ) : (
                    <div className="max-h-64 overflow-y-auto menu-scroll rounded-lg border border-white/10 bg-black/25 text-xs">
                      <div className="grid grid-cols-12 border-b border-white/10 bg-white/[0.04] px-3 py-2 font-bold text-slate-400">
                        <span className="col-span-1">{t.colRank}</span>
                        <span className="col-span-5">{t.colManager}</span>
                        <span className="col-span-2 text-center">{t.colTrophies}</span>
                        <span className="col-span-2 text-center">{t.colWins}</span>
                        <span className="col-span-2 text-end">{t.colPoints}</span>
                      </div>
                      {leaderboard.map((row, idx) => {
                        const isMe = authUser?.uid === row.uid;
                        return (
                          <div
                            key={row.uid}
                            className={`grid grid-cols-12 items-center border-b border-white/5 px-3 py-2 ${
                              isMe ? 'bg-emerald-950/40' : ''
                            }`}
                          >
                            <span className="font-scoreboard col-span-1 font-extrabold text-amber-400">
                              {idx + 1}
                            </span>
                            <div className="col-span-5 flex items-center gap-2 truncate">
                              <span
                                className="h-3 w-1.5 shrink-0 rounded-sm"
                                style={{ backgroundColor: row.clubColor }}
                              />
                              <div className="truncate">
                                <div className="truncate font-bold text-white">
                                  {row.managerName}
                                </div>
                                <div className="truncate text-[10px] text-slate-400">
                                  {row.clubName}
                                </div>
                              </div>
                            </div>
                            <span className="font-scoreboard col-span-2 text-center font-bold text-amber-300">
                              {row.trophies}
                            </span>
                            <span className="font-scoreboard col-span-2 text-center font-bold text-emerald-400">
                              {row.wins}
                            </span>
                            <span className="font-scoreboard col-span-2 text-end font-extrabold text-white">
                              {row.points}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Squad Roster & Match History */}
                <div className="space-y-4">
                  <div>
                    <div className="mb-2 flex items-center justify-between">
                      <h3 className="flex items-center gap-2 text-sm font-bold text-white">
                        <Shield className="h-4 w-4 text-emerald-400" />
                        <span>
                          {t.squadTitle} {getClubName(selectedHome, lang)}
                        </span>
                      </h3>
                      <span className="text-xs text-slate-400">
                        {t.formationLabel}{' '}
                        <span dir="ltr" className="font-scoreboard font-bold text-slate-200">
                          {formation}
                        </span>
                      </span>
                    </div>
                    <div className="divide-y divide-white/10 rounded-lg border border-white/10 bg-black/25 text-xs">
                      {selectedHome.roster.map((player) => (
                        <div
                          key={player.number}
                          className="flex items-center justify-between px-3 py-1.5"
                        >
                          <div className="flex items-center gap-2">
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
                    <div className="mb-2 flex items-center justify-between">
                      <h3 className="flex items-center gap-2 text-sm font-bold text-white">
                        <Award className="h-4 w-4 text-amber-400" />
                        <span>{t.historyTitle}</span>
                      </h3>
                      <span className="text-xs text-slate-400">
                        {t.cleanSheets}: {profile.cleanSheets}
                      </span>
                    </div>
                    {profile.history.length === 0 ? (
                      <div className="rounded-lg border border-white/10 bg-black/20 p-4 text-center text-xs text-slate-400">
                        {t.noMatchesYet}
                      </div>
                    ) : (
                      <div className="max-h-36 divide-y divide-white/10 overflow-y-auto menu-scroll rounded-lg border border-white/10 bg-black/25 text-xs">
                        {profile.history.map((m) => (
                          <div
                            key={m.id}
                            className="flex items-center justify-between px-3 py-2"
                          >
                            <div>
                              <div className="font-semibold text-white">
                                {m.homeName} × {m.awayName}
                              </div>
                              <div className="text-[10px] text-slate-500">{m.date}</div>
                            </div>
                            <div className="flex items-center gap-2.5">
                              <span className="font-scoreboard font-bold text-white">
                                {m.homeGoals}-{m.awayGoals}
                                {m.penScore ? ` (${m.penScore})` : ''}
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
            </div>
          )}

          {/* TAB 5: RULES & CONTROLS */}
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
