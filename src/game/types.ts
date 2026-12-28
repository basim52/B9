export type Language = 'ar' | 'en';

export type TeamSide = 'home' | 'away';

export type PlayerRole = 'GK' | 'LB' | 'RB' | 'CM' | 'CAM' | 'LW' | 'ST';

export type CameraMode = 'broadcast' | 'action' | 'tactical' | 'behind';

export type StadiumLighting = 'night' | 'sunset' | 'day';

export type StadiumTheme = 'european' | 'desert' | 'classic' | 'coastal' | 'alpine';

export type WeatherType = 'clear' | 'rain' | 'fog' | 'snow';

/** All selectable stadium themes / weathers (UI order + save validation). */
export const STADIUM_THEMES: readonly StadiumTheme[] = [
  'european',
  'desert',
  'classic',
  'coastal',
  'alpine',
];
export const WEATHER_TYPES: readonly WeatherType[] = ['clear', 'rain', 'fog', 'snow'];

export type TacticMode = 'attacking' | 'balanced' | 'defensive';

/**
 * Team formation for 7v7 (GK + 6 outfielders). The digits are the
 * outfield lines from defence to attack and always sum to 6:
 * e.g. '2-3-1' = 2 defenders, 3 midfielders, 1 striker.
 */
export type FormationId = '2-2-2' | '2-3-1' | '3-2-1' | '2-1-3';

export interface FormationDef {
  id: FormationId;
  name: string;
  nameEn: string;
  desc: string;
  descEn: string;
}

/** All selectable formations, in UI order. */
export const FORMATIONS: readonly FormationDef[] = [
  {
    id: '2-2-2',
    name: 'متوازنة',
    nameEn: 'Balanced',
    desc: 'توازن بين الدفاع والهجوم، مناسبة لكل المباريات',
    descEn: 'Even split between defence and attack, suits any match',
  },
  {
    id: '2-3-1',
    name: 'سيطرة وسط',
    nameEn: 'Midfield Control',
    desc: 'ثلاثة في الوسط للاستحواذ وبناء اللعب بهدوء',
    descEn: 'Three in midfield to keep the ball and build patiently',
  },
  {
    id: '3-2-1',
    name: 'دفاعية',
    nameEn: 'Defensive',
    desc: 'ثلاثة مدافعين لحماية المرمى واللعب على المرتدات',
    descEn: 'Three defenders to protect the goal and counter-attack',
  },
  {
    id: '2-1-3',
    name: 'هجومية',
    nameEn: 'Attacking',
    desc: 'ثلاثة مهاجمين لضغط عالٍ وفرص أكثر أمام المرمى',
    descEn: 'Three forwards for a high press and more chances',
  },
];

export const DEFAULT_FORMATION: FormationId = '2-2-2';

export function isFormationId(value: unknown): value is FormationId {
  return FORMATIONS.some((f) => f.id === value);
}

export type DifficultyLevel = 'easy' | 'medium' | 'hard';

export type MatchPhase =
  | 'menu'
  | 'kickoff'
  | 'playing'
  | 'goal_celebration'
  | 'goal_replay'
  | 'throw_in'
  | 'corner_kick'
  | 'goal_kick'
  | 'free_kick'
  | 'penalty_kick'
  | 'penalty_shootout'
  | 'offside'
  | 'halftime'
  | 'fulltime';

export interface RosterMember {
  name: string;
  nameEn: string;
  number: number;
  role: PlayerRole;
  speed: number;
  shooting: number;
  passing: number;
  /**
   * Derived special skill + current star level. Not stored on the base
   * CLUBS data: buildEffectiveHomeClub stamps them onto the effective
   * roster (see deriveSpecialSkill / getPlayerStars below), so any UI or
   * engine code reading an effective club can display/use them directly.
   */
  skill?: SpecialSkill;
  stars?: number;
}

export interface BenchMember extends RosterMember {
  used?: boolean;
}

export interface ClubKit {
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
  socksColor: string;
  gkColor: string;
  accentHex: string;
  rating: number;
  roster: RosterMember[];
  bench?: RosterMember[];
}

export interface CustomClubConfig {
  enabled: boolean;
  name: string;
  nameEn: string;
  shortName: string;
  shortNameEn: string;
  primaryColor: string;
  secondaryColor: string;
  shortsColor: string;
  accentHex: string;
  emblem: 'crown' | 'flame' | 'star' | 'shield' | 'bolt';
}

export interface PlayerUpgrades {
  speedLevel: number; // 0..5
  shootingLevel: number; // 0..5
  passingLevel: number; // 0..5
}

export const UPGRADE_COSTS = [120, 220, 350, 520, 750] as const;

// ===================== PLAYER STARS & SPECIAL SKILLS =====================

/**
 * Every roster player has one special skill, derived deterministically
 * from his role + strongest attribute (never stored, so it can never go
 * stale when CLUBS data changes), and a star level (1..5) the manager
 * raises with coins. Only stars ABOVE the player's derived base level
 * add attribute bonuses, so existing saves get no free power — the
 * bonus is exactly what was paid for. Bonuses are applied for real in
 * buildEffectiveHomeClub, on top of the team-wide PlayerUpgrades.
 */
export type SpecialSkill =
  | 'speedster' // سرعة — flying winger / overlapping full-back
  | 'sniper' // قناص — finisher
  | 'playmaker' // صانع — creator
  | 'wall' // جدار — defensive rock
  | 'guardian' // سدّ — goalkeeper
  | 'engine'; // محرك — all-round midfielder

export interface SpecialSkillDef {
  id: SpecialSkill;
  name: string;
  nameEn: string;
  desc: string;
  descEn: string;
  /** Attribute points granted per star above the player's base level. */
  bonusPerStar: { speed: number; shooting: number; passing: number };
}

export const SPECIAL_SKILLS: Record<SpecialSkill, SpecialSkillDef> = {
  speedster: {
    id: 'speedster',
    name: 'سرعة',
    nameEn: 'Speedster',
    desc: 'انطلاقة خاطفة على الجناح',
    descEn: 'Lightning burst down the flank',
    bonusPerStar: { speed: 3, shooting: 0, passing: 1 },
  },
  sniper: {
    id: 'sniper',
    name: 'قناص',
    nameEn: 'Sniper',
    desc: 'إنهاء بارد أمام المرمى',
    descEn: 'Ice-cold finishing in the box',
    bonusPerStar: { speed: 1, shooting: 3, passing: 0 },
  },
  playmaker: {
    id: 'playmaker',
    name: 'صانع',
    nameEn: 'Playmaker',
    desc: 'يفتح الدفاع بتمريرة واحدة',
    descEn: 'Unlocks defences with one pass',
    bonusPerStar: { speed: 0, shooting: 1, passing: 3 },
  },
  wall: {
    id: 'wall',
    name: 'جدار',
    nameEn: 'Wall',
    desc: 'صلابة وتمركز لا يُخترق',
    descEn: 'Rock-solid positioning, hard to beat',
    bonusPerStar: { speed: 2, shooting: 0, passing: 2 },
  },
  guardian: {
    id: 'guardian',
    name: 'سدّ',
    nameEn: 'Guardian',
    desc: 'رد فعل وبناء لعب من الخلف',
    descEn: 'Sharp reactions, builds from the back',
    bonusPerStar: { speed: 1, shooting: 0, passing: 3 },
  },
  engine: {
    id: 'engine',
    name: 'محرك',
    nameEn: 'Engine',
    desc: 'لا يتوقف: يربط الخطوط كلها',
    descEn: 'Never stops: links every line',
    bonusPerStar: { speed: 1, shooting: 1, passing: 2 },
  },
};

/** Derives a player's special skill from role + strongest attribute. */
export function deriveSpecialSkill(member: RosterMember): SpecialSkill {
  const { role, speed, shooting, passing } = member;
  switch (role) {
    case 'GK':
      return 'guardian';
    case 'LB':
    case 'RB':
      return speed >= 86 ? 'speedster' : 'wall';
    case 'ST':
      return 'sniper';
    case 'LW':
      return speed >= shooting ? 'speedster' : 'sniper';
    case 'CAM':
      return passing >= shooting ? 'playmaker' : 'sniper';
    case 'CM':
    default:
      // A clearly passing-dominant midfielder creates; a balanced one
      // is the engine.
      return passing >= speed + 6 && passing >= shooting + 6 ? 'playmaker' : 'engine';
  }
}

export const MAX_PLAYER_STARS = 5;

/**
 * Coin cost to raise a player TO the next star, indexed by his current
 * star level: STAR_UPGRADE_COSTS[1] buys star 2, ..., [4] buys star 5.
 * (Index 0 is unused — nobody starts below 1 star.)
 */
export const STAR_UPGRADE_COSTS = [0, 80, 160, 300, 500] as const;

/** Role-weighted overall, so a keeper is not judged on shooting. */
export function playerOverall(member: RosterMember): number {
  const { role, speed, shooting, passing } = member;
  if (role === 'GK') return (speed + passing * 2) / 3;
  if (role === 'LB' || role === 'RB') return (speed * 2 + passing + shooting) / 4;
  if (role === 'ST') return (shooting * 2 + speed + passing) / 4;
  return (speed + shooting + passing) / 3;
}

/** Free starting star level (1..3) derived from the player's overall. */
export function deriveBaseStars(member: RosterMember): number {
  const overall = playerOverall(member);
  if (overall >= 88) return 3;
  if (overall >= 84) return 2;
  return 1;
}

/**
 * Persisted star levels, keyed by playerStarKey(). Only players the
 * manager actually upgraded need an entry; a missing key means the
 * derived base level. Keying by club + number + name keeps the shared
 * bench templates distinct per club and survives club switches.
 */
export type PlayerStarLevels = Record<string, number>;

export function playerStarKey(clubId: string, member: RosterMember): string {
  return `${clubId}:${member.number}:${member.nameEn}`;
}

export function clampStars(value: unknown, fallback: number): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : fallback;
  return Math.max(1, Math.min(MAX_PLAYER_STARS, n));
}

/** Current star level: stored upgrade if present, else derived base. */
export function getPlayerStars(
  starLevels: PlayerStarLevels | undefined,
  clubId: string,
  member: RosterMember,
): number {
  const base = deriveBaseStars(member);
  const stored = starLevels?.[playerStarKey(clubId, member)];
  // A stored level below base (e.g. CLUBS data buffed later) never
  // takes stars away from the player.
  return Math.max(base, clampStars(stored, base));
}

/** Coin cost of the next star, or null when already at MAX_PLAYER_STARS. */
export function nextStarCost(currentStars: number): number | null {
  if (currentStars >= MAX_PLAYER_STARS) return null;
  return STAR_UPGRADE_COSTS[clampStars(currentStars, 1)];
}

/**
 * Safe migration for persisted star levels: keeps only well-formed
 * `club:number:name` keys with integer levels clamped to 1..5, drops
 * anything else. Old saves without the field migrate to {} (everyone
 * at their derived base level) with no progress lost.
 */
export function sanitizePlayerStarLevels(raw: unknown): PlayerStarLevels {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: PlayerStarLevels = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (key.length > 80 || !/^[^:]+:\d+:.+$/.test(key)) continue;
    if (typeof value !== 'number' || !Number.isFinite(value)) continue;
    out[key] = clampStars(value, 1);
  }
  return out;
}

export type TournamentRound =
  | 'round16'
  | 'quarter'
  | 'semi'
  | 'final'
  | 'champion'
  | 'eliminated';

export interface TournamentMatchSlot {
  id: string;
  homeId: string;
  awayId: string;
  homeGoals?: number;
  awayGoals?: number;
  penHome?: number;
  penAway?: number;
  winnerId?: string;
  isPlayerMatch?: boolean;
}

export interface TournamentState {
  active: boolean;
  playerClubId: string;
  round: TournamentRound;
  /**
   * Round-of-16 slots (16-club cup). Optional so saves from the old
   * 8-club cup (which start at the quarter-finals) load unchanged.
   */
  roundOf16?: TournamentMatchSlot[];
  quarterFinals: TournamentMatchSlot[];
  semiFinals: TournamentMatchSlot[];
  finalMatch: TournamentMatchSlot | null;
  championId: string | null;
}

export interface PenaltyShootoutState {
  active: boolean;
  round: number;
  turn: TeamSide;
  phase: 'aiming' | 'kicking' | 'result';
  homeHistory: ('goal' | 'miss')[];
  awayHistory: ('goal' | 'miss')[];
  homeScore: number;
  awayScore: number;
  finished: boolean;
  winner: TeamSide | null;
  lastOutcomeText: string | null;
}

export interface ActivePlayerSummary {
  id: string;
  name: string;
  nameEn: string;
  number: number;
  role: PlayerRole;
  stamina: number;
  sentOff: boolean;
}

export interface MatchEvent {
  id: string;
  minute: number;
  team: TeamSide;
  type: 'goal' | 'yellow_card' | 'red_card' | 'offside' | 'penalty' | 'foul' | 'corner' | 'save' | 'sub';
  playerName: string;
  description: string;
}

export interface TeamMatchStats {
  goals: number;
  shots: number;
  shotsOnTarget: number;
  possessionTicks: number;
  passesCompleted: number;
  corners: number;
  fouls: number;
  offsides: number;
  yellowCards: number;
  redCards: number;
  saves: number;
}

export interface RadarDot {
  id: string;
  x: number; // normalized -1..1
  z: number; // normalized -1..1
  team: TeamSide | 'ball' | 'ref';
  controlled?: boolean;
  sentOff?: boolean;
}

export interface GameHudSnapshot {
  language: Language;
  phase: MatchPhase;
  half: 1 | 2;
  matchMinutes: number;
  stoppageMinutes: number;
  isPaused: boolean;
  homeClub: ClubKit;
  awayClub: ClubKit;
  homeStats: TeamMatchStats;
  awayStats: TeamMatchStats;
  controlledPlayerName: string;
  controlledPlayerNumber: number;
  controlledPlayerStamina: number;
  shotPower: number; // 0..1
  skillCooldown: number; // 0..1 (0 = ready)
  tactic: TacticMode;
  formation: FormationId;
  weather: WeatherType;
  stadiumTheme: StadiumTheme;
  isReplay: boolean;
  isKnockout: boolean;
  subsRemaining: number;
  activeHomePlayers: ActivePlayerSummary[];
  homeBench: BenchMember[];
  shootout: PenaltyShootoutState | null;
  bannerTitle: string | null;
  bannerSubtitle: string | null;
  bannerAccent: 'emerald' | 'amber' | 'rose' | 'sky';
  commentaryText: string | null;
  setPieceTeam: TeamSide | null;
  events: MatchEvent[];
  radar: RadarDot[];
  cameraMode: CameraMode;
  lighting: StadiumLighting;
  crowdExcitement: number; // 0..1
  webglLost?: boolean;
}

export interface CareerMatchRecord {
  id: string;
  date: string;
  homeName: string;
  awayName: string;
  homeGoals: number;
  awayGoals: number;
  penScore?: string;
  result: 'win' | 'draw' | 'loss';
  difficulty: DifficultyLevel;
  coinsEarned?: number;
}

// ===================== SEASON LEAGUE (2 DIVISIONS × 8 CLUBS) =====================

export type LeagueDivision = 1 | 2;

export interface LeagueFixture {
  id: string;
  division: LeagueDivision;
  round: number; // 1..7 (single round-robin, 8 clubs)
  homeId: string;
  awayId: string;
  homeGoals?: number;
  awayGoals?: number;
  played: boolean;
  isPlayerMatch?: boolean;
}

export type LeagueSeasonOutcome =
  | 'champion'
  | 'promoted'
  | 'stayed'
  | 'relegated'
  | null;

export interface LeagueState {
  season: number;
  /** Division the player's club currently plays in. */
  division: LeagueDivision;
  playerClubId: string;
  division1Ids: string[]; // 8 club ids
  division2Ids: string[]; // 8 club ids
  fixtures: LeagueFixture[]; // both divisions, 7 rounds each
  finished: boolean;
  lastOutcome: LeagueSeasonOutcome;
  /** Final position (1..8) of the player's club once the season ends. */
  finalPosition: number | null;
}

export interface LeagueStandingRow {
  clubId: string;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  goalsFor: number;
  goalsAgainst: number;
  goalDiff: number;
  points: number;
}

// ===================== DAILY CHALLENGE & WEEKLY MISSIONS =====================

export type DailyChallengeKind = 'win' | 'score2' | 'cleanSheetWin' | 'score3' | 'drawOrWin';

export interface DailyChallengeState {
  /** Local calendar day, YYYY-MM-DD. A new day generates a fresh challenge. */
  dateKey: string;
  kind: DailyChallengeKind;
  opponentId: string;
  difficulty: DifficultyLevel;
  rewardCoins: number;
  completed: boolean;
  /** Reward is granted exactly once, when the challenge is first completed. */
  rewardClaimed: boolean;
}

export interface WeeklyMissionsState {
  /** Monday of the current week, YYYY-MM-DD. A new week resets progress. */
  weekKey: string;
  progress: Record<string, number>;
  claimed: Record<string, boolean>;
}

/** Why a match was started; lets results feed league / daily systems. */
export type MatchContext =
  | { kind: 'friendly' }
  | { kind: 'tournament' }
  | { kind: 'league'; fixtureId: string }
  | { kind: 'daily'; dateKey: string };

export interface MatchRewardSummary {
  coinsEarned: number;
  dailyRewardCoins: number;
  dailyCompleted: boolean;
  leagueRound: number | null;
  leagueSeasonFinished: boolean;
  leagueOutcome: LeagueSeasonOutcome;
  leagueBonusCoins: number;
  leaguePosition: number | null;
}

export interface CareerProfile {
  language: Language;
  commentatorEnabled: boolean;
  managerName: string;
  selectedClubId: string;
  preferredHalfMinutes: 2 | 3 | 5;
  difficulty: DifficultyLevel;
  preferredWeather: WeatherType;
  preferredStadium: StadiumTheme;
  matchesPlayed: number;
  wins: number;
  draws: number;
  losses: number;
  goalsFor: number;
  goalsAgainst: number;
  cleanSheets: number;
  trophies: number;
  coins: number;
  upgrades: PlayerUpgrades;
  /** Per-player star levels bought with coins (missing = derived base). */
  playerStars: PlayerStarLevels;
  customClub: CustomClubConfig;
  tournament: TournamentState | null;
  history: CareerMatchRecord[];
  /** Season league with promotion/relegation (added later; migrated safely). */
  league: LeagueState;
  dailyChallenge: DailyChallengeState;
  weeklyMissions: WeeklyMissionsState;
  /** Landing page is shown on first visit only; returning players skip it. */
  landingSeen: boolean;
}

export interface LeaderboardEntry {
  uid: string;
  managerName: string;
  clubName: string;
  clubColor: string;
  matchesPlayed: number;
  wins: number;
  trophies: number;
  goalsFor: number;
  points: number;
}

const DEFAULT_BENCH_TEMPLATES: RosterMember[] = [
  { name: 'تركي العمار', nameEn: 'Turki Al-Ammar', number: 14, role: 'ST', speed: 89, shooting: 86, passing: 80 },
  { name: 'خالد الغنام', nameEn: 'Khalid Al-Ghannam', number: 17, role: 'LW', speed: 91, shooting: 82, passing: 82 },
  { name: 'عبدالإله المالكي', nameEn: 'Abdulelah Al-Malki', number: 16, role: 'CM', speed: 83, shooting: 76, passing: 87 },
];

export const CLUBS: ClubKit[] = [
  {
    id: 'royal-falcons',
    name: 'الصقور الملكية',
    nameEn: 'Royal Falcons',
    shortName: 'صقر',
    shortNameEn: 'RFC',
    city: 'الرياض',
    cityEn: 'Riyadh',
    primaryColor: '#1d4ed8',
    secondaryColor: '#ffffff',
    shortsColor: '#1e3a8a',
    socksColor: '#1d4ed8',
    gkColor: '#f59e0b',
    accentHex: '#3b82f6',
    rating: 86,
    roster: [
      { name: 'وليد الدوسري', nameEn: 'Waleed Al-Dawsari', number: 1, role: 'GK', speed: 74, shooting: 45, passing: 78 },
      { name: 'سعود الحربي', nameEn: 'Saud Al-Harbi', number: 3, role: 'LB', speed: 84, shooting: 64, passing: 80 },
      { name: 'فيصل العتيبي', nameEn: 'Faisal Al-Otaibi', number: 4, role: 'RB', speed: 82, shooting: 62, passing: 79 },
      { name: 'سلمان الفرج', nameEn: 'Salman Al-Faraj', number: 8, role: 'CM', speed: 80, shooting: 78, passing: 89 },
      { name: 'سالم النجعي', nameEn: 'Salem Al-Najei', number: 10, role: 'CAM', speed: 87, shooting: 85, passing: 88 },
      { name: 'فهد المولد', nameEn: 'Fahad Al-Muwallad', number: 7, role: 'LW', speed: 91, shooting: 84, passing: 81 },
      { name: 'كريم القحطاني', nameEn: 'Karim Al-Qahtani', number: 9, role: 'ST', speed: 88, shooting: 91, passing: 79 },
    ],
    bench: DEFAULT_BENCH_TEMPLATES,
  },
  {
    id: 'desert-stars',
    name: 'نجوم الصحراء',
    nameEn: 'Desert Stars',
    shortName: 'نجم',
    shortNameEn: 'DSC',
    city: 'جدة',
    cityEn: 'Jeddah',
    primaryColor: '#d97706',
    secondaryColor: '#111827',
    shortsColor: '#111827',
    socksColor: '#d97706',
    gkColor: '#10b981',
    accentHex: '#f59e0b',
    rating: 85,
    roster: [
      { name: 'عمر البريكي', nameEn: 'Omar Al-Buraiki', number: 1, role: 'GK', speed: 72, shooting: 40, passing: 76 },
      { name: 'ماجد الزهراني', nameEn: 'Majed Al-Zahrani', number: 2, role: 'LB', speed: 83, shooting: 65, passing: 78 },
      { name: 'طارق الشهري', nameEn: 'Tariq Al-Shehri', number: 5, role: 'RB', speed: 80, shooting: 60, passing: 77 },
      { name: 'ناصر المالكي', nameEn: 'Nasser Al-Malki', number: 6, role: 'CM', speed: 82, shooting: 76, passing: 86 },
      { name: 'يوسف الحسن', nameEn: 'Yousef Al-Hassan', number: 10, role: 'CAM', speed: 86, shooting: 86, passing: 87 },
      { name: 'أحمد الغامدي', nameEn: 'Ahmed Al-Ghamdi', number: 11, role: 'LW', speed: 90, shooting: 83, passing: 80 },
      { name: 'رامي السبيعي', nameEn: 'Rami Al-Subaie', number: 9, role: 'ST', speed: 87, shooting: 90, passing: 78 },
    ],
    bench: DEFAULT_BENCH_TEMPLATES,
  },
  {
    id: 'med-champions',
    name: 'أبطال المتوسط',
    nameEn: 'Med Champions',
    shortName: 'بطل',
    shortNameEn: 'MED',
    city: 'القاهرة',
    cityEn: 'Cairo',
    primaryColor: '#dc2626',
    secondaryColor: '#f8fafc',
    shortsColor: '#f8fafc',
    socksColor: '#dc2626',
    gkColor: '#0284c7',
    accentHex: '#ef4444',
    rating: 87,
    roster: [
      { name: 'محمد الشناوي', nameEn: 'Mohamed El-Shenawy', number: 1, role: 'GK', speed: 75, shooting: 42, passing: 80 },
      { name: 'علي معلول', nameEn: 'Ali Maaloul', number: 21, role: 'LB', speed: 85, shooting: 72, passing: 85 },
      { name: 'أكرم توفيق', nameEn: 'Akram Tawfik', number: 4, role: 'RB', speed: 84, shooting: 68, passing: 79 },
      { name: 'مروان عطية', nameEn: 'Marwan Attia', number: 13, role: 'CM', speed: 83, shooting: 75, passing: 87 },
      { name: 'إمام عاشور', nameEn: 'Emam Ashour', number: 22, role: 'CAM', speed: 87, shooting: 87, passing: 86 },
      { name: 'حسين الشحات', nameEn: 'Hussein El-Shahat', number: 14, role: 'LW', speed: 89, shooting: 84, passing: 83 },
      { name: 'محمود كهربا', nameEn: 'Mahmoud Kahraba', number: 9, role: 'ST', speed: 88, shooting: 89, passing: 80 },
    ],
    bench: DEFAULT_BENCH_TEMPLATES,
  },
  {
    id: 'gulf-eagles',
    name: 'نسور الخليج',
    nameEn: 'Gulf Eagles',
    shortName: 'نسر',
    shortNameEn: 'GEC',
    city: 'الدوحة',
    cityEn: 'Doha',
    primaryColor: '#059669',
    secondaryColor: '#ecfdf5',
    shortsColor: '#064e3b',
    socksColor: '#059669',
    gkColor: '#7c3aed',
    accentHex: '#10b981',
    rating: 84,
    roster: [
      { name: 'مشعل برشم', nameEn: 'Meshaal Barsham', number: 1, role: 'GK', speed: 74, shooting: 44, passing: 77 },
      { name: 'همام الأمين', nameEn: 'Homam Ahmed', number: 3, role: 'LB', speed: 84, shooting: 65, passing: 79 },
      { name: 'بيدرو ميجيل', nameEn: 'Pedro Miguel', number: 2, role: 'RB', speed: 82, shooting: 66, passing: 78 },
      { name: 'حسن الهيدوس', nameEn: 'Hassan Al-Haydos', number: 10, role: 'CM', speed: 81, shooting: 80, passing: 88 },
      { name: 'أكرم عفيف', nameEn: 'Akram Afif', number: 11, role: 'CAM', speed: 91, shooting: 87, passing: 89 },
      { name: 'جاسم جابر', nameEn: 'Jassem Gaber', number: 7, role: 'LW', speed: 86, shooting: 79, passing: 81 },
      { name: 'المعز علي', nameEn: 'Almoez Ali', number: 19, role: 'ST', speed: 89, shooting: 90, passing: 79 },
    ],
    bench: DEFAULT_BENCH_TEMPLATES,
  },
  {
    id: 'atlas-lions',
    name: 'أسود الأطلس',
    nameEn: 'Atlas Lions',
    shortName: 'أسد',
    shortNameEn: 'ATL',
    city: 'الدار البيضاء',
    cityEn: 'Casablanca',
    primaryColor: '#991b1b',
    secondaryColor: '#16a34a',
    shortsColor: '#14532d',
    socksColor: '#991b1b',
    gkColor: '#eab308',
    accentHex: '#ef4444',
    rating: 87,
    roster: [
      { name: 'ياسين بونو', nameEn: 'Yassine Bounou', number: 1, role: 'GK', speed: 76, shooting: 40, passing: 81 },
      { name: 'نصير مزراوي', nameEn: 'Noussair Mazraoui', number: 3, role: 'LB', speed: 86, shooting: 68, passing: 84 },
      { name: 'أشرف حكيمي', nameEn: 'Achraf Hakimi', number: 2, role: 'RB', speed: 94, shooting: 77, passing: 84 },
      { name: 'سفيان أمرابط', nameEn: 'Sofyan Amrabat', number: 4, role: 'CM', speed: 83, shooting: 72, passing: 85 },
      { name: 'عز الدين أوناحي', nameEn: 'Azzedine Ounahi', number: 8, role: 'CAM', speed: 87, shooting: 82, passing: 88 },
      { name: 'حكيم زياش', nameEn: 'Hakim Ziyech', number: 7, role: 'LW', speed: 86, shooting: 87, passing: 90 },
      { name: 'يوسف النصيري', nameEn: 'Youssef En-Nesyri', number: 19, role: 'ST', speed: 89, shooting: 89, passing: 77 },
    ],
    bench: DEFAULT_BENCH_TEMPLATES,
  },
  {
    id: 'andalus-royal',
    name: 'ملوك الأندلس',
    nameEn: 'Andalus Royal',
    shortName: 'ملوك',
    shortNameEn: 'AND',
    city: 'مدريد',
    cityEn: 'Madrid',
    primaryColor: '#f8fafc',
    secondaryColor: '#eab308',
    shortsColor: '#e2e8f0',
    socksColor: '#f8fafc',
    gkColor: '#0284c7',
    accentHex: '#eab308',
    rating: 88,
    roster: [
      { name: 'دافيد سيلفا', nameEn: 'David Casillas', number: 1, role: 'GK', speed: 75, shooting: 45, passing: 82 },
      { name: 'كارلوس رويز', nameEn: 'Carlos Ruiz', number: 3, role: 'LB', speed: 87, shooting: 71, passing: 83 },
      { name: 'دانييل توريس', nameEn: 'Daniel Torres', number: 2, role: 'RB', speed: 86, shooting: 70, passing: 84 },
      { name: 'لوكا مارتين', nameEn: 'Luka Martin', number: 10, role: 'CM', speed: 84, shooting: 82, passing: 92 },
      { name: 'بيدرو فالديز', nameEn: 'Pedro Valdez', number: 8, role: 'CAM', speed: 88, shooting: 85, passing: 90 },
      { name: 'فينيسيو راموس', nameEn: 'Vinicio Ramos', number: 7, role: 'LW', speed: 94, shooting: 86, passing: 84 },
      { name: 'ماركو فيلا', nameEn: 'Marco Villa', number: 9, role: 'ST', speed: 90, shooting: 92, passing: 82 },
    ],
    bench: DEFAULT_BENCH_TEMPLATES,
  },
  {
    id: 'cedar-knights',
    name: 'فرسان الشمال',
    nameEn: 'Northern Knights',
    shortName: 'فرس',
    shortNameEn: 'NKN',
    city: 'ميلانو',
    cityEn: 'Milan',
    primaryColor: '#7c3aed',
    secondaryColor: '#f8fafc',
    shortsColor: '#1e1b4b',
    socksColor: '#7c3aed',
    gkColor: '#f97316',
    accentHex: '#8b5cf6',
    rating: 85,
    roster: [
      { name: 'ماركو بوفون', nameEn: 'Marco Donnar', number: 1, role: 'GK', speed: 74, shooting: 42, passing: 79 },
      { name: 'ثيو كوستا', nameEn: 'Theo Costa', number: 19, role: 'LB', speed: 91, shooting: 73, passing: 81 },
      { name: 'لوكا باريلا', nameEn: 'Luca Barella', number: 23, role: 'RB', speed: 85, shooting: 74, passing: 85 },
      { name: 'أندريا روسي', nameEn: 'Andrea Rossi', number: 6, role: 'CM', speed: 82, shooting: 78, passing: 88 },
      { name: 'نيكولو بيانكي', nameEn: 'Nicolo Bianchi', number: 10, role: 'CAM', speed: 86, shooting: 85, passing: 87 },
      { name: 'رافاييل سيلفا', nameEn: 'Rafael Silva', number: 11, role: 'LW', speed: 92, shooting: 84, passing: 82 },
      { name: 'لورينزو مارتيني', nameEn: 'Lorenzo Martini', number: 9, role: 'ST', speed: 88, shooting: 90, passing: 80 },
    ],
    bench: DEFAULT_BENCH_TEMPLATES,
  },
  {
    id: 'nile-pharaohs',
    name: 'نسور النيل',
    nameEn: 'Nile Eagles',
    shortName: 'نيل',
    shortNameEn: 'NIL',
    city: 'الإسكندرية',
    cityEn: 'Alexandria',
    primaryColor: '#0284c7',
    secondaryColor: '#ffffff',
    shortsColor: '#0c4a6e',
    socksColor: '#0284c7',
    gkColor: '#e11d48',
    accentHex: '#0ea5e9',
    rating: 84,
    roster: [
      { name: 'أحمد أبو جبل', nameEn: 'Ahmed Gabaski', number: 1, role: 'GK', speed: 73, shooting: 41, passing: 76 },
      { name: 'محمد حمدي', nameEn: 'Mohamed Hamdy', number: 3, role: 'LB', speed: 84, shooting: 64, passing: 79 },
      { name: 'عمر كمال', nameEn: 'Omar Kamal', number: 2, role: 'RB', speed: 85, shooting: 67, passing: 80 },
      { name: 'طارق حامد', nameEn: 'Tarek Hamed', number: 8, role: 'CM', speed: 81, shooting: 74, passing: 84 },
      { name: 'أحمد زيزو', nameEn: 'Ahmed Zizo', number: 25, role: 'CAM', speed: 89, shooting: 86, passing: 87 },
      { name: 'عمر مرموش', nameEn: 'Omar Marmoush', number: 7, role: 'LW', speed: 92, shooting: 86, passing: 82 },
      { name: 'مصطفى محمد', nameEn: 'Mostafa Mohamed', number: 9, role: 'ST', speed: 87, shooting: 89, passing: 78 },
    ],
    bench: DEFAULT_BENCH_TEMPLATES,
  },
];

export function createEmptyTeamStats(): TeamMatchStats {
  return {
    goals: 0,
    shots: 0,
    shotsOnTarget: 0,
    possessionTicks: 0,
    passesCompleted: 0,
    corners: 0,
    fouls: 0,
    offsides: 0,
    yellowCards: 0,
    redCards: 0,
    saves: 0,
  };
}

/**
 * Applies custom club branding, team-wide upgrade bonuses and per-player
 * star bonuses onto a base ClubKit. Each effective player is stamped
 * with his derived `skill` and current `stars`; stars above his derived
 * base level add his skill's bonusPerStar attributes (capped at 99),
 * and the squad's average extra stars lift the club rating slightly.
 * `playerStars` is optional so existing callers keep working unchanged
 * (everyone simply plays at base level).
 */
export function buildEffectiveHomeClub(
  baseClub: ClubKit,
  custom: CustomClubConfig,
  upgrades: PlayerUpgrades,
  playerStars?: PlayerStarLevels,
): ClubKit {
  const speedBonus = upgrades.speedLevel * 3;
  const shootBonus = upgrades.shootingLevel * 3;
  const passBonus = upgrades.passingLevel * 3;

  const boostMember = (m: RosterMember): RosterMember => {
    const skill = deriveSpecialSkill(m);
    const stars = getPlayerStars(playerStars, baseClub.id, m);
    const extraStars = Math.max(0, stars - deriveBaseStars(m));
    const per = SPECIAL_SKILLS[skill].bonusPerStar;
    return {
      ...m,
      skill,
      stars,
      speed: Math.min(99, m.speed + speedBonus + per.speed * extraStars),
      shooting: Math.min(99, m.shooting + shootBonus + per.shooting * extraStars),
      passing: Math.min(99, m.passing + passBonus + per.passing * extraStars),
    };
  };

  const boostedRoster = baseClub.roster.map(boostMember);
  const boostedBench = (baseClub.bench || DEFAULT_BENCH_TEMPLATES).map(boostMember);

  const avgExtraStars =
    baseClub.roster.reduce(
      (sum, m) => sum + Math.max(0, getPlayerStars(playerStars, baseClub.id, m) - deriveBaseStars(m)),
      0,
    ) / Math.max(1, baseClub.roster.length);
  const ratingBoost =
    Math.round((upgrades.speedLevel + upgrades.shootingLevel + upgrades.passingLevel) * 0.85) +
    Math.round(avgExtraStars * 0.5);

  if (!custom.enabled) {
    return {
      ...baseClub,
      rating: Math.min(99, baseClub.rating + ratingBoost),
      roster: boostedRoster,
      bench: boostedBench,
    };
  }

  return {
    ...baseClub,
    name: custom.name.trim() || baseClub.name,
    nameEn: custom.nameEn.trim() || baseClub.nameEn,
    shortName: custom.shortName.trim() || baseClub.shortName,
    shortNameEn: custom.shortNameEn.trim().toUpperCase().slice(0, 4) || baseClub.shortNameEn,
    primaryColor: custom.primaryColor,
    secondaryColor: custom.secondaryColor,
    shortsColor: custom.shortsColor,
    socksColor: custom.primaryColor,
    accentHex: custom.accentHex,
    rating: Math.min(99, baseClub.rating + ratingBoost),
    roster: boostedRoster,
    bench: boostedBench,
  };
}
