import {
  ClubKit,
  CLUBS,
  DailyChallengeKind,
  DailyChallengeState,
  DifficultyLevel,
  LeagueDivision,
  LeagueFixture,
  LeagueSeasonOutcome,
  LeagueStandingRow,
  LeagueState,
  WeeklyMissionsState,
} from './types';

// =====================================================================
// Retention systems: season league (2 divisions × 8 clubs, promotion /
// relegation), a date-seeded daily challenge with a one-time reward, and
// weekly missions with claimable coin rewards. Everything here is pure
// data logic over CareerProfile fields, so it can be unit-tested and
// migrated safely from older saves that lack these fields.
// =====================================================================

// ---------- Second-tier clubs (division 2 pool) ----------
// They reuse a base club's roster/kit shape with their own identity, so a
// league match against them plays exactly like any other match.
export interface LeagueClubIdentity {
  id: string;
  name: string;
  nameEn: string;
  shortName: string;
  shortNameEn: string;
  city: string;
  cityEn: string;
  primaryColor: string;
  secondaryColor: string;
  shortsColor: string;
  accentHex: string;
  rating: number;
  baseClubId: string;
}

export const SECOND_TIER_CLUBS: LeagueClubIdentity[] = [
  { id: 'oasis-united', name: 'واحة يونايتد', nameEn: 'Oasis United', shortName: 'واحة', shortNameEn: 'OAS', city: 'العين', cityEn: 'Al Ain', primaryColor: '#0d9488', secondaryColor: '#f0fdfa', shortsColor: '#134e4a', accentHex: '#14b8a6', rating: 81, baseClubId: 'gulf-eagles' },
  { id: 'palm-city', name: 'مدينة النخيل', nameEn: 'Palm City', shortName: 'نخيل', shortNameEn: 'PLM', city: 'المنامة', cityEn: 'Manama', primaryColor: '#65a30d', secondaryColor: '#fefce8', shortsColor: '#365314', accentHex: '#84cc16', rating: 80, baseClubId: 'nile-pharaohs' },
  { id: 'coral-bay', name: 'خليج المرجان', nameEn: 'Coral Bay', shortName: 'مرجان', shortNameEn: 'COR', city: 'مسقط', cityEn: 'Muscat', primaryColor: '#f43f5e', secondaryColor: '#fff1f2', shortsColor: '#881337', accentHex: '#fb7185', rating: 79, baseClubId: 'desert-stars' },
  { id: 'dune-rovers', name: 'روفرز الكثبان', nameEn: 'Dune Rovers', shortName: 'كثبان', shortNameEn: 'DUN', city: 'الدمام', cityEn: 'Dammam', primaryColor: '#b45309', secondaryColor: '#111827', shortsColor: '#451a03', accentHex: '#f59e0b', rating: 78, baseClubId: 'royal-falcons' },
  { id: 'pearl-harbour', name: 'ميناء اللؤلؤ', nameEn: 'Pearl Harbour', shortName: 'لؤلؤ', shortNameEn: 'PRL', city: 'الكويت', cityEn: 'Kuwait City', primaryColor: '#0369a1', secondaryColor: '#f0f9ff', shortsColor: '#082f49', accentHex: '#38bdf8', rating: 80, baseClubId: 'cedar-knights' },
  { id: 'sahara-wanderers', name: 'رحّالة الصحراء', nameEn: 'Sahara Wanderers', shortName: 'رحّالة', shortNameEn: 'SAH', city: 'طرابلس', cityEn: 'Tripoli', primaryColor: '#a16207', secondaryColor: '#fef9c3', shortsColor: '#422006', accentHex: '#eab308', rating: 77, baseClubId: 'atlas-lions' },
  { id: 'falaj-athletic', name: 'أتلتيك الفلج', nameEn: 'Falaj Athletic', shortName: 'فلج', shortNameEn: 'FLJ', city: 'نزوى', cityEn: 'Nizwa', primaryColor: '#15803d', secondaryColor: '#f0fdf4', shortsColor: '#052e16', accentHex: '#22c55e', rating: 78, baseClubId: 'med-champions' },
  { id: 'starlight-fc', name: 'نجمة الليل', nameEn: 'Starlight FC', shortName: 'نجمة', shortNameEn: 'STL', city: 'عمّان', cityEn: 'Amman', primaryColor: '#312e81', secondaryColor: '#e0e7ff', shortsColor: '#1e1b4b', accentHex: '#818cf8', rating: 79, baseClubId: 'andalus-royal' },
];

export const ALL_LEAGUE_CLUB_IDS: string[] = [
  ...CLUBS.map((c) => c.id),
  ...SECOND_TIER_CLUBS.map((c) => c.id),
];

export function getLeagueClubIdentity(id: string): LeagueClubIdentity | null {
  return SECOND_TIER_CLUBS.find((c) => c.id === id) || null;
}

export function getLeagueClubRating(id: string): number {
  const real = CLUBS.find((c) => c.id === id);
  if (real) return real.rating;
  return getLeagueClubIdentity(id)?.rating ?? 80;
}

/** Full playable kit for any league club (real or second-tier). */
export function getLeagueClubKit(id: string): ClubKit {
  const real = CLUBS.find((c) => c.id === id);
  if (real) return real;
  const identity = getLeagueClubIdentity(id) || SECOND_TIER_CLUBS[0];
  const base = CLUBS.find((c) => c.id === identity.baseClubId) || CLUBS[0];
  return {
    ...base,
    id: identity.id,
    name: identity.name,
    nameEn: identity.nameEn,
    shortName: identity.shortName,
    shortNameEn: identity.shortNameEn,
    city: identity.city,
    cityEn: identity.cityEn,
    primaryColor: identity.primaryColor,
    secondaryColor: identity.secondaryColor,
    shortsColor: identity.shortsColor,
    socksColor: identity.primaryColor,
    accentHex: identity.accentHex,
    rating: identity.rating,
  };
}

// ---------- Deterministic helpers ----------

function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Small seeded RNG so simulated results are stable for a given fixture. */
function seededRng(seed: string): () => number {
  let state = hashString(seed) || 1;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

export function localDateKey(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Monday (local) of the week containing `d`, as YYYY-MM-DD. */
export function localWeekKey(d: Date = new Date()): string {
  const copy = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const dow = (copy.getDay() + 6) % 7; // Monday = 0
  copy.setDate(copy.getDate() - dow);
  return localDateKey(copy);
}

// ---------- League construction ----------

const ROUNDS = 7; // 8 clubs, single round-robin

function buildFixtures(
  season: number,
  division: LeagueDivision,
  clubIds: string[],
  playerClubId: string,
): LeagueFixture[] {
  // Circle method: fix club[0], rotate the rest each round.
  const ids = [...clubIds];
  const fixtures: LeagueFixture[] = [];
  let rotating = ids.slice(1);
  for (let round = 1; round <= ROUNDS; round++) {
    const line = [ids[0], ...rotating];
    for (let i = 0; i < 4; i++) {
      let homeId = line[i];
      let awayId = line[7 - i];
      // Alternate home/away by round+pair so nobody is always at home.
      if ((round + i) % 2 === 0) [homeId, awayId] = [awayId, homeId];
      fixtures.push({
        id: `s${season}-d${division}-r${round}-${homeId}-vs-${awayId}`,
        division,
        round,
        homeId,
        awayId,
        played: false,
        isPlayerMatch: homeId === playerClubId || awayId === playerClubId,
      });
    }
    rotating = [rotating[rotating.length - 1], ...rotating.slice(0, -1)];
  }
  return fixtures;
}

export function createLeagueState(
  playerClubId: string,
  division: LeagueDivision,
  season = 1,
  division1Ids?: string[],
  division2Ids?: string[],
): LeagueState {
  let d1 = division1Ids ? [...division1Ids] : [];
  let d2 = division2Ids ? [...division2Ids] : [];
  if (d1.length !== 8 || d2.length !== 8) {
    // Fresh league: the 8 established clubs start in division 1 and the
    // second-tier pool in division 2, except the player's club swaps into
    // their starting division so a new manager begins in division 2.
    d1 = CLUBS.map((c) => c.id);
    d2 = SECOND_TIER_CLUBS.map((c) => c.id);
    if (division === 2 && d1.includes(playerClubId)) {
      const swapOut = d2[0];
      d1 = d1.map((id) => (id === playerClubId ? swapOut : id));
      d2 = d2.map((id) => (id === swapOut ? playerClubId : id));
    }
    if (division === 1 && d2.includes(playerClubId)) {
      const swapOut = d1[d1.length - 1];
      d2 = d2.map((id) => (id === playerClubId ? swapOut : id));
      d1 = d1.map((id) => (id === swapOut ? playerClubId : id));
    }
  }
  return {
    season,
    division,
    playerClubId,
    division1Ids: d1,
    division2Ids: d2,
    fixtures: [
      ...buildFixtures(season, 1, d1, playerClubId),
      ...buildFixtures(season, 2, d2, playerClubId),
    ],
    finished: false,
    lastOutcome: null,
    finalPosition: null,
  };
}

/** Structural validation used by save migration; anything odd rebuilds. */
export function isValidLeagueState(v: unknown): v is LeagueState {
  if (!v || typeof v !== 'object') return false;
  const l = v as Partial<LeagueState>;
  const known = new Set(ALL_LEAGUE_CLUB_IDS);
  const validIds = (arr: unknown): arr is string[] =>
    Array.isArray(arr) &&
    arr.length === 8 &&
    new Set(arr).size === 8 &&
    arr.every((id) => typeof id === 'string' && known.has(id));
  if (!validIds(l.division1Ids) || !validIds(l.division2Ids)) return false;
  if (l.division1Ids.some((id) => l.division2Ids!.includes(id))) return false;
  if (typeof l.playerClubId !== 'string' || !known.has(l.playerClubId)) return false;
  if (l.division !== 1 && l.division !== 2) return false;
  const playerDivisionIds = l.division === 1 ? l.division1Ids : l.division2Ids;
  if (!playerDivisionIds.includes(l.playerClubId)) return false;
  if (typeof l.season !== 'number' || l.season < 1) return false;
  if (!Array.isArray(l.fixtures) || l.fixtures.length !== 56) return false;
  return l.fixtures.every(
    (f) =>
      f &&
      typeof f.id === 'string' &&
      (f.division === 1 || f.division === 2) &&
      typeof f.round === 'number' &&
      f.round >= 1 &&
      f.round <= ROUNDS &&
      known.has(f.homeId) &&
      known.has(f.awayId) &&
      typeof f.played === 'boolean',
  );
}

export function computeStandings(league: LeagueState, division: LeagueDivision): LeagueStandingRow[] {
  const ids = division === 1 ? league.division1Ids : league.division2Ids;
  const rows = new Map<string, LeagueStandingRow>(
    ids.map((clubId) => [
      clubId,
      { clubId, played: 0, won: 0, drawn: 0, lost: 0, goalsFor: 0, goalsAgainst: 0, goalDiff: 0, points: 0 },
    ]),
  );
  for (const f of league.fixtures) {
    if (f.division !== division || !f.played) continue;
    const home = rows.get(f.homeId);
    const away = rows.get(f.awayId);
    if (!home || !away) continue;
    const hg = f.homeGoals ?? 0;
    const ag = f.awayGoals ?? 0;
    home.played++; away.played++;
    home.goalsFor += hg; home.goalsAgainst += ag;
    away.goalsFor += ag; away.goalsAgainst += hg;
    if (hg > ag) { home.won++; away.lost++; home.points += 3; }
    else if (hg < ag) { away.won++; home.lost++; away.points += 3; }
    else { home.drawn++; away.drawn++; home.points++; away.points++; }
  }
  const list = [...rows.values()];
  for (const r of list) r.goalDiff = r.goalsFor - r.goalsAgainst;
  list.sort(
    (a, b) =>
      b.points - a.points ||
      b.goalDiff - a.goalDiff ||
      b.goalsFor - a.goalsFor ||
      getLeagueClubRating(b.clubId) - getLeagueClubRating(a.clubId) ||
      a.clubId.localeCompare(b.clubId),
  );
  return list;
}

export function getNextLeagueFixture(league: LeagueState): LeagueFixture | null {
  if (league.finished) return null;
  const mine = league.fixtures
    .filter((f) => f.isPlayerMatch && !f.played)
    .sort((a, b) => a.round - b.round);
  return mine[0] || null;
}

export function getLeagueOpponentId(league: LeagueState, fixture: LeagueFixture): string {
  return fixture.homeId === league.playerClubId ? fixture.awayId : fixture.homeId;
}

function simulateAiGoals(homeId: string, awayId: string, seed: string): { homeGoals: number; awayGoals: number } {
  const rng = seededRng(seed);
  const diff = getLeagueClubRating(homeId) - getLeagueClubRating(awayId);
  const pick = (expected: number) => {
    // Rough Poisson-ish draw around the expected goals.
    const r = rng();
    const base = Math.max(0, Math.min(4, Math.round(expected + (r - 0.5) * 2.2)));
    return rng() < 0.08 ? base + 1 : base;
  };
  return {
    homeGoals: pick(1.35 + diff * 0.09),
    awayGoals: pick(1.05 - diff * 0.09),
  };
}

export interface LeagueResultOutcome {
  league: LeagueState;
  applied: boolean;
  round: number | null;
  seasonFinished: boolean;
  outcome: LeagueSeasonOutcome;
  bonusCoins: number;
  position: number | null;
}

/**
 * Records the player's league result, simulates the rest of that round in
 * both divisions, and closes the season (promotion/relegation + bonus)
 * after round 7. Re-applying an already-played fixture is a no-op.
 */
export function applyLeagueResult(
  league: LeagueState,
  fixtureId: string,
  playerGoals: number,
  opponentGoals: number,
): LeagueResultOutcome {
  const target = league.fixtures.find((f) => f.id === fixtureId && f.isPlayerMatch);
  if (!target || target.played || league.finished) {
    return { league, applied: false, round: null, seasonFinished: false, outcome: null, bonusCoins: 0, position: null };
  }
  const playerIsHome = target.homeId === league.playerClubId;
  const fixtures = league.fixtures.map((f) => {
    if (f.id === fixtureId) {
      return {
        ...f,
        played: true,
        homeGoals: playerIsHome ? playerGoals : opponentGoals,
        awayGoals: playerIsHome ? opponentGoals : playerGoals,
      };
    }
    if (f.round === target.round && !f.played) {
      const sim = simulateAiGoals(f.homeId, f.awayId, f.id);
      return { ...f, played: true, ...sim };
    }
    return f;
  });

  let next: LeagueState = { ...league, fixtures };
  const seasonFinished = fixtures.every((f) => f.played);
  let outcome: LeagueSeasonOutcome = null;
  let bonusCoins = 0;
  let position: number | null = null;

  const standings = computeStandings(next, next.division);
  position = standings.findIndex((r) => r.clubId === next.playerClubId) + 1;

  if (seasonFinished) {
    if (next.division === 1 && position === 1) { outcome = 'champion'; bonusCoins = 500; }
    else if (next.division === 2 && position <= 2) { outcome = 'promoted'; bonusCoins = 300; }
    else if (next.division === 1 && position >= 7) { outcome = 'relegated'; bonusCoins = 50; }
    else { outcome = 'stayed'; bonusCoins = 100; }
    next = { ...next, finished: true, lastOutcome: outcome, finalPosition: position };
  }

  return { league: next, applied: true, round: target.round, seasonFinished, outcome, bonusCoins, position };
}

/** Starts the next season: top 2 of division 2 swap with bottom 2 of division 1. */
export function startNextLeagueSeason(league: LeagueState): LeagueState {
  if (!league.finished) return league;
  const d1Table = computeStandings(league, 1);
  const d2Table = computeStandings(league, 2);
  const relegated = d1Table.slice(6).map((r) => r.clubId);
  const promoted = d2Table.slice(0, 2).map((r) => r.clubId);
  const nextD1 = [
    ...d1Table.slice(0, 6).map((r) => r.clubId),
    ...promoted,
  ];
  const nextD2 = [
    ...d2Table.slice(2).map((r) => r.clubId),
    ...relegated,
  ];
  const division: LeagueDivision = nextD1.includes(league.playerClubId) ? 1 : 2;
  return createLeagueState(league.playerClubId, division, league.season + 1, nextD1, nextD2);
}

/** Restarts the current season with a different player club (pre-season only). */
export function resetLeagueWithClub(league: LeagueState, playerClubId: string): LeagueState {
  const anyPlayed = league.fixtures.some((f) => f.played);
  if (anyPlayed || playerClubId === league.playerClubId) return league;
  return createLeagueState(playerClubId, league.division, league.season);
}

// ---------- Daily challenge ----------

const DAILY_KINDS: { kind: DailyChallengeKind; rewardCoins: number }[] = [
  { kind: 'win', rewardCoins: 120 },
  { kind: 'score2', rewardCoins: 100 },
  { kind: 'cleanSheetWin', rewardCoins: 180 },
  { kind: 'score3', rewardCoins: 160 },
  { kind: 'drawOrWin', rewardCoins: 80 },
];

export function createDailyChallenge(dateKey: string, playerClubId: string): DailyChallengeState {
  const h = hashString(`daily:${dateKey}`);
  const def = DAILY_KINDS[h % DAILY_KINDS.length];
  const opponents = CLUBS.filter((c) => c.id !== playerClubId);
  const opponent = opponents[Math.floor(h / 7) % opponents.length];
  const difficulties: DifficultyLevel[] = ['easy', 'medium', 'medium', 'hard'];
  return {
    dateKey,
    kind: def.kind,
    opponentId: opponent.id,
    difficulty: difficulties[Math.floor(h / 13) % difficulties.length],
    rewardCoins: def.rewardCoins,
    completed: false,
    rewardClaimed: false,
  };
}

/** Returns today's challenge, regenerating when the calendar day rolls over. */
export function ensureDailyChallenge(
  current: DailyChallengeState | null | undefined,
  playerClubId: string,
  now: Date = new Date(),
): DailyChallengeState {
  const today = localDateKey(now);
  if (
    current &&
    current.dateKey === today &&
    typeof current.rewardCoins === 'number' &&
    CLUBS.some((c) => c.id === current.opponentId)
  ) {
    return {
      ...current,
      completed: Boolean(current.completed),
      rewardClaimed: Boolean(current.rewardClaimed),
    };
  }
  return createDailyChallenge(today, playerClubId);
}

export function isDailyChallengeMet(
  kind: DailyChallengeKind,
  playerGoals: number,
  opponentGoals: number,
): boolean {
  switch (kind) {
    case 'win': return playerGoals > opponentGoals;
    case 'score2': return playerGoals >= 2;
    case 'score3': return playerGoals >= 3;
    case 'cleanSheetWin': return playerGoals > opponentGoals && opponentGoals === 0;
    case 'drawOrWin': return playerGoals >= opponentGoals;
  }
}

// ---------- Weekly missions ----------

export interface WeeklyMissionDef {
  id: string;
  target: number;
  rewardCoins: number;
}

export const WEEKLY_MISSIONS: WeeklyMissionDef[] = [
  { id: 'play3', target: 3, rewardCoins: 90 },
  { id: 'win2', target: 2, rewardCoins: 140 },
  { id: 'score5', target: 5, rewardCoins: 120 },
  { id: 'cleanSheet1', target: 1, rewardCoins: 100 },
];

export function createWeeklyMissions(now: Date = new Date()): WeeklyMissionsState {
  const progress: Record<string, number> = {};
  const claimed: Record<string, boolean> = {};
  for (const m of WEEKLY_MISSIONS) {
    progress[m.id] = 0;
    claimed[m.id] = false;
  }
  return { weekKey: localWeekKey(now), progress, claimed };
}

export function ensureWeeklyMissions(
  current: WeeklyMissionsState | null | undefined,
  now: Date = new Date(),
): WeeklyMissionsState {
  const week = localWeekKey(now);
  if (current && current.weekKey === week && current.progress && current.claimed) {
    const progress: Record<string, number> = {};
    const claimed: Record<string, boolean> = {};
    for (const m of WEEKLY_MISSIONS) {
      const p = current.progress[m.id];
      progress[m.id] = typeof p === 'number' && p > 0 ? Math.min(p, m.target) : 0;
      claimed[m.id] = Boolean(current.claimed[m.id]);
    }
    return { weekKey: week, progress, claimed };
  }
  return createWeeklyMissions(now);
}

/** Adds one completed match to this week's mission progress. */
export function advanceWeeklyMissions(
  current: WeeklyMissionsState,
  result: 'win' | 'draw' | 'loss',
  playerGoals: number,
  opponentGoals: number,
  now: Date = new Date(),
): WeeklyMissionsState {
  const state = ensureWeeklyMissions(current, now);
  const bump = (id: string, by: number) => {
    const def = WEEKLY_MISSIONS.find((m) => m.id === id);
    if (!def || by <= 0) return;
    state.progress[id] = Math.min(def.target, (state.progress[id] || 0) + by);
  };
  bump('play3', 1);
  if (result === 'win') bump('win2', 1);
  bump('score5', playerGoals);
  if (opponentGoals === 0) bump('cleanSheet1', 1);
  return state;
}

/** Claims a finished mission's coins exactly once. */
export function claimWeeklyMission(
  current: WeeklyMissionsState,
  missionId: string,
  now: Date = new Date(),
): { state: WeeklyMissionsState; coins: number } {
  const state = ensureWeeklyMissions(current, now);
  const def = WEEKLY_MISSIONS.find((m) => m.id === missionId);
  if (!def || state.claimed[missionId] || (state.progress[missionId] || 0) < def.target) {
    return { state, coins: 0 };
  }
  return {
    state: { ...state, claimed: { ...state.claimed, [missionId]: true } },
    coins: def.rewardCoins,
  };
}
