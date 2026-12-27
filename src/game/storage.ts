import {
  CareerMatchRecord,
  CareerProfile,
  CLUBS,
  CustomClubConfig,
  DifficultyLevel,
  PlayerUpgrades,
  TournamentMatchSlot,
  TournamentState,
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
    customClub: getDefaultCustomClub(),
    tournament: null,
    history: [],
  };
}

export function loadCareerProfile(): CareerProfile {
  try {
    const raw =
      window.localStorage.getItem(STORAGE_KEY) ||
      window.localStorage.getItem('champions_pitch_3d_career_v1');
    if (!raw) return getDefaultProfile();
    const parsed = JSON.parse(raw) as Partial<CareerProfile>;
    const def = getDefaultProfile();
    return {
      ...def,
      ...parsed,
      coins: typeof parsed.coins === 'number' ? parsed.coins : def.coins,
      upgrades: { ...def.upgrades, ...(parsed.upgrades || {}) },
      customClub: { ...def.customClub, ...(parsed.customClub || {}) },
      history: Array.isArray(parsed.history) ? parsed.history.slice(0, 15) : [],
    };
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
): { nextProfile: CareerProfile; coinsEarned: number } {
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
    trophies: profile.trophies + (wonTournamentCup ? 1 : 0),
    coins: profile.coins + coinsEarned,
    history: [record, ...profile.history].slice(0, 12),
  };

  saveCareerProfile(nextProfile);
  return { nextProfile, coinsEarned };
}

// ===================== 8-TEAM KNOCKOUT TOURNAMENT CUP =====================

function simulateAiMatch(homeId: string, awayId: string): {
  homeGoals: number;
  awayGoals: number;
  winnerId: string;
} {
  const h = CLUBS.find((c) => c.id === homeId);
  const a = CLUBS.find((c) => c.id === awayId);
  const hStrength = (h?.rating ?? 85) + (Math.random() - 0.5) * 12;
  const aStrength = (a?.rating ?? 85) + (Math.random() - 0.5) * 12;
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

export function createTournamentBracket(playerClubId: string): TournamentState {
  const others = CLUBS.filter((c) => c.id !== playerClubId)
    .map((c) => c.id)
    .sort(() => Math.random() - 0.5);

  const quarterFinals: TournamentMatchSlot[] = [
    { id: 'qf-1', homeId: playerClubId, awayId: others[0], isPlayerMatch: true },
    { id: 'qf-2', homeId: others[1], awayId: others[2] },
    { id: 'qf-3', homeId: others[3], awayId: others[4] },
    { id: 'qf-4', homeId: others[5], awayId: others[6] },
  ];

  return {
    active: true,
    playerClubId,
    round: 'quarter',
    quarterFinals,
    semiFinals: [],
    finalMatch: null,
    championId: null,
  };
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

  if (tournament.round === 'quarter') {
    const updatedQFs = tournament.quarterFinals.map((m) => {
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
      const sim = simulateAiMatch(m.homeId, m.awayId);
      return { ...m, ...sim };
    });

    if (!playerWon) {
      return {
        nextTournament: {
          ...tournament,
          quarterFinals: updatedQFs,
          round: 'eliminated',
          active: false,
        },
        wonCup: false,
      };
    }

    const semiFinals: TournamentMatchSlot[] = [
      {
        id: 'sf-1',
        homeId: updatedQFs[0].winnerId!,
        awayId: updatedQFs[1].winnerId!,
        isPlayerMatch: true,
      },
      {
        id: 'sf-2',
        homeId: updatedQFs[2].winnerId!,
        awayId: updatedQFs[3].winnerId!,
      },
    ];

    return {
      nextTournament: {
        ...tournament,
        quarterFinals: updatedQFs,
        semiFinals,
        round: 'semi',
      },
      wonCup: false,
    };
  }

  if (tournament.round === 'semi') {
    const updatedSFs = tournament.semiFinals.map((m) => {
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
      const sim = simulateAiMatch(m.homeId, m.awayId);
      return { ...m, ...sim };
    });

    if (!playerWon) {
      return {
        nextTournament: {
          ...tournament,
          semiFinals: updatedSFs,
          round: 'eliminated',
          active: false,
        },
        wonCup: false,
      };
    }

    const finalMatch: TournamentMatchSlot = {
      id: 'final',
      homeId: updatedSFs[0].winnerId!,
      awayId: updatedSFs[1].winnerId!,
      isPlayerMatch: true,
    };

    return {
      nextTournament: {
        ...tournament,
        semiFinals: updatedSFs,
        finalMatch,
        round: 'final',
      },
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
