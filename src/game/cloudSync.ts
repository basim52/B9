import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import { getClubName } from './i18n';
import {
  buildEffectiveHomeClub,
  CareerProfile,
  CLUBS,
  LeaderboardEntry,
} from './types';

function clampInt(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(Number.isFinite(n) ? n : 0)));
}

function sanitizeHex(color: string): string {
  return /^#[0-9a-fA-F]{6}$/.test(color) ? color : '#1d4ed8';
}

export function computeLeaderboardPoints(profile: CareerProfile): number {
  return clampInt(
    profile.trophies * 120 + profile.wins * 15 + profile.draws * 5 + profile.goalsFor * 2,
    0,
    5000000,
  );
}

/**
 * Loads the authenticated user's cloud career profile from `users/{uid}`.
 * Merges safely with local defaults if cloud record is newer or richer.
 */
export async function loadCloudCareerProfile(
  uid: string,
  localFallback: CareerProfile,
): Promise<CareerProfile | null> {
  const path = `users/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    const data = snap.data();

    let customClub = localFallback.customClub;
    if (typeof data.customClubJson === 'string' && data.customClubJson.length > 0) {
      try {
        customClub = { ...localFallback.customClub, ...JSON.parse(data.customClubJson) };
      } catch {
        // Ignore malformed JSON
      }
    }

    let history = localFallback.history;
    if (typeof data.historyJson === 'string' && data.historyJson.length > 0) {
      try {
        const parsed = JSON.parse(data.historyJson);
        if (Array.isArray(parsed)) history = parsed.slice(0, 12);
      } catch {
        // Ignore malformed JSON
      }
    }

    return {
      ...localFallback,
      managerName:
        typeof data.managerName === 'string' && data.managerName.trim()
          ? data.managerName
          : localFallback.managerName,
      language: data.language === 'en' ? 'en' : 'ar',
      selectedClubId:
        typeof data.selectedClubId === 'string'
          ? data.selectedClubId
          : localFallback.selectedClubId,
      preferredHalfMinutes:
        data.preferredHalfMinutes === 2 || data.preferredHalfMinutes === 5
          ? data.preferredHalfMinutes
          : 3,
      difficulty:
        data.difficulty === 'easy' || data.difficulty === 'hard' ? data.difficulty : 'medium',
      matchesPlayed: clampInt(data.matchesPlayed ?? 0, 0, 100000),
      wins: clampInt(data.wins ?? 0, 0, 100000),
      draws: clampInt(data.draws ?? 0, 0, 100000),
      losses: clampInt(data.losses ?? 0, 0, 100000),
      goalsFor: clampInt(data.goalsFor ?? 0, 0, 500000),
      goalsAgainst: clampInt(data.goalsAgainst ?? 0, 0, 500000),
      cleanSheets: clampInt(data.cleanSheets ?? 0, 0, 100000),
      trophies: clampInt(data.trophies ?? 0, 0, 10000),
      coins: clampInt(data.coins ?? 150, 0, 10000000),
      upgrades: {
        speedLevel: clampInt(data.speedLevel ?? 0, 0, 5),
        shootingLevel: clampInt(data.shootingLevel ?? 0, 0, 5),
        passingLevel: clampInt(data.passingLevel ?? 0, 0, 5),
      },
      customClub,
      history,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

/**
 * Syncs both the private career profile (`users/{uid}`) and the non-PII public ranking (`leaderboard/{uid}`).
 */
export async function syncCareerToCloud(profile: CareerProfile): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return;

  const uid = user.uid;
  const safeManagerName = (profile.managerName || user.displayName || 'Manager')
    .trim()
    .slice(0, 40) || 'Manager';

  const baseClub = CLUBS.find((c) => c.id === profile.selectedClubId) || CLUBS[0];
  const effectiveClub = buildEffectiveHomeClub(baseClub, profile.customClub, profile.upgrades);
  const clubName = getClubName(effectiveClub, profile.language).slice(0, 40);
  const clubColor = sanitizeHex(effectiveClub.primaryColor);

  const customClubJson = JSON.stringify(profile.customClub).slice(0, 1950);
  const historyJson = JSON.stringify(profile.history.slice(0, 10)).slice(0, 7900);

  const userPath = `users/${uid}`;
  try {
    await setDoc(doc(db, 'users', uid), {
      uid,
      managerName: safeManagerName,
      language: profile.language,
      selectedClubId: profile.selectedClubId.slice(0, 40),
      preferredHalfMinutes: profile.preferredHalfMinutes,
      difficulty: profile.difficulty,
      matchesPlayed: clampInt(profile.matchesPlayed, 0, 100000),
      wins: clampInt(profile.wins, 0, 100000),
      draws: clampInt(profile.draws, 0, 100000),
      losses: clampInt(profile.losses, 0, 100000),
      goalsFor: clampInt(profile.goalsFor, 0, 500000),
      goalsAgainst: clampInt(profile.goalsAgainst, 0, 500000),
      cleanSheets: clampInt(profile.cleanSheets, 0, 100000),
      trophies: clampInt(profile.trophies, 0, 10000),
      coins: clampInt(profile.coins, 0, 10000000),
      speedLevel: clampInt(profile.upgrades.speedLevel, 0, 5),
      shootingLevel: clampInt(profile.upgrades.shootingLevel, 0, 5),
      passingLevel: clampInt(profile.upgrades.passingLevel, 0, 5),
      customClubJson,
      historyJson,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }

  const lbPath = `leaderboard/${uid}`;
  try {
    await setDoc(doc(db, 'leaderboard', uid), {
      uid,
      managerName: safeManagerName,
      clubName,
      clubColor,
      matchesPlayed: clampInt(profile.matchesPlayed, 0, 100000),
      wins: clampInt(profile.wins, 0, 100000),
      trophies: clampInt(profile.trophies, 0, 10000),
      goalsFor: clampInt(profile.goalsFor, 0, 500000),
      points: computeLeaderboardPoints(profile),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, lbPath);
  }
}

/**
 * Fetches top 25 managers globally from `leaderboard` (bounded query matching security rules).
 */
export async function fetchGlobalLeaderboard(): Promise<LeaderboardEntry[]> {
  const path = 'leaderboard';
  try {
    const q = query(
      collection(db, 'leaderboard'),
      orderBy('points', 'desc'),
      limit(25),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        uid: String(data.uid || d.id),
        managerName: String(data.managerName || 'Manager'),
        clubName: String(data.clubName || 'Champions FC'),
        clubColor: sanitizeHex(String(data.clubColor || '#1d4ed8')),
        matchesPlayed: Number(data.matchesPlayed || 0),
        wins: Number(data.wins || 0),
        trophies: Number(data.trophies || 0),
        goalsFor: Number(data.goalsFor || 0),
        points: Number(data.points || 0),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}
