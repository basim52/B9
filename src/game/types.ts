export type Language = 'ar' | 'en';

export type TeamSide = 'home' | 'away';

export type PlayerRole = 'GK' | 'LB' | 'RB' | 'CM' | 'CAM' | 'LW' | 'ST';

export type CameraMode = 'broadcast' | 'action' | 'tactical' | 'behind';

export type StadiumLighting = 'night' | 'sunset' | 'day';

export type DifficultyLevel = 'easy' | 'medium' | 'hard';

export type MatchPhase =
  | 'menu'
  | 'kickoff'
  | 'playing'
  | 'goal_celebration'
  | 'throw_in'
  | 'corner_kick'
  | 'goal_kick'
  | 'free_kick'
  | 'penalty_kick'
  | 'offside'
  | 'halftime'
  | 'fulltime';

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
  roster: {
    name: string;
    nameEn: string;
    number: number;
    role: PlayerRole;
    speed: number;
    shooting: number;
    passing: number;
  }[];
}

export interface MatchEvent {
  id: string;
  minute: number;
  team: TeamSide;
  type: 'goal' | 'yellow_card' | 'red_card' | 'offside' | 'penalty' | 'foul' | 'corner' | 'save';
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
}

export interface CareerMatchRecord {
  id: string;
  date: string;
  homeName: string;
  awayName: string;
  homeGoals: number;
  awayGoals: number;
  result: 'win' | 'draw' | 'loss';
  difficulty: DifficultyLevel;
}

export interface CareerProfile {
  language: Language;
  commentatorEnabled: boolean;
  managerName: string;
  selectedClubId: string;
  preferredHalfMinutes: 2 | 3 | 5;
  difficulty: DifficultyLevel;
  matchesPlayed: number;
  wins: number;
  draws: number;
  losses: number;
  goalsFor: number;
  goalsAgainst: number;
  cleanSheets: number;
  trophies: number;
  history: CareerMatchRecord[];
}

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
