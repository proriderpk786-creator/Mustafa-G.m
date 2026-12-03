import { initializeApp, getApps } from 'firebase/app';
import { getAuth, GoogleAuthProvider, FacebookAuthProvider } from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);

// Pass firestoreDatabaseId when configured for a named Firestore Enterprise DB
const configuredDatabaseId = (firebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId;
export const db = configuredDatabaseId ? getFirestore(app, configuredDatabaseId) : getFirestore(app);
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

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errMsg = error instanceof Error ? error.message : String(error);
  if (
    errMsg.toLowerCase().includes('quota') ||
    errMsg.toLowerCase().includes('resource-exhausted') ||
    errMsg.toLowerCase().includes('exceeded') ||
    errMsg.toLowerCase().includes('limit')
  ) {
    console.warn('Firestore quota limit reached. Suppressing error reporting.', { operationType, path, error: errMsg });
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
  throw new Error(JSON.stringify(errInfo));
}

let connectionTested = false;
let connectionHealthy = true;
export async function testFirestoreConnection(): Promise<boolean> {
  if (connectionTested) return connectionHealthy;
  connectionTested = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    connectionHealthy = true;
    return true;
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message.toLowerCase() : String(err || '').toLowerCase();
    if (msg.includes('client is offline') || msg.includes('unavailable') || msg.includes('failed to fetch')) {
      console.error('Please check your Firebase configuration. The Firestore client appears offline.');
      connectionHealthy = false;
      return false;
    }
    // Permission-denied on test/connection still confirms Firestore server is reachable
    connectionHealthy = true;
    return true;
  }
}

void testFirestoreConnection();
