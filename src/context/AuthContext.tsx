import React, { createContext, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import {
  auth,
  clearCachedGoogleAccessToken,
  db,
  getCachedGoogleAccessToken,
  handleFirestoreError,
  OperationType,
  setCachedGoogleAccessToken,
  signInWithGoogleAndCacheToken,
} from '../lib/firebase';
import { MDM_LIMITS, type UserProfile } from '../types/mdm';

interface AuthContextValue {
  user: User | null;
  profile: UserProfile | null;
  authReady: boolean;
  authError: string | null;
  signingIn: boolean;
  googleAccessToken: string | null;
  signInWithGoogle: () => Promise<string | null>;
  setCustomGoogleAccessToken: (token: string | null) => void;
  clearGoogleAccessToken: () => void;
  signOutUser: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [googleAccessToken, setGoogleAccessToken] = useState<string | null>(
    () => getCachedGoogleAccessToken()
  );

  const ensureUserProfile = async (firebaseUser: User): Promise<UserProfile | null> => {
    const path = `users/${firebaseUser.uid}`;
    const ref = doc(db, 'users', firebaseUser.uid);
    try {
      const snap = await getDoc(ref);
      if (snap.exists()) {
        return snap.data() as UserProfile;
      }

      const safeDisplayName =
        (firebaseUser.displayName || firebaseUser.email || 'Fleet Admin')
          .trim()
          .slice(0, MDM_LIMITS.assigneeNameMax) || 'Fleet Admin';
      const safeEmail = (firebaseUser.email || 'admin@pwxglobal.com')
        .trim()
        .slice(0, MDM_LIMITS.emailMax);

      await setDoc(ref, {
        uid: firebaseUser.uid,
        email: safeEmail,
        displayName: safeDisplayName,
        role: 'fleet_admin',
        seededSampleFleet: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const created = await getDoc(ref);
      return created.exists() ? (created.data() as UserProfile) : null;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  };

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      if (!firebaseUser) {
        clearCachedGoogleAccessToken();
        setGoogleAccessToken(null);
        setProfile(null);
        setAuthReady(true);
        return;
      }

      setGoogleAccessToken(getCachedGoogleAccessToken());
      ensureUserProfile(firebaseUser)
        .then((loadedProfile) => {
          setProfile(loadedProfile);
          setAuthReady(true);
        })
        .catch((err) => {
          setAuthError(err instanceof Error ? err.message : 'Unable to load workspace profile.');
          setAuthReady(true);
        });
    });

    return unsubscribe;
  }, []);

  const signInWithGoogle = async (): Promise<string | null> => {
    setAuthError(null);
    setSigningIn(true);
    try {
      const { accessToken } = await signInWithGoogleAndCacheToken();
      setGoogleAccessToken(accessToken);
      return accessToken;
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Sign-in could not be completed.';
      if (msg.includes('auth/unauthorized-domain')) {
        const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
        setAuthError(
          `Sign-in blocked because "${host}" is not authorized in Firebase Authentication. Add "${host}" under Firebase Console → Authentication → Settings → Authorized domains.`
        );
      } else if (!msg.includes('popup-closed-by-user')) {
        setAuthError(msg);
      }
      return null;
    } finally {
      setSigningIn(false);
    }
  };

  const setCustomGoogleAccessToken = (token: string | null) => {
    if (token) {
      setCachedGoogleAccessToken(token);
    } else {
      clearCachedGoogleAccessToken();
    }
    setGoogleAccessToken(token);
  };

  const clearGoogleAccessToken = () => {
    clearCachedGoogleAccessToken();
    setGoogleAccessToken(null);
  };

  const signOutUser = async () => {
    setAuthError(null);
    clearCachedGoogleAccessToken();
    setGoogleAccessToken(null);
    await signOut(auth);
  };

  const refreshProfile = async () => {
    if (!user) return;
    const loaded = await ensureUserProfile(user);
    setProfile(loaded);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        authReady,
        authError,
        signingIn,
        googleAccessToken,
        signInWithGoogle,
        setCustomGoogleAccessToken,
        clearGoogleAccessToken,
        signOutUser,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}
