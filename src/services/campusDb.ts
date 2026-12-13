import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { OperationType, db, handleFirestoreError } from '../lib/firebase';

export interface UserPreferenceDoc {
  userId: string;
  campusHandle: string;
  startFacilityId: string;
  startX: number;
  startY: number;
  checkedInFacilityId: string;
}

export interface FacilityStatsDoc {
  facilityId: string;
  activeCheckIns: number;
}

export interface CampusNoteDoc {
  noteId: string;
  facilityId: string;
  authorId: string;
  authorLabel: string;
  message: string;
  createdAtMs: number;
}

const VALID_ID_REGEX = /^[a-zA-Z0-9_-]+$/;

function sanitizeHandle(raw: string): string {
  const cleaned = raw.trim().slice(0, 80);
  return cleaned.length > 0 ? cleaned : 'student@novapoly.edu';
}

function sanitizeFacilityId(raw: string | null | undefined, fallback = 'none'): string {
  if (!raw || !VALID_ID_REGEX.test(raw)) return fallback;
  return raw.slice(0, 64);
}

function clampCoord(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.max(min, Math.min(max, Number(val.toFixed(3))));
}

export function buildAuthorLabel(user: User, campusHandle?: string): string {
  const rawName = user.displayName?.trim() || campusHandle?.split('@')[0]?.trim() || 'Student';
  return rawName.slice(0, 40);
}

const inFlightProfiles = new Map<string, Promise<UserPreferenceDoc>>();

export async function ensureUserProfile(
  user: User,
  campusHandle: string,
): Promise<UserPreferenceDoc> {
  const existingPromise = inFlightProfiles.get(user.uid);
  if (existingPromise) {
    return existingPromise;
  }

  const task = (async (): Promise<UserPreferenceDoc> => {
    const path = `users/${user.uid}`;
    const ref = doc(db, 'users', user.uid);
    const handle = sanitizeHandle(campusHandle || user.email || 'student@novapoly.edu');

    let snap;
    try {
      snap = await getDoc(ref);
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, path);
    }

    if (snap.exists()) {
      const data = snap.data();
      return {
        userId: user.uid,
        campusHandle: typeof data.campusHandle === 'string' ? data.campusHandle : handle,
        startFacilityId: sanitizeFacilityId(data.startFacilityId, 'custom'),
        startX: typeof data.startX === 'number' ? clampCoord(data.startX, -24, 24) : 0.2,
        startY: typeof data.startY === 'number' ? clampCoord(data.startY, -20, 22) : 6.2,
        checkedInFacilityId: sanitizeFacilityId(data.checkedInFacilityId, 'none'),
      };
    }

    const initialDoc = {
      userId: user.uid,
      campusHandle: handle,
      startFacilityId: 'custom',
      startX: 0.2,
      startY: 6.2,
      checkedInFacilityId: 'none',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    try {
      await setDoc(ref, initialDoc);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }

    return {
      userId: user.uid,
      campusHandle: handle,
      startFacilityId: 'custom',
      startX: 0.2,
      startY: 6.2,
      checkedInFacilityId: 'none',
    };
  })();

  inFlightProfiles.set(user.uid, task);
  try {
    return await task;
  } finally {
    inFlightProfiles.delete(user.uid);
  }
}

export async function saveStartingPoint(
  user: User,
  campusHandle: string,
  startFacilityId: string | null,
  startX: number,
  startY: number,
): Promise<void> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  const safeFacilityId = sanitizeFacilityId(startFacilityId, 'custom');
  const safeX = clampCoord(startX, -24, 24);
  const safeY = clampCoord(startY, -20, 22);
  const safeHandle = sanitizeHandle(campusHandle || user.email || 'student@novapoly.edu');

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        userId: user.uid,
        campusHandle: safeHandle,
        startFacilityId: safeFacilityId,
        startX: safeX,
        startY: safeY,
        checkedInFacilityId: 'none',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return;
    }

    await updateDoc(ref, {
      campusHandle: safeHandle,
      startFacilityId: safeFacilityId,
      startX: safeX,
      startY: safeY,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function toggleCheckIn(user: User, targetFacilityId: string): Promise<string> {
  const safeTarget = sanitizeFacilityId(targetFacilityId);
  if (safeTarget === 'none') return 'none';
  const userPath = `users/${user.uid}`;
  const userRef = doc(db, 'users', user.uid);

  try {
    const nextCheckedIn = await runTransaction(db, async (tx) => {
      const userSnap = await tx.get(userRef);
      const currentCheckedIn = userSnap.exists()
        ? sanitizeFacilityId(userSnap.data().checkedInFacilityId, 'none')
        : 'none';

      const isLeavingSame = currentCheckedIn === safeTarget;
      const nextFacility = isLeavingSame ? 'none' : safeTarget;

      // Read stats docs BEFORE any writes in transaction
      let prevStatsSnap = null;
      const prevRef =
        currentCheckedIn !== 'none' ? doc(db, 'facilityStats', currentCheckedIn) : null;
      if (prevRef) {
        prevStatsSnap = await tx.get(prevRef);
      }

      const targetRef = doc(db, 'facilityStats', safeTarget);
      const targetStatsSnap = !isLeavingSame ? await tx.get(targetRef) : null;

      if (prevRef && prevStatsSnap && prevStatsSnap.exists()) {
        const prevCount = Number(prevStatsSnap.data().activeCheckIns) || 0;
        tx.update(prevRef, {
          activeCheckIns: Math.max(0, prevCount - 1),
          lastUpdatedBy: user.uid,
          updatedAt: serverTimestamp(),
        });
      }

      if (!isLeavingSame) {
        if (targetStatsSnap && targetStatsSnap.exists()) {
          const curCount = Number(targetStatsSnap.data().activeCheckIns) || 0;
          tx.update(targetRef, {
            activeCheckIns: Math.min(5000, curCount + 1),
            lastUpdatedBy: user.uid,
            updatedAt: serverTimestamp(),
          });
        } else {
          tx.set(targetRef, {
            facilityId: safeTarget,
            activeCheckIns: 1,
            lastUpdatedBy: user.uid,
            updatedAt: serverTimestamp(),
          });
        }
      }

      if (userSnap.exists()) {
        tx.update(userRef, {
          checkedInFacilityId: nextFacility,
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.set(userRef, {
          userId: user.uid,
          campusHandle: sanitizeHandle(user.email || 'student@novapoly.edu'),
          startFacilityId: 'custom',
          startX: 0.2,
          startY: 6.2,
          checkedInFacilityId: nextFacility,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      return nextFacility;
    });

    return nextCheckedIn;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }
}

export async function toggleBookmark(
  user: User,
  facilityId: string,
  isBookmarked: boolean,
): Promise<void> {
  const safeId = sanitizeFacilityId(facilityId);
  const path = `users/${user.uid}/bookmarks/${safeId}`;
  const ref = doc(db, 'users', user.uid, 'bookmarks', safeId);

  try {
    if (isBookmarked) {
      await deleteDoc(ref);
    } else {
      await ensureUserProfile(user, user.email || 'student@novapoly.edu');
      await setDoc(ref, {
        facilityId: safeId,
        ownerId: user.uid,
        createdAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, isBookmarked ? OperationType.DELETE : OperationType.CREATE, path);
  }
}

export async function postCampusNote(
  user: User,
  campusHandle: string,
  facilityId: string,
  rawMessage: string,
): Promise<void> {
  const safeFacility = sanitizeFacilityId(facilityId);
  const message = rawMessage.trim().slice(0, 180);
  if (message.length < 2) return;

  const newRef = doc(collection(db, 'campusNotes'));
  const path = `campusNotes/${newRef.id}`;

  try {
    await setDoc(newRef, {
      noteId: newRef.id,
      facilityId: safeFacility,
      authorId: user.uid,
      authorLabel: buildAuthorLabel(user, campusHandle),
      message,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteCampusNote(noteId: string): Promise<void> {
  const safeNoteId = sanitizeFacilityId(noteId);
  const path = `campusNotes/${safeNoteId}`;
  try {
    await deleteDoc(doc(db, 'campusNotes', safeNoteId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
