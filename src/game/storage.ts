import {
  advanceWeeklyMissions,
  applyLeagueResult,
  createLeagueState,
  ensureDailyChallenge,
  ensureWeeklyMissions,
  getLeagueClubRating,
  isDailyChallengeMet,
  isValidLeagueState,
  SECOND_TIER_CLUBS,
} from './retention';
import {
  CareerMatchRecord,
  CareerProfile,
  CLUBS,
  CustomClubConfig,
  DifficultyLevel,
  getPlayerStars,
  MatchContext,
  MatchRewardSummary,
  MAX_PLAYER_STARS,
  nextStarCost,
  PlayerUpgrades,
  playerStarKey,
  RosterMember,
  sanitizePlayerStarLevels,
  STADIUM_THEMES,
  TournamentMatchSlot,
  TournamentState,
  WEATHER_TYPES,
} from './types';

const STORAGE_KEY = 'champions_pitch_3d_career_v2';

export function getDefaultCustomClub(): CustomClubConfig {
  return {
    enabled: false,
    name: 'نادي الأبطال',
    nameEn: 'Champions FC',
    shortName: 'بطل',
    shortNameEn: 'CFC',
    primaryColor: '#059669',
    secondaryColor: '#facc15',
    shortsColor: '#064e3b',
    accentHex: '#10b981',
    emblem: 'crown',
  };
}

export function getDefaultUpgrades(): PlayerUpgrades {
  return {
    speedLevel: 0,
    shootingLevel: 0,
    passingLevel: 0,
  };
}

export function getDefaultProfile(): CareerProfile {
  return {
    language: 'ar',
    commentatorEnabled: true,
    managerName: 'المدرب البطل',
    selectedClubId: CLUBS[0].id,
    preferredHalfMinutes: 3,
    difficulty: 'medium',
    preferredWeather: 'clear',
    preferredStadium: 'european',
    matchesPlayed: 0,
    wins: 0,
    draws: 0,
    losses: 0,
    goalsFor: 0,
    goalsAgainst: 0,
    cleanSheets: 0,
    trophies: 0,
    coins: 150, // Welcome bonus so players can explore upgrades right away
    upgrades: getDefaultUpgrades(),
    playerStars: {}, // No bought stars yet; everyone at derived base level
    customClub: getDefaultCustomClub(),
    tournament: null,
    history: [],
    league: createLeagueState(CLUBS[0].id, 2, 1),
    dailyChallenge: ensureDailyChallenge(null, CLUBS[0].id),
    weeklyMissions: ensureWeeklyMissions(null),
    landingSeen: false,
  };
}

/**
 * Safe migration for saves from before the league/daily/weekly systems:
 * existing progress is kept untouched, missing systems are created fresh
 * (veterans start in division 1, new managers in division 2), daily and
 * weekly states roll over when their day/week has passed, and returning
 * players are never blocked by the landing page.
 */
export function normalizeCareerProfile(
  parsed: Partial<CareerProfile>,
  now: Date = new Date(),
): CareerProfile {
  const def = getDefaultProfile();
  const selectedClubId =
    typeof parsed.selectedClubId === 'string' &&
    CLUBS.some((c) => c.id === parsed.selectedClubId)
      ? parsed.selectedClubId
      : def.selectedClubId;
  const matchesPlayed =
    typeof parsed.matchesPlayed === 'number' && parsed.matchesPlayed > 0
      ? parsed.matchesPlayed
      : 0;
  const league = isValidLeagueState(parsed.league)
    ? parsed.league
    : createLeagueState(
        selectedClubId,
        matchesPlayed >= 10 || (parsed.trophies ?? 0) > 0 ? 1 : 2,
        1,
      );
  // Weather/stadium prefs from older or corrupted saves fall back safely;
  // an in-progress old 8-club cup (no roundOf16) is kept exactly as saved.
  const preferredWeather =
    parsed.preferredWeather && WEATHER_TYPES.includes(parsed.preferredWeather)
      ? parsed.preferredWeather
      : def.preferredWeather;
  const preferredStadium =
    parsed.preferredStadium && STADIUM_THEMES.includes(parsed.preferredStadium)
      ? parsed.preferredStadium
      : def.preferredStadium;
  const tournament =
    parsed.tournament &&
    typeof parsed.tournament === 'object' &&
    typeof parsed.tournament.playerClubId === 'string' &&
    ['round16', 'quarter', 'semi', 'final', 'champion', 'eliminated'].includes(
      parsed.tournament.round,
    )
      ? {
          ...parsed.tournament,
          roundOf16: Array.isArray(parsed.tournament.roundOf16)
            ? parsed.tournament.roundOf16
            : [],
          quarterFinals: Array.isArray(parsed.tournament.quarterFinals)
            ? parsed.tournament.quarterFinals
            : [],
          semiFinals: Array.isArray(parsed.tournament.semiFinals)
            ? parsed.tournament.semiFinals
            : [],
        }
      : null;
  return {
    ...def,
    ...parsed,
    selectedClubId,
    preferredWeather,
    preferredStadium,
    tournament,
    coins: typeof parsed.coins === 'number' ? parsed.coins : def.coins,
    upgrades: { ...def.upgrades, ...(parsed.upgrades || {}) },
    // Star levels (added later): old saves have no field and migrate to
    // {} = derived base levels; malformed entries are dropped, valid
    // ones clamped to 1..5. Nothing else in the save is touched.
    playerStars: sanitizePlayerStarLevels(parsed.playerStars),
    customClub: { ...def.customClub, ...(parsed.customClub || {}) },
    history: Array.isArray(parsed.history) ? parsed.history.slice(0, 15) : [],
    league,
    dailyChallenge: ensureDailyChallenge(parsed.dailyChallenge, selectedClubId, now),
    weeklyMissions: ensureWeeklyMissions(parsed.weeklyMissions, now),
    landingSeen:
      typeof parsed.landingSeen === 'boolean' ? parsed.landingSeen : matchesPlayed > 0,
  };
}

export function loadCareerProfile(): CareerProfile {
  try {
    const raw =
      window.localStorage.getItem(STORAGE_KEY) ||
      window.localStorage.getItem('champions_pitch_3d_career_v1');
    if (!raw) return getDefaultProfile();
    const parsed = JSON.parse(raw) as Partial<CareerProfile>;
    return normalizeCareerProfile(parsed);
  } catch {
    return getDefaultProfile();
  }
}

export function saveCareerProfile(profile: CareerProfile): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Buys the next star for one player with coins. Pure: returns the next
 * profile (caller persists it via onUpdateProfile/saveCareerProfile,
 * which stores playerStars inside the same career save) or null when
 * the player is already at MAX_PLAYER_STARS or coins are insufficient —
 * in both cases nothing is charged.
 */
export function buyPlayerStar(
  profile: CareerProfile,
  clubId: string,
  member: RosterMember,
): { nextProfile: CareerProfile; cost: number; newStars: number } | null {
  const current = getPlayerStars(profile.playerStars, clubId, member);
  if (current >= MAX_PLAYER_STARS) return null;
  const cost = nextStarCost(current);
  if (cost === null || profile.coins < cost) return null;
  const newStars = current + 1;
  return {
    cost,
    newStars,
    nextProfile: {
      ...profile,
      coins: profile.coins - cost,
      playerStars: {
        ...profile.playerStars,
        [playerStarKey(clubId, member)]: newStars,
      },
    },
  };
}

export function recordCompletedMatch(
  profile: CareerProfile,
  homeName: string,
  awayName: string,
  homeGoals: number,
  awayGoals: number,
  difficulty: DifficultyLevel,
  penHome?: number,
  penAway?: number,
  wonTournamentCup = false,
  context: MatchContext = { kind: 'friendly' },
): { nextProfile: CareerProfile; coinsEarned: number; rewards: MatchRewardSummary } {
  const effectiveWin =
    homeGoals > awayGoals || (homeGoals === awayGoals && (penHome ?? 0) > (penAway ?? 0));
  const effectiveLoss =
    homeGoals < awayGoals || (homeGoals === awayGoals && (penHome ?? 0) < (penAway ?? 0));
  const result: 'win' | 'draw' | 'loss' = effectiveWin
    ? 'win'
    : effectiveLoss
      ? 'loss'
      : 'draw';

  const diffMult = difficulty === 'hard' ? 1.45 : difficulty === 'medium' ? 1.15 : 1.0;
  const baseCoins = result === 'win' ? 110 : result === 'draw' ? 60 : 35;
  const goalBonus = homeGoals * 18;
  const cupBonus = wonTournamentCup ? 300 : 0;
  const coinsEarned = Math.round((baseCoins + goalBonus) * diffMult) + cupBonus;

  const record: CareerMatchRecord = {
    id: `${Date.now()}`,
    date: new Date().toLocaleDateString(profile.language === 'ar' ? 'ar-SA' : 'en-US', {
      month: 'short',
      day: 'numeric',
    }),
    homeName,
    awayName,
    homeGoals,
    awayGoals,
    penScore:
      penHome !== undefined && penAway !== undefined ? `${penHome}-${penAway}` : undefined,
    result,
    difficulty,
    coinsEarned,
  };

  // --- Retention systems fed by the real result (player is the home side) ---
  const now = new Date();
  const weeklyMissions = advanceWeeklyMissions(
    profile.weeklyMissions,
    result,
    homeGoals,
    awayGoals,
    now,
  );

  let dailyChallenge = ensureDailyChallenge(profile.dailyChallenge, profile.selectedClubId, now);
  let dailyRewardCoins = 0;
  let dailyCompleted = false;
  if (
    context.kind === 'daily' &&
    context.dateKey === dailyChallenge.dateKey &&
    !dailyChallenge.completed &&
    isDailyChallengeMet(dailyChallenge.kind, homeGoals, awayGoals)
  ) {
    dailyCompleted = true;
    dailyRewardCoins = dailyChallenge.rewardClaimed ? 0 : dailyChallenge.rewardCoins;
    dailyChallenge = { ...dailyChallenge, completed: true, rewardClaimed: true };
  }

  let league = profile.league;
  let leagueRound: number | null = null;
  let leagueSeasonFinished = false;
  let leagueOutcome: MatchRewardSummary['leagueOutcome'] = null;
  let leagueBonusCoins = 0;
  let leaguePosition: number | null = null;
  if (context.kind === 'league') {
    const applied = applyLeagueResult(league, context.fixtureId, homeGoals, awayGoals);
    if (applied.applied) {
      league = applied.league;
      leagueRound = applied.round;
      leagueSeasonFinished = applied.seasonFinished;
      leagueOutcome = applied.outcome;
      leagueBonusCoins = applied.bonusCoins;
      leaguePosition = applied.position;
    }
  }

  const totalCoins = coinsEarned + dailyRewardCoins + leagueBonusCoins;
  const nextWins = profile.wins + (result === 'win' ? 1 : 0);
  const nextProfile: CareerProfile = {
    ...profile,
    matchesPlayed: profile.matchesPlayed + 1,
    wins: nextWins,
    draws: profile.draws + (result === 'draw' ? 1 : 0),
    losses: profile.losses + (result === 'loss' ? 1 : 0),
    goalsFor: profile.goalsFor + homeGoals,
    goalsAgainst: profile.goalsAgainst + awayGoals,
    cleanSheets: profile.cleanSheets + (awayGoals === 0 ? 1 : 0),
    trophies:
      profile.trophies + (wonTournamentCup ? 1 : 0) + (leagueOutcome === 'champion' ? 1 : 0),
    coins: profile.coins + totalCoins,
    history: [{ ...record, coinsEarned: totalCoins }, ...profile.history].slice(0, 12),
    league,
    dailyChallenge,
    weeklyMissions,
  };

  saveCareerProfile(nextProfile);
  return {
    nextProfile,
    coinsEarned: totalCoins,
    rewards: {
      coinsEarned: totalCoins,
      dailyRewardCoins,
      dailyCompleted,
      leagueRound,
      leagueSeasonFinished,
      leagueOutcome,
      leagueBonusCoins,
      leaguePosition,
    },
  };
}

// ===================== 16-TEAM KNOCKOUT TOURNAMENT CUP =====================

function simulateAiMatch(homeId: string, awayId: string): {
  homeGoals: number;
  awayGoals: number;
  winnerId: string;
} {
  const hStrength = getLeagueClubRating(homeId) + (Math.random() - 0.5) * 12;
  const aStrength = getLeagueClubRating(awayId) + (Math.random() - 0.5) * 12;
  let homeGoals = Math.max(0, Math.round((hStrength - 76) / 6 + Math.random() * 1.4));
  let awayGoals = Math.max(0, Math.round((aStrength - 76) / 6 + Math.random() * 1.4));
  if (homeGoals === awayGoals) {
    if (hStrength >= aStrength) homeGoals++;
    else awayGoals++;
  }
  return {
    homeGoals,
    awayGoals,
    winnerId: homeGoals > awayGoals ? homeId : awayId,
  };
}

/**
 * 16-club cup: the 8 main clubs + the 8 second-tier clubs, starting at the
 * Round of 16 (4 wins to lift the cup). The player is seeded against a
 * second-tier club first; the rest of the draw is shuffled. Old saves with
 * an 8-club cup in progress are untouched — they simply finish that cup.
 */
export function createTournamentBracket(playerClubId: string): TournamentState {
  const shuffle = (ids: string[]) => ids.sort(() => Math.random() - 0.5);
  const mainOthers = shuffle(
    CLUBS.filter((c) => c.id !== playerClubId).map((c) => c.id),
  );
  const secondTier = shuffle(SECOND_TIER_CLUBS.map((c) => c.id));

  // Player vs a second-tier club; remaining 14 clubs paired from the draw.
  const rest = shuffle([...mainOthers, ...secondTier.slice(1)]);
  const roundOf16: TournamentMatchSlot[] = [
    { id: 'r16-1', homeId: playerClubId, awayId: secondTier[0], isPlayerMatch: true },
  ];
  for (let i = 0; i < 7; i++) {
    roundOf16.push({ id: `r16-${i + 2}`, homeId: rest[i * 2], awayId: rest[i * 2 + 1] });
  }

  return {
    active: true,
    playerClubId,
    round: 'round16',
    roundOf16,
    quarterFinals: [],
    semiFinals: [],
    finalMatch: null,
    championId: null,
  };
}

/** Plays out one knockout round: player's result + simulated AI ties. */
function playKnockoutRound(
  slots: TournamentMatchSlot[],
  playerWon: boolean,
  homeGoals: number,
  awayGoals: number,
  penHome?: number,
  penAway?: number,
): TournamentMatchSlot[] {
  return slots.map((m) => {
    if (m.isPlayerMatch) {
      return {
        ...m,
        homeGoals,
        awayGoals,
        penHome,
        penAway,
        winnerId: playerWon ? m.homeId : m.awayId,
      };
    }
    if (m.winnerId) return m;
    const sim = simulateAiMatch(m.homeId, m.awayId);
    return { ...m, ...sim };
  });
}

/** Pairs round winners into the next round (player's tie stays first). */
function pairWinners(slots: TournamentMatchSlot[], prefix: string): TournamentMatchSlot[] {
  const next: TournamentMatchSlot[] = [];
  for (let i = 0; i < slots.length; i += 2) {
    next.push({
      id: `${prefix}-${next.length + 1}`,
      homeId: slots[i].winnerId!,
      awayId: slots[i + 1].winnerId!,
      isPlayerMatch: Boolean(slots[i].isPlayerMatch || slots[i + 1].isPlayerMatch),
    });
  }
  return next;
}

export function advanceTournamentAfterPlayerMatch(
  tournament: TournamentState,
  homeGoals: number,
  awayGoals: number,
  penHome?: number,
  penAway?: number,
): { nextTournament: TournamentState; wonCup: boolean } {
  const playerWon =
    homeGoals > awayGoals || (homeGoals === awayGoals && (penHome ?? 0) > (penAway ?? 0));

  if (tournament.round === 'round16' && tournament.roundOf16?.length) {
    const roundOf16 = playKnockoutRound(
      tournament.roundOf16, playerWon, homeGoals, awayGoals, penHome, penAway,
    );
    if (!playerWon) {
      return {
        nextTournament: { ...tournament, roundOf16, round: 'eliminated', active: false },
        wonCup: false,
      };
    }
    return {
      nextTournament: {
        ...tournament,
        roundOf16,
        quarterFinals: pairWinners(roundOf16, 'qf'),
        round: 'quarter',
      },
      wonCup: false,
    };
  }

  if (tournament.round === 'quarter') {
    const quarterFinals = playKnockoutRound(
      tournament.quarterFinals, playerWon, homeGoals, awayGoals, penHome, penAway,
    );
    if (!playerWon) {
      return {
        nextTournament: { ...tournament, quarterFinals, round: 'eliminated', active: false },
        wonCup: false,
      };
    }
    return {
      nextTournament: {
        ...tournament,
        quarterFinals,
        semiFinals: pairWinners(quarterFinals, 'sf'),
        round: 'semi',
      },
      wonCup: false,
    };
  }

  if (tournament.round === 'semi') {
    const semiFinals = playKnockoutRound(
      tournament.semiFinals, playerWon, homeGoals, awayGoals, penHome, penAway,
    );
    if (!playerWon) {
      return {
        nextTournament: { ...tournament, semiFinals, round: 'eliminated', active: false },
        wonCup: false,
      };
    }
    const finalMatch: TournamentMatchSlot = {
      id: 'final',
      homeId: semiFinals[0].winnerId!,
      awayId: semiFinals[1].winnerId!,
      isPlayerMatch: true,
    };
    return {
      nextTournament: { ...tournament, semiFinals, finalMatch, round: 'final' },
      wonCup: false,
    };
  }

  if (tournament.round === 'final' && tournament.finalMatch) {
    const finalMatch: TournamentMatchSlot = {
      ...tournament.finalMatch,
      homeGoals,
      awayGoals,
      penHome,
      penAway,
      winnerId: playerWon ? tournament.finalMatch.homeId : tournament.finalMatch.awayId,
    };
    return {
      nextTournament: {
        ...tournament,
        finalMatch,
        round: playerWon ? 'champion' : 'eliminated',
        championId: finalMatch.winnerId || null,
        active: false,
      },
      wonCup: playerWon,
    };
  }

  return { nextTournament: tournament, wonCup: false };
}

export function getNextTournamentOpponentId(tournament: TournamentState | null): string | null {
  if (!tournament || !tournament.active) return null;
  if (tournament.round === 'round16') {
    return tournament.roundOf16?.find((m) => m.isPlayerMatch)?.awayId || null;
  }
  if (tournament.round === 'quarter') {
    return tournament.quarterFinals.find((m) => m.isPlayerMatch)?.awayId || null;
  }
  if (tournament.round === 'semi') {
    return tournament.semiFinals.find((m) => m.isPlayerMatch)?.awayId || null;
  }
  if (tournament.round === 'final') {
    return tournament.finalMatch?.awayId || null;
  }
  return null;
}
