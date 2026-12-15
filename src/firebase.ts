import { initializeApp, getApps } from 'firebase/app';
import { getAuth, GoogleAuthProvider, FacebookAuthProvider } from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  type Firestore,
  type FirestoreSettings,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);

// Pass firestoreDatabaseId when configured for a named Firestore Enterprise DB
const configuredDatabaseId = (firebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId;

function createFirestoreClient(): Firestore {
  const settings: FirestoreSettings = {
    ignoreUndefinedProperties: true,
    ...(typeof window !== 'undefined' ? { experimentalForceLongPolling: true } : {}),
  };
  try {
    return initializeFirestore(
      app,
      settings,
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

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errMsg = error instanceof Error ? error.message : String(error);
  if (isFirestoreQuotaOrOfflineError(error)) {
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

let connectionTested = false;
let connectionHealthy = true;
let inFlightConnectionTest: Promise<boolean> | null = null;

export async function testFirestoreConnection(forceRetry = false): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    connectionHealthy = false;
    return false;
  }
  if (!forceRetry && connectionTested && connectionHealthy) {
    return true;
  }
  if (inFlightConnectionTest) {
    return inFlightConnectionTest;
  }

  inFlightConnectionTest = (async () => {
    try {
      await getDocFromServer(doc(db, 'test', 'connection'));
      connectionTested = true;
      connectionHealthy = true;
      return true;
    } catch (err: unknown) {
      connectionTested = true;
      const msg = err instanceof Error ? err.message.toLowerCase() : String(err || '').toLowerCase();
      const code = String((err as any)?.code || '').toLowerCase();
      if (
        code.includes('resource-exhausted') ||
        msg.includes('quota') ||
        msg.includes('resource-exhausted') ||
        msg.includes('exceeded')
      ) {
        console.warn(
          'Firestore free daily quota reached for this database. App will use backend/local fallback until quota resets or database is upgraded.'
        );
        connectionHealthy = false;
        return false;
      }
      if (
        code.includes('unavailable') ||
        msg.includes('client is offline') ||
        msg.includes('unavailable') ||
        msg.includes('failed to fetch')
      ) {
        console.warn('Firestore backend currently unreachable; continuing in resilient fallback mode.');
        connectionHealthy = false;
        return false;
      }
      // Permission-denied on test/connection still confirms Firestore server is reachable
      connectionHealthy = true;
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
