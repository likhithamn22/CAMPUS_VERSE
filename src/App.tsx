import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { useEffect, useState } from 'react';
import { CampusMapView } from './components/CampusMapView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { SignInView } from './components/SignInView';
import { auth, googleProvider } from './lib/firebase';
import { ensureUserProfile, type UserPreferenceDoc } from './services/campusDb';

type Screen = 'signin' | 'map';

export default function App() {
  const [screen, setScreen] = useState<Screen>('signin');
  const [campusId, setCampusId] = useState<string>('alex.chen@novapoly.edu');
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [savedProfile, setSavedProfile] = useState<UserPreferenceDoc | null>(null);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser) {
        if (nextUser.email) {
          setCampusId(nextUser.email);
        }
        try {
          const profile = await ensureUserProfile(
            nextUser,
            nextUser.email || 'student@novapoly.edu',
          );
          setSavedProfile(profile);
        } catch {
          // Handled by ErrorBoundary if surfaced
        }
      } else {
        setSavedProfile(null);
      }
    });
    return unsubscribe;
  }, []);

  async function handleGoogleSignIn(preferredHandle?: string): Promise<User | null> {
    const cred = await signInWithPopup(auth, googleProvider);
    const signedUser = cred.user;
    const handle = preferredHandle?.trim() || signedUser.email || 'student@novapoly.edu';
    setCampusId(handle);
    const profile = await ensureUserProfile(signedUser, handle);
    setSavedProfile(profile);
    return signedUser;
  }

  function handleEnterCampus(enteredId: string) {
    setCampusId(enteredId);
    setScreen('map');
  }

  function handleBackToSignIn() {
    setScreen('signin');
  }

  async function handleFirebaseSignOut() {
    await signOut(auth);
    setSavedProfile(null);
    setScreen('signin');
  }

  return (
    <ErrorBoundary>
      {screen === 'signin' ? (
        <SignInView
          initialCampusId={campusId}
          user={user}
          onGoogleSignIn={handleGoogleSignIn}
          onEnterCampus={handleEnterCampus}
        />
      ) : (
        <CampusMapView
          campusId={campusId}
          user={user}
          authReady={authReady}
          savedProfile={savedProfile}
          onGoogleSignIn={handleGoogleSignIn}
          onBackToSignIn={handleBackToSignIn}
          onFirebaseSignOut={handleFirebaseSignOut}
        />
      )}
    </ErrorBoundary>
  );
}
