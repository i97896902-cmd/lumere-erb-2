import React, { createContext, useContext, useEffect, useState } from 'react';
import {
  browserLocalPersistence,
  getIdTokenResult,
  onAuthStateChanged,
  setPersistence,
  signInWithPopup,
  signOut,
  User as FirebaseUser,
} from 'firebase/auth';
import {
  doc,
  DocumentData,
  DocumentReference,
  DocumentSnapshot,
  getDoc,
  getDocFromCache,
  setDoc,
} from 'firebase/firestore';
import {
  auth,
  db,
  ensureFirestoreNetwork,
  googleProvider,
  isFirestoreOfflineError,
} from '../lib/firebase';
import { CanonicalRole, Role, User } from '../types';
import { formatUnauthorizedDomainMessage } from '../utils/appGuards';
import {
  canSwitchCompanies as checkCanSwitchCompanies,
  getUserCompanyId,
  isActiveStatus,
  isCompanyAdmin as checkIsCompanyAdmin,
  isManager as checkIsManager,
  isSuperAdmin as checkIsSuperAdmin,
  normalizeRole,
  PRIMARY_SUPER_ADMIN_EMAIL,
} from '../utils/rbac';
import { DEFAULT_SUBSIDIARY_ID, PARENT_COMPANY_ID } from '../config/companies';
import { PrivilegedService } from '../services/firebase/privilegedService';

// Authentication is strictly enabled (Google Sign-In only via Firebase Auth)
export const AUTH_DISABLED = false;

export interface AuthCustomClaims {
  role?: CanonicalRole;
  companyId?: string;
}

interface AuthContextType {
  currentUser: User | null;
  firebaseUser: FirebaseUser | null;
  role: CanonicalRole;
  claims: AuthCustomClaims;
  isSuperAdmin: boolean;
  isCompanyAdmin: boolean;
  isManager: boolean;
  canSwitchCompanies: boolean;
  loading: boolean;
  isProfileIncomplete: boolean;
  authError: string | null;
  signInWithGoogle: () => Promise<void>;
  completeEmployeeProfile: (data: {
    displayName: string;
    phone: string;
    department: string;
    position: string;
    companyId?: string;
  }) => Promise<void>;
  logout: () => Promise<void>;
  refreshCurrentUser: () => Promise<void>;
}

function getGoogleAuthErrorMessage(error: unknown): string {
  const code = (error as { code?: string })?.code;
  switch (code) {
    case 'auth/popup-blocked':
      return 'المتصفح حظر نافذة تسجيل الدخول من Google. يرجى السماح بالنوافذ المنبثقة لهذا الموقع ثم المحاولة مرة أخرى.';
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
    case 'auth/popup-cancelled-by-user':
      return 'تم إلغاء تسجيل الدخول عبر Google.';
    case 'auth/unauthorized-domain':
      return formatUnauthorizedDomainMessage(
        typeof window !== 'undefined' ? window.location.hostname : null
      );
    case 'auth/operation-not-allowed':
      return 'تسجيل الدخول عبر Google غير مفعّل في إعدادات Firebase Authentication.';
    case 'auth/network-request-failed':
      return 'تعذر الاتصال بخدمة المصادقة. تحقق من اتصال الإنترنت ثم أعد المحاولة.';
    case 'auth/account-exists-with-different-credential':
      return 'يوجد حساب مسجل بهذا البريد بطريقة مصادقة مختلفة.';
    case 'auth/invalid-api-key':
      return 'إعدادات Firebase غير صحيحة. يرجى مراجعة إعدادات المشروع.';
    default:
      return 'تعذر إتمام تسجيل الدخول عبر Google. يرجى المحاولة مرة أخرى.';
  }
}

async function readUserClaims(fUser: FirebaseUser): Promise<AuthCustomClaims> {
  try {
    const tokenResult = await getIdTokenResult(fUser);
    const rawRole = tokenResult.claims.role;
    const rawCompanyId = tokenResult.claims.companyId;
    const parsedRole =
      typeof rawRole === 'string' &&
      ['SUPER_ADMIN', 'COMPANY_ADMIN', 'MANAGER', 'EMPLOYEE', 'ADMIN'].includes(rawRole)
        ? normalizeRole(rawRole as Role, fUser.email)
        : undefined;
    return {
      role: parsedRole,
      companyId: typeof rawCompanyId === 'string' ? rawCompanyId : undefined,
    };
  } catch {
    return {};
  }
}

async function checkHasAdminDoc(uid: string): Promise<boolean> {
  try {
    const adminSnap = await getDoc(doc(db, 'admins', uid));
    return adminSnap.exists();
  } catch {
    return false;
  }
}

async function getUserDocWithRecovery(
  userRef: DocumentReference<DocumentData>
): Promise<DocumentSnapshot<DocumentData>> {
  try {
    return await getDoc(userRef);
  } catch (err) {
    if (!isFirestoreOfflineError(err)) {
      throw err;
    }

    // Re-enable network transport (resets OnlineStateTracker if a stream stalled)
    await ensureFirestoreNetwork();
    try {
      return await getDoc(userRef);
    } catch (retryErr) {
      if (isFirestoreOfflineError(retryErr)) {
        try {
          return await getDocFromCache(userRef);
        } catch {
          // Cache miss while offline — rethrow the underlying connectivity error
        }
      }
      throw retryErr;
    }
  }
}

function resolveUserProfile(
  snapId: string,
  data: User,
  fUser: FirebaseUser,
  claims: AuthCustomClaims,
  hasAdminDoc = false
): User {
  const isPrimarySuperAdmin = fUser.email?.toLowerCase() === PRIMARY_SUPER_ADMIN_EMAIL;
  const isElevatedSuperAdmin =
    isPrimarySuperAdmin || hasAdminDoc || claims.role === 'SUPER_ADMIN';
  const resolvedRole: CanonicalRole = isElevatedSuperAdmin
    ? 'SUPER_ADMIN'
    : data.role
      ? normalizeRole(data.role, fUser.email)
      : claims.role || 'EMPLOYEE';

  const resolvedCompanyId =
    data.companyId ||
    claims.companyId ||
    (resolvedRole === 'SUPER_ADMIN' ? PARENT_COMPANY_ID : DEFAULT_SUBSIDIARY_ID);

  return {
    ...data,
    id: snapId,
    uid: data.uid || fUser.uid,
    role: resolvedRole,
    companyId: resolvedCompanyId,
    status: isPrimarySuperAdmin ? 'active' : data.status,
  };
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [claims, setClaims] = useState<AuthCustomClaims>({});
  const [loading, setLoading] = useState(true);
  const [isProfileIncomplete, setIsProfileIncomplete] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    setPersistence(auth, browserLocalPersistence).catch(error => {
      console.error('Firebase session persistence error:', error);
      setAuthError('تعذر حفظ جلسة الدخول. يرجى السماح بملفات الارتباط ثم إعادة المحاولة.');
    });
  }, []);

  const refreshCurrentUser = async () => {
    if (!firebaseUser) return;
    try {
      const userRef = doc(db, 'users', firebaseUser.uid);
      const [tokenClaims, hasAdminDoc, snap] = await Promise.all([
        readUserClaims(firebaseUser),
        checkHasAdminDoc(firebaseUser.uid),
        getUserDocWithRecovery(userRef),
      ]);
      setClaims(tokenClaims);
      if (snap.exists()) {
        const data = snap.data() as User;
        const normalized = resolveUserProfile(
          snap.id,
          data,
          firebaseUser,
          tokenClaims,
          hasAdminDoc
        );
        setCurrentUser(normalized);
        const isTopAdmin = normalized.role === 'SUPER_ADMIN';
        setIsProfileIncomplete(
          !isTopAdmin && (!normalized.department || !normalized.position || !normalized.phone)
        );
      }
    } catch (err) {
      console.error('Error refreshing current user:', err);
    }
  };

  useEffect(() => {
    let active = true;

    const unsubscribe = onAuthStateChanged(auth, async fUser => {
      setFirebaseUser(fUser);
      if (fUser) {
        try {
          const userRef = doc(db, 'users', fUser.uid);
          const [tokenClaims, hasAdminDoc, snap] = await Promise.all([
            readUserClaims(fUser),
            checkHasAdminDoc(fUser.uid),
            getUserDocWithRecovery(userRef),
          ]);
          if (active) setClaims(tokenClaims);

          const isPrimarySuperAdmin = fUser.email?.toLowerCase() === PRIMARY_SUPER_ADMIN_EMAIL;

          if (snap.exists()) {
            const data = snap.data() as User;
            const normalized = resolveUserProfile(snap.id, data, fUser, tokenClaims, hasAdminDoc);

            if (
              isPrimarySuperAdmin &&
              (data.role !== 'SUPER_ADMIN' ||
                !isActiveStatus(data.status) ||
                !data.companyId)
            ) {
              try {
                await setDoc(
                  userRef,
                  {
                    role: 'SUPER_ADMIN',
                    status: 'active',
                    companyId: data.companyId || PARENT_COMPANY_ID,
                    companyName: data.companyName || 'LUMERE GROUP',
                    updatedAt: new Date().toISOString(),
                  },
                  { merge: true }
                );
              } catch {
                // Non-blocking if legacy Firestore rules only allow 'ADMIN' prior to rule deployment
              }
            }

            if (
              isActiveStatus(normalized.status) &&
              (tokenClaims.companyId !== normalized.companyId ||
                tokenClaims.role !== normalized.role)
            ) {
              void PrivilegedService.syncCurrentUserClaims().then(async synced => {
                if (!synced || !active) return;
                try {
                  await fUser.getIdToken(true);
                  const updatedClaims = await readUserClaims(fUser);
                  if (active) setClaims(updatedClaims);
                } catch {
                  // Non-blocking token refresh
                }
              });
            }

            if (active) {
              setCurrentUser(normalized);
              setAuthError(null);
              const isTopAdmin = normalized.role === 'SUPER_ADMIN';
              setIsProfileIncomplete(
                !isTopAdmin && (!normalized.department || !normalized.position || !normalized.phone)
              );
            }
          } else {
            const newUser: User = {
              id: fUser.uid,
              uid: fUser.uid,
              companyId: isPrimarySuperAdmin ? PARENT_COMPANY_ID : DEFAULT_SUBSIDIARY_ID,
              companyName: isPrimarySuperAdmin ? 'LUMERE GROUP' : 'LUMERE',
              email: fUser.email || '',
              displayName: fUser.displayName || fUser.email?.split('@')[0] || 'موظف جديد',
              fullName: fUser.displayName || fUser.email?.split('@')[0] || 'موظف جديد',
              ...(fUser.photoURL ? { photoURL: fUser.photoURL } : {}),
              role: isPrimarySuperAdmin ? 'SUPER_ADMIN' : 'EMPLOYEE',
              department: isPrimarySuperAdmin ? 'الإدارة المركزية' : '',
              position: isPrimarySuperAdmin ? 'مدير المجموعة الأعلى' : '',
              jobTitle: isPrimarySuperAdmin ? 'مدير المجموعة الأعلى' : '',
              phone: '',
              status: isPrimarySuperAdmin ? 'active' : 'pending',
              joinedDate: new Date().toISOString().split('T')[0],
              createdAt: new Date().toISOString(),
            };
            await setDoc(userRef, newUser);
            if (active) {
              setCurrentUser(newUser);
              setAuthError(null);
              setIsProfileIncomplete(!isPrimarySuperAdmin);
            }
          }
        } catch (err) {
          console.error('Failed to load user profile from Firestore:', err);
          const errMessage = err instanceof Error ? err.message : String(err);
          const isFirestoreOffline = isFirestoreOfflineError(err);
          const isDeviceOffline =
            typeof navigator !== 'undefined' && navigator.onLine === false;

          if (active) {
            let errorMessage =
              'تم تسجيل الدخول إلى Google، لكن تعذر تحميل ملفك من Firestore. تحقق من الصلاحيات ثم أعد المحاولة.';
            if (isDeviceOffline) {
              errorMessage =
                'أنت غير متصل بالإنترنت حالياً. يرجى التحقق من اتصال الشبكة ثم إعادة المحاولة.';
            } else if (errMessage.includes('Cloud Firestore API has not been used')) {
              errorMessage =
                'خدمة Cloud Firestore غير مفعّلة بعد في مشروع lumere-erb. يرجى فتح Firebase Console ← Firestore Database ← Create database ثم إعادة المحاولة.';
            } else if (isFirestoreOffline) {
              errorMessage =
                'تعذر الوصول إلى خادم Firestore حالياً. تحقق من استقرار الإنترنت أو عطّل مانع الإعلانات/VPN ثم أعد المحاولة.';
            }

            setAuthError(errorMessage);
            setCurrentUser(null);
            setIsProfileIncomplete(false);
          }
        }
      } else if (active) {
        setCurrentUser(null);
        setClaims({});
        setIsProfileIncomplete(false);
      }
      if (active) setLoading(false);
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const signInWithGoogle = async () => {
    setLoading(true);
    setAuthError(null);
    try {
      googleProvider.setCustomParameters({ prompt: 'select_account' });
      await signInWithPopup(auth, googleProvider);
    } catch (error) {
      const code = (error as { code?: string })?.code;
      const message = getGoogleAuthErrorMessage(error);
      setAuthError(message);
      throw Object.assign(new Error(message), { code });
    } finally {
      setLoading(false);
    }
  };

  const completeEmployeeProfile = async (data: {
    displayName: string;
    phone: string;
    department: string;
    position: string;
    companyId?: string;
  }) => {
    if (!currentUser) return;
    setLoading(true);
    try {
      const userRef = doc(db, 'users', currentUser.id);
      const isTopAdmin = normalizeRole(currentUser.role, currentUser.email) === 'SUPER_ADMIN';
      const targetCompanyId =
        !isTopAdmin && data.companyId && data.companyId !== PARENT_COMPANY_ID
          ? data.companyId
          : getUserCompanyId(currentUser);

      const updated: Partial<User> = {
        displayName: data.displayName,
        fullName: data.displayName,
        phone: data.phone,
        department: data.department,
        position: data.position,
        jobTitle: data.position,
        companyId: targetCompanyId,
        updatedAt: new Date().toISOString(),
      };
      await setDoc(userRef, updated, { merge: true });
      setCurrentUser({ ...currentUser, ...updated });
      setIsProfileIncomplete(false);
    } catch (err) {
      console.error('Complete profile error:', err);
      throw err;
    } finally {
      setLoading(false);
    }
  };

  const logout = async () => {
    try {
      if (auth.currentUser) {
        await signOut(auth);
      }
      setAuthError(null);
      setCurrentUser(null);
      setClaims({});
      setIsProfileIncomplete(false);
    } catch (err) {
      console.error('Logout error:', err);
    }
  };

  const role: CanonicalRole = currentUser
    ? normalizeRole(currentUser.role, currentUser.email)
    : 'EMPLOYEE';

  return (
    <AuthContext.Provider
      value={{
        currentUser,
        firebaseUser,
        role,
        claims,
        isSuperAdmin: checkIsSuperAdmin(currentUser),
        isCompanyAdmin: checkIsCompanyAdmin(currentUser),
        isManager: checkIsManager(currentUser),
        canSwitchCompanies: checkCanSwitchCompanies(currentUser),
        loading,
        isProfileIncomplete,
        authError,
        signInWithGoogle,
        completeEmployeeProfile,
        logout,
        refreshCurrentUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
