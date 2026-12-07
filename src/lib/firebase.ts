import { initializeApp } from 'firebase/app';
import { Analytics, getAnalytics, isSupported as isAnalyticsSupported } from 'firebase/analytics';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  enableNetwork,
  setLogLevel,
  doc,
  getDocFromServer,
  Firestore,
  FirestoreSettings,
} from 'firebase/firestore';
import { getStorage } from 'firebase/storage';
import { getFunctions } from 'firebase/functions';
import appletFirebaseConfig from '../../firebase-applet-config.json';
import { isFirestoreOfflineError } from '../utils/appGuards';

export { isFirestoreOfflineError };

// Firebase Web configuration for project "lumere-erb" from firebase-applet-config.json.
// Environment variables (VITE_FIREBASE_*) can override these values per deployment.
const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || appletFirebaseConfig.apiKey,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || appletFirebaseConfig.authDomain,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || appletFirebaseConfig.projectId,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || appletFirebaseConfig.storageBucket,
  messagingSenderId:
    import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || appletFirebaseConfig.messagingSenderId,
  appId: import.meta.env.VITE_FIREBASE_APP_ID || appletFirebaseConfig.appId,
  measurementId:
    import.meta.env.VITE_FIREBASE_MEASUREMENT_ID ||
    appletFirebaseConfig.measurementId ||
    'G-7NYW806QC4',
};

const firestoreDatabaseId =
  import.meta.env.VITE_FIRESTORE_DATABASE_ID?.trim() ||
  appletFirebaseConfig.firestoreDatabaseId ||
  '';

export const app = initializeApp(firebaseConfig);

function createFirestoreClient(): Firestore {
  const isBrowser = typeof window !== 'undefined';
  if (isBrowser) {
    // Offline-cached mode handles transient >10s Watch delays gracefully via persistentLocalCache
    // and OfflineIndicator; real request/rule failures are surfaced via handleFirestoreError and AuthContext.
    setLogLevel('silent');
  }

  // Allow fast WebChannel streaming with automatic buffering-proxy detection so streams
  // do not stall on forced XHR long-polling or reverse proxies.
  const baseSettings: FirestoreSettings = isBrowser
    ? {
        experimentalAutoDetectLongPolling: true,
        ignoreUndefinedProperties: true,
      }
    : { ignoreUndefinedProperties: true };

  if (isBrowser) {
    try {
      const persistentSettings: FirestoreSettings = {
        ...baseSettings,
        localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
      };
      return firestoreDatabaseId
        ? initializeFirestore(app, persistentSettings, firestoreDatabaseId)
        : initializeFirestore(app, persistentSettings);
    } catch {
      // Fall back to memory cache if IndexedDB / multi-tab locking is unavailable
    }
  }

  try {
    return firestoreDatabaseId
      ? initializeFirestore(app, baseSettings, firestoreDatabaseId)
      : initializeFirestore(app, baseSettings);
  } catch {
    return firestoreDatabaseId ? getFirestore(app, firestoreDatabaseId) : getFirestore(app);
  }
}

// Connect to the provisioned Firestore database for lumere-erb
export const db = createFirestoreClient();
export const auth = getAuth(app);
export const storage = getStorage(app);
export const functions = getFunctions(app);

// Safely initialize Firebase Analytics only in supported browser contexts
export let analytics: Analytics | null = null;
if (typeof window !== 'undefined') {
  isAnalyticsSupported()
    .then(supported => {
      if (supported) {
        analytics = getAnalytics(app);
      }
    })
    .catch(() => {
      analytics = null;
    });
}

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({
  prompt: 'select_account',
});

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
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map(provider => ({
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

export async function ensureFirestoreNetwork(): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return;
  }
  try {
    await enableNetwork(db);
  } catch {
    // Non-blocking: browser may still be offline
  }
}

// Validate Firestore connectivity non-blockingly at startup
export async function testConnection(): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return false;
  }
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (isFirestoreOfflineError(error)) {
      console.warn(
        `Firestore unreachable for project "${firebaseConfig.projectId}" (db: ${
          firestoreDatabaseId || '(default)'
        }). Check network connectivity or Firebase configuration.`
      );
      return false;
    }
    // Permission-denied on test/connection confirms Firestore API is reachable and rules are active
    return true;
  }
}

if (typeof window !== 'undefined') {
  void testConnection();
  window.addEventListener('online', () => {
    void ensureFirestoreNetwork();
  });
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        void ensureFirestoreNetwork();
      }
    });
  }
}
