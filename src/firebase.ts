import { initializeApp, getApps } from 'firebase/app';
import { getAuth, GoogleAuthProvider, FacebookAuthProvider } from 'firebase/auth';
import {
  disableNetwork,
  doc,
  enableNetwork,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  memoryLocalCache,
  persistentLocalCache,
  persistentMultipleTabManager,
  setLogLevel,
  type Firestore,
  type FirestoreSettings,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

try {
  setLogLevel('silent');
} catch {
  // ignore if SDK log level cannot be set
}

const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);

// Pass firestoreDatabaseId when configured for a named Firestore Enterprise DB
const configuredDatabaseId = (firebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId;

function createFirestoreClient(): Firestore {
  const baseSettings: FirestoreSettings = {
    ignoreUndefinedProperties: true,
    ...(typeof window !== 'undefined' ? { experimentalAutoDetectLongPolling: true } : {}),
  };
  if (typeof window !== 'undefined') {
    try {
      return initializeFirestore(
        app,
        {
          ...baseSettings,
          localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
        },
        configuredDatabaseId || undefined
      );
    } catch {
      // Fallback to memory cache if IndexedDB is blocked in private mode
    }
  }
  try {
    return initializeFirestore(
      app,
      { ...baseSettings, localCache: memoryLocalCache() },
      configuredDatabaseId || undefined
    );
  } catch {
    return configuredDatabaseId ? getFirestore(app, configuredDatabaseId) : getFirestore(app);
  }
}

export const db = createFirestoreClient();
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });
export const facebookProvider = new FacebookAuthProvider();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function isFirestoreQuotaOrOfflineError(error: unknown): boolean {
  const errMsg = (error instanceof Error ? error.message : String(error || '')).toLowerCase();
  const errCode = String((error as any)?.code || '').toLowerCase();
  return (
    errCode.includes('resource-exhausted') ||
    errCode.includes('unavailable') ||
    errMsg.includes('quota') ||
    errMsg.includes('resource-exhausted') ||
    errMsg.includes('resource_exhausted') ||
    errMsg.includes('exceeded') ||
    errMsg.includes('unavailable') ||
    errMsg.includes('client is offline') ||
    errMsg.includes('failed to fetch')
  );
}

let connectionTested = false;
let connectionHealthy = false;
let networkDisabledByFallback = false;
let lastFailureReason: 'quota' | 'unavailable' | 'offline' | null = null;
let lastFailureAtMs = 0;
let inFlightConnectionTest: Promise<boolean> | null = null;

const QUOTA_RETRY_COOLDOWN_MS = 2 * 60 * 1000;
const UNAVAILABLE_RETRY_COOLDOWN_MS = 10 * 1000;
const QUOTA_SESSION_KEY = 'pr_firestore_quota_cooldown_until';

function readSessionQuotaCooldownUntil(): number {
  try {
    if (typeof sessionStorage === 'undefined') return 0;
    const val = Number(sessionStorage.getItem(QUOTA_SESSION_KEY) || '0');
    return Number.isFinite(val) ? val : 0;
  } catch {
    return 0;
  }
}

export function isFirestoreQuotaCooldownActive(): boolean {
  return readSessionQuotaCooldownUntil() > Date.now();
}

export function markFirestoreOffline(reason: 'quota' | 'unavailable' | 'offline' = 'unavailable'): void {
  connectionTested = true;
  connectionHealthy = false;
  lastFailureReason = reason;
  lastFailureAtMs = Date.now();
  if (reason === 'quota') {
    try {
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.setItem(QUOTA_SESSION_KEY, String(Date.now() + QUOTA_RETRY_COOLDOWN_MS));
      }
    } catch {
      // ignore storage unavailability
    }
    if (!networkDisabledByFallback) {
      networkDisabledByFallback = true;
      void disableNetwork(db).catch(() => {});
    }
  }
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errMsg = error instanceof Error ? error.message : String(error);
  const errLower = errMsg.toLowerCase();
  const errCode = String((error as any)?.code || '').toLowerCase();
  if (isFirestoreQuotaOrOfflineError(error)) {
    const isQuota =
      errCode.includes('resource-exhausted') ||
      errLower.includes('quota') ||
      errLower.includes('resource-exhausted') ||
      errLower.includes('resource_exhausted') ||
      errLower.includes('exceeded');
    markFirestoreOffline(isQuota ? 'quota' : 'unavailable');
    console.warn('Firestore temporarily unavailable or quota exceeded. Falling back gracefully.', {
      operationType,
      path,
      error: errMsg,
    });
    return undefined as never;
  }

  const errInfo: FirestoreErrorInfo = {
    error: errMsg,
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testFirestoreConnection(forceRetry = false): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    markFirestoreOffline('offline');
    return false;
  }
  const quotaUntil = readSessionQuotaCooldownUntil();
  if (!forceRetry && quotaUntil > Date.now()) {
    markFirestoreOffline('quota');
    return false;
  }
  if (!forceRetry && connectionTested) {
    return connectionHealthy;
  }
  if (forceRetry && !connectionHealthy && lastFailureAtMs > 0 && lastFailureReason !== 'offline') {
    const elapsed = Date.now() - lastFailureAtMs;
    const cooldown = lastFailureReason === 'quota' ? QUOTA_RETRY_COOLDOWN_MS : UNAVAILABLE_RETRY_COOLDOWN_MS;
    if (elapsed < cooldown) {
      return false;
    }
  }
  if (inFlightConnectionTest) {
    return inFlightConnectionTest;
  }

  inFlightConnectionTest = (async () => {
    try {
      if (networkDisabledByFallback) {
        networkDisabledByFallback = false;
        await enableNetwork(db).catch(() => {});
      }
      await Promise.race([
        getDocFromServer(doc(db, 'test', 'connection')),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('firestore connection probe timeout (unavailable)')), 5500)
        ),
      ]);
      connectionTested = true;
      connectionHealthy = true;
      lastFailureReason = null;
      lastFailureAtMs = 0;
      try {
        if (typeof sessionStorage !== 'undefined') sessionStorage.removeItem(QUOTA_SESSION_KEY);
      } catch {}
      return true;
    } catch (err: unknown) {
      connectionTested = true;
      const msg = err instanceof Error ? err.message.toLowerCase() : String(err || '').toLowerCase();
      const code = String((err as any)?.code || '').toLowerCase();
      if (
        code.includes('resource-exhausted') ||
        msg.includes('quota') ||
        msg.includes('resource-exhausted') ||
        msg.includes('resource_exhausted') ||
        msg.includes('exceeded')
      ) {
        console.warn(
          'Firestore free daily quota reached for this database. App will use backend/local fallback until quota resets or database is upgraded.'
        );
        markFirestoreOffline('quota');
        return false;
      }
      if (
        code.includes('unavailable') ||
        msg.includes('client is offline') ||
        msg.includes('unavailable') ||
        msg.includes('failed to fetch')
      ) {
        console.warn('Firestore backend currently unreachable; continuing in resilient fallback mode.');
        markFirestoreOffline('unavailable');
        return false;
      }
      // Permission-denied on test/connection still confirms Firestore server is reachable and has quota
      connectionHealthy = true;
      lastFailureReason = null;
      lastFailureAtMs = 0;
      return true;
    } finally {
      inFlightConnectionTest = null;
    }
  })();

  return inFlightConnectionTest;
}

if (typeof navigator === 'undefined' || navigator.onLine) {
  void testFirestoreConnection();
}
