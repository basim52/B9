import { CareerMatchRecord, CareerProfile, CLUBS, DifficultyLevel } from './types';

const STORAGE_KEY = 'champions_pitch_3d_career_v1';

export function getDefaultProfile(): CareerProfile {
  return {
    language: 'ar',
    commentatorEnabled: true,
    managerName: 'المدرب البطل',
    selectedClubId: CLUBS[0].id,
    preferredHalfMinutes: 3,
    difficulty: 'medium',
    matchesPlayed: 0,
    wins: 0,
    draws: 0,
    losses: 0,
    goalsFor: 0,
    goalsAgainst: 0,
    cleanSheets: 0,
    trophies: 0,
    history: [],
  };
}

export function loadCareerProfile(): CareerProfile {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return getDefaultProfile();
    const parsed = JSON.parse(raw) as Partial<CareerProfile>;
    return {
      ...getDefaultProfile(),
      ...parsed,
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
): CareerProfile {
  const result: 'win' | 'draw' | 'loss' =
    homeGoals > awayGoals ? 'win' : homeGoals < awayGoals ? 'loss' : 'draw';

  const record: CareerMatchRecord = {
    id: `${Date.now()}`,
    date: new Date().toLocaleDateString('ar-SA', { month: 'short', day: 'numeric' }),
    homeName,
    awayName,
    homeGoals,
    awayGoals,
    result,
    difficulty,
  };

  const nextWins = profile.wins + (result === 'win' ? 1 : 0);
  const next: CareerProfile = {
    ...profile,
    matchesPlayed: profile.matchesPlayed + 1,
    wins: nextWins,
    draws: profile.draws + (result === 'draw' ? 1 : 0),
    losses: profile.losses + (result === 'loss' ? 1 : 0),
    goalsFor: profile.goalsFor + homeGoals,
    goalsAgainst: profile.goalsAgainst + awayGoals,
    cleanSheets: profile.cleanSheets + (awayGoals === 0 ? 1 : 0),
    trophies: Math.floor(nextWins / 3),
    history: [record, ...profile.history].slice(0, 12),
  };

  saveCareerProfile(next);
  return next;
}
