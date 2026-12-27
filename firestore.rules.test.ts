/**
 * Declarative security rules invariant test cases for Champions Pitch 3D.
 * Mirrors the Eight Pillars verification matrix in security_spec.md.
 */
export interface SecurityTestCase {
  name: string;
  collection: 'users' | 'leaderboard' | 'unknown';
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  authUid: string | null;
  emailVerified: boolean;
  docId: string;
  expected: 'ALLOW' | 'DENY';
}

export const SECURITY_TEST_MATRIX: SecurityTestCase[] = [
  {
    name: 'Owner reads own private career profile',
    collection: 'users',
    operation: 'get',
    authUid: 'user_alice',
    emailVerified: true,
    docId: 'user_alice',
    expected: 'ALLOW',
  },
  {
    name: 'Cross-tenant read of another user career profile is denied',
    collection: 'users',
    operation: 'get',
    authUid: 'user_alice',
    emailVerified: true,
    docId: 'user_bob',
    expected: 'DENY',
  },
  {
    name: 'Listing private users collection is always denied',
    collection: 'users',
    operation: 'list',
    authUid: 'user_alice',
    emailVerified: true,
    docId: 'user_alice',
    expected: 'DENY',
  },
  {
    name: 'Verified owner creates valid leaderboard entry',
    collection: 'leaderboard',
    operation: 'create',
    authUid: 'user_alice',
    emailVerified: true,
    docId: 'user_alice',
    expected: 'ALLOW',
  },
  {
    name: 'Cross-tenant write to leaderboard is denied',
    collection: 'leaderboard',
    operation: 'update',
    authUid: 'user_alice',
    emailVerified: true,
    docId: 'user_bob',
    expected: 'DENY',
  },
  {
    name: 'Unverified user cannot write leaderboard',
    collection: 'leaderboard',
    operation: 'create',
    authUid: 'user_unverified',
    emailVerified: false,
    docId: 'user_unverified',
    expected: 'DENY',
  },
  {
    name: 'Unknown collection access is denied by catch-all rule',
    collection: 'unknown',
    operation: 'get',
    authUid: 'user_alice',
    emailVerified: true,
    docId: 'secret',
    expected: 'DENY',
  },
];
