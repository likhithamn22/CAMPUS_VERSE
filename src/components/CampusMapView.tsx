import type { User } from 'firebase/auth';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  CAMPUS_AVENUES,
  CAMPUS_LAMP_POSTS,
  CAMPUS_TREES,
  CATEGORY_FILTERS,
  FACILITIES,
  getDistanceInfo,
  getNearestZoneLabel,
} from '../data/facilities';
import { OperationType, db, handleFirestoreError } from '../lib/firebase';
import {
  deleteCampusNote,
  postCampusNote,
  saveStartingPoint,
  toggleBookmark,
  toggleCheckIn,
  type CampusNoteDoc,
  type UserPreferenceDoc,
} from '../services/campusDb';
import type {
  CameraState,
  Facility,
  FacilityCategory,
  WalkAnimation,
  WorldPoint,
} from '../types/campus';

interface CampusMapViewProps {
  campusId: string;
  user: User | null;
  authReady: boolean;
  savedProfile: UserPreferenceDoc | null;
  onGoogleSignIn: (preferredHandle?: string) => Promise<User | null>;
  onBackToSignIn: () => void;
  onFirebaseSignOut: () => Promise<void>;
}

type ZoomTier = 'macro' | 'walk' | 'classroom';

function getZoomTier(zoom: number): ZoomTier {
  if (zoom < 1.25) return 'macro';
  if (zoom < 2.6) return 'walk';
  return 'classroom';
}

export function CampusMapView({
  campusId,
  user,
  authReady,
  savedProfile,
  onGoogleSignIn,
  onBackToSignIn,
  onFirebaseSignOut,
}: CampusMapViewProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pinRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const zoomReadoutRef = useRef<HTMLSpanElement | null>(null);

  const [selectedId, setSelectedId] = useState<string>('academic-blocks');
  const [inspectorOpen, setInspectorOpen] = useState<boolean>(true);
  const [directoryCollapsed, setDirectoryCollapsed] = useState<boolean>(false);
  const [activeCategory, setActiveCategory] = useState<FacilityCategory>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [userPos, setUserPos] = useState<WorldPoint>({ x: 0.2, y: 6.2 });
  const [startFacilityId, setStartFacilityId] = useState<string | null>(null);
  const [startMenuOpen, setStartMenuOpen] = useState<boolean>(false);
  const [isPlacingStartPin, setIsPlacingStartPin] = useState<boolean>(false);
  const [zoomTier, setZoomTier] = useState<ZoomTier>('macro');

  // Firestore synced state
  const [liveCheckIns, setLiveCheckIns] = useState<Record<string, number>>({});
  const [checkedInFacilityId, setCheckedInFacilityId] = useState<string>('none');
  const [bookmarkedIds, setBookmarkedIds] = useState<Set<string>>(new Set());
  const [facilityNotes, setFacilityNotes] = useState<CampusNoteDoc[]>([]);
  const [myNotes, setMyNotes] = useState<CampusNoteDoc[]>([]);
  const [directoryTab, setDirectoryTab] = useState<'nearby' | 'activity'>('nearby');
  const [noticesOpen, setNoticesOpen] = useState<boolean>(false);
  const [noteDraft, setNoteDraft] = useState<string>('');
  const [dbBusy, setDbBusy] = useState<boolean>(false);
  const [guestPromptMsg, setGuestPromptMsg] = useState<string>('');
  const [actionToast, setActionToast] = useState<string>('');
  const hydratedUidRef = useRef<string | null>(null);

  // Mutable animation & interaction refs for 60fps canvas loop without React re-render overhead
  const camRef = useRef<CameraState>({
    x: -0.5,
    y: 1.4,
    zoom: 0.58,
    targetX: -0.5,
    targetY: 1.4,
    targetZoom: 0.58,
  });
  const userPosRef = useRef<WorldPoint>({ x: 0.2, y: 6.2 });
  const startFacilityIdRef = useRef<string | null>(null);
  const startMenuRef = useRef<HTMLDivElement | null>(null);
  const selectedIdRef = useRef<string>('academic-blocks');
  const activeCategoryRef = useRef<FacilityCategory>('all');
  const showRouteRef = useRef<boolean>(true);
  const walkAnimRef = useRef<WalkAnimation | null>(null);
  const isPlacingRef = useRef<boolean>(false);
  const isDraggingStartPinRef = useRef<boolean>(false);
  const draggingRef = useRef<boolean>(false);
  const didDragRef = useRef<boolean>(false);
  const lastPointerRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const viewportRef = useRef<{ width: number; height: number }>({ width: 0, height: 0 });
  const zoomTierRef = useRef<ZoomTier>('macro');

  useEffect(() => {
    selectedIdRef.current = selectedId;
  }, [selectedId]);

  useEffect(() => {
    startFacilityIdRef.current = startFacilityId;
  }, [startFacilityId]);

  useEffect(() => {
    activeCategoryRef.current = activeCategory;
  }, [activeCategory]);

  useEffect(() => {
    isPlacingRef.current = isPlacingStartPin;
  }, [isPlacingStartPin]);

  useEffect(() => {
    if (!startMenuOpen) return;
    function handleOutsideClick(e: MouseEvent) {
      if (startMenuRef.current && !startMenuRef.current.contains(e.target as Node)) {
        setStartMenuOpen(false);
      }
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setStartMenuOpen(false);
    }
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [startMenuOpen]);

  // Hydrate saved user starting point and active check-in when profile loads
  useEffect(() => {
    if (!savedProfile || hydratedUidRef.current === savedProfile.userId) return;
    hydratedUidRef.current = savedProfile.userId;
    setCheckedInFacilityId(savedProfile.checkedInFacilityId || 'none');

    const restoredFacilityId =
      savedProfile.startFacilityId && savedProfile.startFacilityId !== 'custom'
        ? savedProfile.startFacilityId
        : null;
    const nextPos = { x: savedProfile.startX, y: savedProfile.startY };
    userPosRef.current = nextPos;
    setUserPos(nextPos);
    startFacilityIdRef.current = restoredFacilityId;
    setStartFacilityId(restoredFacilityId);

    if (restoredFacilityId && selectedIdRef.current === restoredFacilityId) {
      const remaining = FACILITIES.filter((item) => item.id !== restoredFacilityId).sort(
        (a, b) =>
          getDistanceInfo(a, nextPos.x, nextPos.y).meters -
          getDistanceInfo(b, nextPos.x, nextPos.y).meters,
      );
      if (remaining.length > 0) {
        selectedIdRef.current = remaining[0].id;
        setSelectedId(remaining[0].id);
      }
    }
  }, [savedProfile]);

  const uid = user?.uid ?? null;

  // Live listener: Facility check-in counters
  useEffect(() => {
    if (!authReady || !uid) {
      setLiveCheckIns({});
      return;
    }
    const statsPath = 'facilityStats';
    const q = query(collection(db, statsPath), where('activeCheckIns', '>=', 0), limit(20));
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const next: Record<string, number> = {};
        snapshot.forEach((docSnap) => {
          const data = docSnap.data();
          if (typeof data.facilityId === 'string' && typeof data.activeCheckIns === 'number') {
            next[data.facilityId] = data.activeCheckIns;
          }
        });
        setLiveCheckIns(next);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, statsPath);
      },
    );
    return unsubscribe;
  }, [authReady, uid]);

  // Live listener: User bookmarks
  useEffect(() => {
    if (!authReady || !uid) {
      setBookmarkedIds(new Set());
      return;
    }
    const bookmarksPath = `users/${uid}/bookmarks`;
    const q = query(
      collection(db, 'users', uid, 'bookmarks'),
      where('ownerId', '==', uid),
      limit(20),
    );
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const next = new Set<string>();
        snapshot.forEach((docSnap) => {
          next.add(docSnap.id);
        });
        setBookmarkedIds(next);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, bookmarksPath);
      },
    );
    return unsubscribe;
  }, [authReady, uid]);

  // Live listener: Building notices for the currently selected facility
  useEffect(() => {
    if (!authReady || !uid) {
      setFacilityNotes([]);
      return;
    }
    const notesPath = 'campusNotes';
    const q = query(
      collection(db, notesPath),
      where('facilityId', '==', selectedId),
      limit(25),
    );
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const items: CampusNoteDoc[] = [];
        snapshot.forEach((docSnap) => {
          const data = docSnap.data();
          const ts = data.createdAt?.toMillis ? data.createdAt.toMillis() : Date.now();
          items.push({
            noteId: docSnap.id,
            facilityId: String(data.facilityId || ''),
            authorId: String(data.authorId || ''),
            authorLabel: String(data.authorLabel || 'Student'),
            message: String(data.message || ''),
            createdAtMs: ts,
          });
        });
        items.sort((a, b) => b.createdAtMs - a.createdAtMs);
        setFacilityNotes(items);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, notesPath);
      },
    );
    return unsubscribe;
  }, [authReady, uid, selectedId]);

  // Live listener: All notices/reports authored by the signed-in user across campus
  useEffect(() => {
    if (!authReady || !uid) {
      setMyNotes([]);
      return;
    }
    const notesPath = 'campusNotes';
    const q = query(collection(db, notesPath), where('authorId', '==', uid), limit(25));
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const items: CampusNoteDoc[] = [];
        snapshot.forEach((docSnap) => {
          const data = docSnap.data();
          const ts = data.createdAt?.toMillis ? data.createdAt.toMillis() : Date.now();
          items.push({
            noteId: docSnap.id,
            facilityId: String(data.facilityId || ''),
            authorId: String(data.authorId || ''),
            authorLabel: String(data.authorLabel || 'Student'),
            message: String(data.message || ''),
            createdAtMs: ts,
          });
        });
        items.sort((a, b) => b.createdAtMs - a.createdAtMs);
        setMyNotes(items);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, notesPath);
      },
    );
    return unsubscribe;
  }, [authReady, uid]);

  const projectPoint = useCallback((wx: number, wy: number, wz: number): [number, number] => {
    const cam = camRef.current;
    const { width, height } = viewportRef.current;
    const dx = wx - cam.x;
    const dy = wy - cam.y;
    const unit = 44 * cam.zoom;
    const sx = width * 0.44 + (dx - dy) * unit * 0.866;
    const sy = height * 0.5 + (dx + dy) * unit * 0.5 - wz * unit;
    return [sx, sy];
  }, []);

  const screenToWorld = useCallback((sx: number, sy: number): WorldPoint => {
    const cam = camRef.current;
    const { width, height } = viewportRef.current;
    const unit = 44 * cam.zoom;
    const rx = (sx - width * 0.44) / (unit * 0.866);
    const ry = (sy - height * 0.5) / (unit * 0.5);
    const dx = (rx + ry) * 0.5;
    const dy = (ry - rx) * 0.5;
    return {
      x: Math.max(-24, Math.min(24, cam.x + dx)),
      y: Math.max(-20, Math.min(22, cam.y + dy)),
    };
  }, []);

  const selectFacility = useCallback((id: string, panTo: boolean) => {
    const f = FACILITIES.find((item) => item.id === id);
    if (!f) return;
    walkAnimRef.current = null;
    selectedIdRef.current = id;
    setSelectedId(id);
    setInspectorOpen(true);
    if (panTo) {
      camRef.current.targetX = f.x + f.w * 0.5;
      camRef.current.targetY = f.y + f.d * 0.5;
      if (camRef.current.targetZoom < 1.2) {
        camRef.current.targetZoom = 1.65;
      }
    }
  }, []);

  const persistStartPin = useCallback(
    (wx: number, wy: number, facilityId: string | null) => {
      if (!user) return;
      void saveStartingPoint(user, campusId, facilityId, wx, wy);
    },
    [user, campusId],
  );

  const updateStartPin = useCallback(
    (wx: number, wy: number, facilityId: string | null = null, persist = false) => {
      const next = { x: wx, y: wy };
      userPosRef.current = next;
      setUserPos(next);
      startFacilityIdRef.current = facilityId;
      setStartFacilityId(facilityId);
      if (persist) {
        persistStartPin(wx, wy, facilityId);
      }
    },
    [persistStartPin],
  );

  const chooseStartFacility = useCallback(
    (facilityId: string) => {
      const f = FACILITIES.find((item) => item.id === facilityId);
      if (!f) return;
      walkAnimRef.current = null;
      const startX = f.x + f.w * 0.5;
      const startY = f.y + f.d + 0.4;
      updateStartPin(startX, startY, f.id, true);
      setIsPlacingStartPin(false);
      isPlacingRef.current = false;
      setStartMenuOpen(false);
      if (canvasRef.current) {
        canvasRef.current.style.cursor = 'grab';
      }

      // If the currently inspected destination is the same as the new start point,
      // switch to the nearest remaining place so the user sees the rest of the places & route
      if (selectedIdRef.current === f.id) {
        const remaining = FACILITIES.filter((item) => item.id !== f.id).sort(
          (a, b) =>
            getDistanceInfo(a, startX, startY).meters -
            getDistanceInfo(b, startX, startY).meters,
        );
        if (remaining.length > 0) {
          selectedIdRef.current = remaining[0].id;
          setSelectedId(remaining[0].id);
          setInspectorOpen(true);
        }
      }
    },
    [updateStartPin],
  );

  const chooseCustomQuadStart = useCallback(() => {
    walkAnimRef.current = null;
    updateStartPin(0.2, 6.2, null, true);
    setIsPlacingStartPin(false);
    isPlacingRef.current = false;
    setStartMenuOpen(false);
    if (canvasRef.current) {
      canvasRef.current.style.cursor = 'grab';
    }
  }, [updateStartPin]);

  // Main 3D Isometric Canvas Rendering Loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let dpr = 1;
    let time = 0;
    let rafId = 0;

    function resize() {
      if (!canvas || !ctx) return;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = window.innerWidth;
      const h = window.innerHeight;
      viewportRef.current = { width: w, height: h };
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function drawCastShadow(x: number, y: number, w: number, d: number, h: number) {
      if (!ctx) return;
      const sx = h * 0.35;
      const sy = h * 0.28;
      const p0 = projectPoint(x + sx, y + sy, 0.01);
      const p1 = projectPoint(x + w + sx, y + sy, 0.01);
      const p2 = projectPoint(x + w + sx, y + d + sy, 0.01);
      const p3 = projectPoint(x + sx, y + d + sy, 0.01);
      ctx.beginPath();
      ctx.moveTo(p0[0], p0[1]);
      ctx.lineTo(p1[0], p1[1]);
      ctx.lineTo(p2[0], p2[1]);
      ctx.lineTo(p3[0], p3[1]);
      ctx.closePath();
      ctx.fillStyle = 'rgba(4, 10, 12, 0.42)';
      ctx.fill();
    }

    function drawIsoBox(
      x: number,
      y: number,
      z: number,
      w: number,
      d: number,
      h: number,
      topCol: string,
      leftCol: string,
      rightCol: string,
      strokeCol?: string,
      lineW?: number,
    ) {
      if (!ctx) return;
      const p100 = projectPoint(x + w, y, z);
      const p110 = projectPoint(x + w, y + d, z);
      const p010 = projectPoint(x, y + d, z);
      const p001 = projectPoint(x, y, z + h);
      const p101 = projectPoint(x + w, y, z + h);
      const p111 = projectPoint(x + w, y + d, z + h);
      const p011 = projectPoint(x, y + d, z + h);

      ctx.beginPath();
      ctx.moveTo(p010[0], p010[1]);
      ctx.lineTo(p110[0], p110[1]);
      ctx.lineTo(p111[0], p111[1]);
      ctx.lineTo(p011[0], p011[1]);
      ctx.closePath();
      ctx.fillStyle = leftCol;
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(p100[0], p100[1]);
      ctx.lineTo(p110[0], p110[1]);
      ctx.lineTo(p111[0], p111[1]);
      ctx.lineTo(p101[0], p101[1]);
      ctx.closePath();
      ctx.fillStyle = rightCol;
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(p001[0], p001[1]);
      ctx.lineTo(p101[0], p101[1]);
      ctx.lineTo(p111[0], p111[1]);
      ctx.lineTo(p011[0], p011[1]);
      ctx.closePath();
      ctx.fillStyle = topCol;
      ctx.fill();

      if (strokeCol) {
        ctx.strokeStyle = strokeCol;
        ctx.lineWidth = lineW || 1;
        ctx.beginPath();
        ctx.moveTo(p001[0], p001[1]);
        ctx.lineTo(p101[0], p101[1]);
        ctx.lineTo(p111[0], p111[1]);
        ctx.lineTo(p011[0], p011[1]);
        ctx.closePath();
        ctx.moveTo(p110[0], p110[1]);
        ctx.lineTo(p111[0], p111[1]);
        ctx.stroke();
      }
    }

    function drawGroundPatch(
      x: number,
      y: number,
      w: number,
      d: number,
      fillCol: string,
      strokeCol?: string,
    ) {
      if (!ctx) return;
      const p0 = projectPoint(x, y, 0.01);
      const p1 = projectPoint(x + w, y, 0.01);
      const p2 = projectPoint(x + w, y + d, 0.01);
      const p3 = projectPoint(x, y + d, 0.01);
      ctx.beginPath();
      ctx.moveTo(p0[0], p0[1]);
      ctx.lineTo(p1[0], p1[1]);
      ctx.lineTo(p2[0], p2[1]);
      ctx.lineTo(p3[0], p3[1]);
      ctx.closePath();
      ctx.fillStyle = fillCol;
      ctx.fill();
      if (strokeCol) {
        ctx.strokeStyle = strokeCol;
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
    }

    function drawClassroomInterior(b: Facility, interiorAlpha: number) {
      if (!ctx) return;
      const cam = camRef.current;
      ctx.save();
      ctx.globalAlpha = interiorAlpha;

      const f00 = projectPoint(b.x + 0.14, b.y + 0.14, 0.22);
      const f10 = projectPoint(b.x + b.w - 0.14, b.y + 0.14, 0.22);
      const f11 = projectPoint(b.x + b.w - 0.14, b.y + b.d - 0.14, 0.22);
      const f01 = projectPoint(b.x + 0.14, b.y + b.d - 0.14, 0.22);

      ctx.beginPath();
      ctx.moveTo(f00[0], f00[1]);
      ctx.lineTo(f10[0], f10[1]);
      ctx.lineTo(f11[0], f11[1]);
      ctx.lineTo(f01[0], f01[1]);
      ctx.closePath();
      ctx.fillStyle = '#0A1E22';
      ctx.fill();
      ctx.strokeStyle = '#4FDBC8';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      const midX = b.x + b.w * 0.5;
      const midY = b.y + b.d * 0.5;
      drawGroundPatch(
        b.x + 0.2,
        midY - 0.22,
        b.w - 0.4,
        0.44,
        'rgba(79, 219, 200, 0.12)',
        'rgba(79, 219, 200, 0.28)',
      );

      drawIsoBox(
        midX - 0.04,
        b.y + 0.18,
        0.22,
        0.08,
        b.d - 0.36,
        0.52,
        '#1E4850',
        '#122E33',
        '#163B42',
        'rgba(79,219,200,0.5)',
        1,
      );
      drawIsoBox(
        b.x + 0.18,
        midY - 0.24,
        0.22,
        b.w - 0.36,
        0.06,
        0.44,
        '#1E4850',
        '#122E33',
        '#163B42',
        'rgba(79,219,200,0.4)',
        0.8,
      );
      drawIsoBox(
        b.x + 0.18,
        midY + 0.18,
        0.22,
        b.w - 0.36,
        0.06,
        0.44,
        '#1E4850',
        '#122E33',
        '#163B42',
        'rgba(79,219,200,0.4)',
        0.8,
      );

      const roomNames = b.rooms || ['ROOM 101', 'ROOM 102', 'LAB 103', 'HALL 104'];
      const halfW = (b.w - 0.6) * 0.5;
      const halfD = (b.d - 0.8) * 0.5;

      for (let ry = 0; ry < 2; ry++) {
        for (let rx = 0; rx < 2; rx++) {
          const roomX = b.x + 0.24 + rx * (halfW + 0.16);
          const roomY = b.y + 0.22 + ry * (halfD + 0.44);
          const idx = ry * 2 + rx;

          // Illuminated Smart Whiteboard & Lecturer Podium
          drawIsoBox(
            roomX + 0.15,
            roomY + 0.12,
            0.22,
            halfW - 0.3,
            0.18,
            0.28,
            '#235961',
            '#14383D',
            '#1B4950',
            '#4FDBC8',
            1,
          );

          // Tiered student desks with glowing monitors
          for (let row = 0; row < 2; row++) {
            for (let col = 0; col < 2; col++) {
              const dx = roomX + 0.18 + col * ((halfW - 0.4) * 0.55);
              const dy = roomY + 0.45 + row * (halfD * 0.36);
              drawIsoBox(
                dx,
                dy,
                0.22,
                0.48,
                0.24,
                0.16,
                '#1D3C42',
                '#13282C',
                '#183338',
                'rgba(79,219,200,0.4)',
                0.7,
              );
              const seat = projectPoint(dx + 0.24, dy + 0.12, 0.42);
              ctx.beginPath();
              ctx.arc(seat[0], seat[1], Math.max(1.8, 1.15 * cam.zoom), 0, Math.PI * 2);
              ctx.fillStyle = (idx + row + col) % 3 === 0 ? '#FFB95F' : '#4FDBC8';
              ctx.fill();
            }
          }

          if (cam.zoom > 2.5) {
            const lblPos = projectPoint(roomX + halfW * 0.5, roomY + halfD * 0.5, 0.74);
            ctx.font = '600 10px "Space Mono", monospace';
            ctx.textAlign = 'center';
            ctx.fillStyle = 'rgba(218, 228, 231, 0.92)';
            ctx.fillText(roomNames[idx], lblPos[0], lblPos[1]);
          }
        }
      }
      ctx.restore();
    }

    function drawTree(tx: number, ty: number, scale = 1) {
      if (!ctx) return;
      const cam = camRef.current;
      const sh = projectPoint(tx + 0.22, ty + 0.18, 0.01);
      ctx.beginPath();
      ctx.ellipse(
        sh[0],
        sh[1],
        Math.max(4, 7 * cam.zoom * scale),
        Math.max(2.5, 4 * cam.zoom * scale),
        0,
        0,
        Math.PI * 2,
      );
      ctx.fillStyle = 'rgba(4, 10, 12, 0.35)';
      ctx.fill();

      const base = projectPoint(tx, ty, 0);
      const top = projectPoint(tx, ty, 0.72 * scale);
      ctx.strokeStyle = '#3C4947';
      ctx.lineWidth = Math.max(1.2, 1.8 * cam.zoom);
      ctx.beginPath();
      ctx.moveTo(base[0], base[1]);
      ctx.lineTo(top[0], top[1]);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(top[0], top[1], Math.max(3.2, 6.4 * cam.zoom * scale), 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(20, 184, 166, 0.28)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(79, 219, 200, 0.55)';
      ctx.lineWidth = 1;
      ctx.stroke();

      if (cam.zoom > 1.2) {
        const crown = projectPoint(tx, ty, 0.92 * scale);
        ctx.beginPath();
        ctx.arc(crown[0], crown[1], Math.max(2, 3.8 * cam.zoom * scale), 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(79, 219, 200, 0.22)';
        ctx.fill();
      }
    }

    function drawLampPost(lx: number, ly: number) {
      if (!ctx) return;
      const cam = camRef.current;
      const base = projectPoint(lx, ly, 0);
      const top = projectPoint(lx, ly, 0.9);
      const radius = Math.max(10, 18 * cam.zoom);
      const grad = ctx.createRadialGradient(base[0], base[1], 1, base[0], base[1], radius);
      grad.addColorStop(0, 'rgba(255, 185, 95, 0.22)');
      grad.addColorStop(1, 'rgba(255, 185, 95, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(base[0], base[1], radius, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = 'rgba(187, 202, 198, 0.55)';
      ctx.lineWidth = Math.max(1, 1.5 * cam.zoom);
      ctx.beginPath();
      ctx.moveTo(base[0], base[1]);
      ctx.lineTo(top[0], top[1]);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(top[0], top[1], Math.max(2, 2.6 * cam.zoom), 0, Math.PI * 2);
      ctx.fillStyle = '#FFB95F';
      ctx.fill();
    }

    function drawParkedBus(bx: number, by: number, baseZ = 0.42) {
      drawCastShadow(bx, by, 1.15, 0.46, 0.36);
      drawIsoBox(bx, by, baseZ, 1.15, 0.46, 0.36, '#FFB95F', '#B87200', '#E08F00', '#FFFFFF', 0.9);
      drawIsoBox(
        bx + 0.92,
        by + 0.06,
        baseZ + 0.14,
        0.2,
        0.34,
        0.14,
        '#0D2226',
        '#0A1A1E',
        '#14383D',
        '#4FDBC8',
        0.6,
      );
    }

    function drawParkedCar(
      cx: number,
      cy: number,
      baseZ: number,
      topCol = '#2A5963',
      sideCol = '#19383F',
      accentCol = '#4FDBC8',
    ) {
      drawIsoBox(cx, cy, baseZ, 0.42, 0.72, 0.16, topCol, sideCol, '#214750', accentCol, 0.6);
      drawIsoBox(
        cx + 0.05,
        cy + 0.14,
        baseZ + 0.16,
        0.32,
        0.38,
        0.11,
        '#0E2328',
        '#09181B',
        '#133036',
        'rgba(218, 228, 231, 0.55)',
        0.5,
      );
    }

    function drawParkBench(bx: number, by: number, horizontal: boolean, bz = 0.02) {
      const seatW = horizontal ? 0.72 : 0.28;
      const seatD = horizontal ? 0.28 : 0.72;
      drawCastShadow(bx, by, seatW, seatD, 0.24);
      // Bench frame legs
      drawIsoBox(bx + 0.04, by + 0.04, bz, 0.07, 0.07, 0.14, '#243438', '#141E21', '#1B282B');
      drawIsoBox(
        bx + seatW - 0.11,
        by + seatD - 0.11,
        bz,
        0.07,
        0.07,
        0.14,
        '#243438',
        '#141E21',
        '#1B282B',
      );
      // Warm timber seat
      drawIsoBox(
        bx,
        by,
        bz + 0.12,
        seatW,
        seatD,
        0.08,
        '#B88246',
        '#7A5228',
        '#9A6B36',
        'rgba(255, 185, 95, 0.45)',
        0.8,
      );
      // Backrest
      if (horizontal) {
        drawIsoBox(
          bx,
          by,
          bz + 0.2,
          seatW,
          0.08,
          0.16,
          '#C48D4F',
          '#82582C',
          '#A4733B',
          'rgba(255, 185, 95, 0.45)',
          0.7,
        );
      } else {
        drawIsoBox(
          bx,
          by,
          bz + 0.2,
          0.08,
          seatD,
          0.16,
          '#C48D4F',
          '#82582C',
          '#A4733B',
          'rgba(255, 185, 95, 0.45)',
          0.7,
        );
      }
    }

    function updatePins() {
      const cat = activeCategoryRef.current;
      const selId = selectedIdRef.current;
      const startId = startFacilityIdRef.current;
      for (const b of FACILITIES) {
        const el = pinRefs.current[b.id];
        if (!el) continue;
        const pinZ = b.hasClockTower
          ? b.h + 2.8
          : b.isDroneLab
            ? b.h + 1.2
            : b.isPark || b.isPond || b.isAmphitheater
              ? 1.5
              : b.h + 0.5;
        const [sx, sy] = projectPoint(b.x + b.w * 0.5, b.y + b.d * 0.5, pinZ);
        el.style.left = `${sx}px`;
        el.style.top = `${sy}px`;
        const matchesCat = cat === 'all' || b.category === cat;
        el.style.opacity = matchesCat ? '1' : '0.22';
        if (b.id === startId) {
          el.classList.add('border-dark-secondary');
          el.classList.remove('border-dark-primary', 'border-dark-outline-variant');
        } else if (b.id === selId) {
          el.classList.add('border-dark-primary');
          el.classList.remove('border-dark-secondary', 'border-dark-outline-variant');
        } else {
          el.classList.remove('border-dark-primary', 'border-dark-secondary');
          el.classList.add('border-dark-outline-variant');
        }
      }
    }

    function render() {
      if (!ctx) return;
      time += 0.016;
      const cam = camRef.current;
      const walkAnim = walkAnimRef.current;
      const { width, height } = viewportRef.current;

      if (walkAnim) {
        walkAnim.t += 0.008;
        if (walkAnim.t >= 1) {
          walkAnimRef.current = null;
        } else {
          const p = walkAnim.t;
          cam.targetX = walkAnim.sx + (walkAnim.ex - walkAnim.sx) * p;
          cam.targetY = walkAnim.sy + (walkAnim.ey - walkAnim.sy) * p;
          cam.targetZoom = 1.95;
        }
      }

      cam.x += (cam.targetX - cam.x) * 0.12;
      cam.y += (cam.targetY - cam.y) * 0.12;
      cam.zoom += (cam.targetZoom - cam.zoom) * 0.12;

      ctx.clearRect(0, 0, width, height);

      // Infinite Scroll Grid
      const gridSpan = Math.ceil(28 / Math.max(0.4, cam.zoom));
      const gxStart = Math.floor(cam.x) - gridSpan;
      const gxEnd = Math.floor(cam.x) + gridSpan;
      const gyStart = Math.floor(cam.y) - gridSpan;
      const gyEnd = Math.floor(cam.y) + gridSpan;

      ctx.strokeStyle = 'rgba(79, 219, 200, 0.06)';
      ctx.lineWidth = 1;
      for (let gx = gxStart; gx <= gxEnd; gx++) {
        const a = projectPoint(gx, gyStart, 0);
        const b = projectPoint(gx, gyEnd, 0);
        ctx.beginPath();
        ctx.moveTo(a[0], a[1]);
        ctx.lineTo(b[0], b[1]);
        ctx.stroke();
      }
      for (let gy = gyStart; gy <= gyEnd; gy++) {
        const a = projectPoint(gxStart, gy, 0);
        const b = projectPoint(gxEnd, gy, 0);
        ctx.beginPath();
        ctx.moveTo(a[0], a[1]);
        ctx.lineTo(b[0], b[1]);
        ctx.stroke();
      }

      // Grand Campus Boundary & Botanical Gardens
      drawGroundPatch(-14.5, -8.5, 30.0, 23.0, 'rgba(13, 29, 32, 0.55)', 'rgba(79, 219, 200, 0.18)');
      drawGroundPatch(-5.2, -0.4, 4.2, 2.6, 'rgba(16, 185, 129, 0.11)', 'rgba(79, 219, 200, 0.30)');
      drawGroundPatch(1.4, -0.4, 4.2, 2.6, 'rgba(16, 185, 129, 0.11)', 'rgba(79, 219, 200, 0.30)');
      drawGroundPatch(-1.2, -0.2, 2.4, 2.0, 'rgba(20, 184, 166, 0.24)', '#4FDBC8');

      // Formal Axial Boulevards + Street-level lane markings on zoom
      ctx.strokeStyle = 'rgba(79, 219, 200, 0.22)';
      ctx.lineWidth = Math.max(2, 5.2 * cam.zoom);
      for (const [start, end] of CAMPUS_AVENUES) {
        const pA = projectPoint(start[0], start[1], 0.02);
        const pB = projectPoint(end[0], end[1], 0.02);
        ctx.beginPath();
        ctx.moveTo(pA[0], pA[1]);
        ctx.lineTo(pB[0], pB[1]);
        ctx.stroke();
      }

      if (cam.zoom > 1.15) {
        ctx.save();
        ctx.strokeStyle = 'rgba(218, 228, 231, 0.28)';
        ctx.lineWidth = Math.max(1, 1.2 * cam.zoom);
        ctx.setLineDash([6, 8]);
        for (const [start, end] of CAMPUS_AVENUES) {
          const pA = projectPoint(start[0], start[1], 0.03);
          const pB = projectPoint(end[0], end[1], 0.03);
          ctx.beginPath();
          ctx.moveTo(pA[0], pA[1]);
          ctx.lineTo(pB[0], pB[1]);
          ctx.stroke();
        }
        ctx.restore();
      }

      // Glowing Navigational Route from Current Location Pin to Selected Facility
      const sel = FACILITIES.find((f) => f.id === selectedIdRef.current);
      const uPos = userPosRef.current;
      if (showRouteRef.current && sel) {
        const u = projectPoint(uPos.x, uPos.y, 0.06);
        const mid = projectPoint(sel.x + sel.w * 0.5, uPos.y, 0.06);
        const dest = projectPoint(sel.x + sel.w * 0.5, sel.y + sel.d * 0.5, 0.06);

        ctx.save();
        ctx.strokeStyle = '#4FDBC8';
        ctx.lineWidth = Math.max(2.5, 3.5 * cam.zoom);
        ctx.setLineDash([8, 6]);
        ctx.lineDashOffset = -time * 24;
        ctx.beginPath();
        ctx.moveTo(u[0], u[1]);
        ctx.lineTo(mid[0], mid[1]);
        ctx.lineTo(dest[0], dest[1]);
        ctx.stroke();
        ctx.restore();
      }

      // Sort & Render 3D Buildings with Cast Shadows
      const sorted = [...FACILITIES].sort((a, b) => a.x + a.y - (b.x + b.y));
      const interiorBlend = Math.max(0, Math.min(1, (cam.zoom - 2.0) / 1.0));
      const currentCat = activeCategoryRef.current;

      for (const b of sorted) {
        const isSelected = b.id === selectedIdRef.current;
        const matchesCat = currentCat === 'all' || b.category === currentCat;
        ctx.save();
        if (!matchesCat) ctx.globalAlpha = 0.24;

        drawCastShadow(b.x, b.y, b.w, b.d, b.h);

        if (isSelected) {
          const g0 = projectPoint(b.x - 0.3, b.y - 0.3, 0.03);
          const g1 = projectPoint(b.x + b.w + 0.3, b.y - 0.3, 0.03);
          const g2 = projectPoint(b.x + b.w + 0.3, b.y + b.d + 0.3, 0.03);
          const g3 = projectPoint(b.x - 0.3, b.y + b.d + 0.3, 0.03);
          ctx.beginPath();
          ctx.moveTo(g0[0], g0[1]);
          ctx.lineTo(g1[0], g1[1]);
          ctx.lineTo(g2[0], g2[1]);
          ctx.lineTo(g3[0], g3[1]);
          ctx.closePath();
          ctx.strokeStyle = b.accent;
          ctx.lineWidth = 2;
          ctx.stroke();
        }

        if (b.hasInterior && interiorBlend > 0.05) {
          const shellHeight = b.h * (1 - interiorBlend * 0.78);
          drawIsoBox(
            b.x,
            b.y,
            0,
            b.w,
            b.d,
            shellHeight,
            b.colorTop,
            b.colorLeft,
            b.colorRight,
            isSelected ? b.accent : 'rgba(79,219,200,0.35)',
            isSelected ? 2 : 1,
          );
          drawClassroomInterior(b, interiorBlend);
        } else if (b.isSportsComplex) {
          drawGroundPatch(b.x, b.y + 3.2, b.w, 3.6, 'rgba(16, 185, 129, 0.16)', '#4FDBC8');
          drawGroundPatch(b.x + 0.8, b.y + 3.8, b.w - 1.6, 2.4, 'rgba(20, 184, 166, 0.22)', '#FFB95F');
          drawIsoBox(
            b.x,
            b.y,
            0,
            b.w,
            2.8,
            b.h,
            b.colorTop,
            b.colorLeft,
            b.colorRight,
            isSelected ? b.accent : 'rgba(79,219,200,0.35)',
            isSelected ? 2 : 1,
          );
          drawIsoBox(
            b.x + 0.6,
            b.y + 0.4,
            b.h,
            b.w - 1.2,
            2.0,
            0.45,
            '#22525A',
            '#153439',
            '#1B444B',
            '#4FDBC8',
            1,
          );
        } else if (b.isAuditorium) {
          drawIsoBox(
            b.x,
            b.y,
            0,
            b.w,
            b.d,
            b.h * 0.65,
            b.colorTop,
            b.colorLeft,
            b.colorRight,
            isSelected ? b.accent : 'rgba(79,219,200,0.35)',
            isSelected ? 2 : 1,
          );
          drawIsoBox(
            b.x + 0.5,
            b.y + 0.5,
            b.h * 0.65,
            b.w - 1.0,
            b.d - 1.0,
            b.h * 0.45,
            '#22525A',
            '#153439',
            '#1B444B',
            '#4FDBC8',
            1.2,
          );
        } else if (b.isPark) {
          // Raised landscaped park curb
          drawIsoBox(
            b.x,
            b.y,
            0,
            b.w,
            b.d,
            0.12,
            '#13352D',
            '#0B201B',
            '#174238',
            isSelected ? b.accent : 'rgba(79, 219, 200, 0.42)',
            isSelected ? 2 : 1.2,
          );

          // Four lush lawn quadrant beds
          const pad = 0.22;
          const qW = (b.w - 1.25) * 0.5;
          const qD = (b.d - 1.15) * 0.5;
          drawIsoBox(
            b.x + pad,
            b.y + pad,
            0.12,
            qW,
            qD,
            0.05,
            '#174C3C',
            '#0F3429',
            '#144032',
            'rgba(79, 219, 200, 0.28)',
            0.7,
          );
          drawIsoBox(
            b.x + b.w - pad - qW,
            b.y + pad,
            0.12,
            qW,
            qD,
            0.05,
            '#174C3C',
            '#0F3429',
            '#144032',
            'rgba(79, 219, 200, 0.28)',
            0.7,
          );
          drawIsoBox(
            b.x + pad,
            b.y + b.d - pad - qD,
            0.12,
            qW,
            qD,
            0.05,
            '#174C3C',
            '#0F3429',
            '#144032',
            'rgba(79, 219, 200, 0.28)',
            0.7,
          );
          drawIsoBox(
            b.x + b.w - pad - qW,
            b.y + b.d - pad - qD,
            0.12,
            qW,
            qD,
            0.05,
            '#174C3C',
            '#0F3429',
            '#144032',
            'rgba(79, 219, 200, 0.28)',
            0.7,
          );

          // Cross-axial paved stone walkways & central fountain plaza
          const cx = b.x + b.w * 0.5;
          const cy = b.y + b.d * 0.5;
          drawIsoBox(
            cx - 0.38,
            b.y + 0.08,
            0.12,
            0.76,
            b.d - 0.16,
            0.03,
            '#1C2E33',
            '#132024',
            '#17272B',
            'rgba(79, 219, 200, 0.24)',
            0.6,
          );
          drawIsoBox(
            b.x + 0.08,
            cy - 0.36,
            0.12,
            b.w - 0.16,
            0.72,
            0.03,
            '#1C2E33',
            '#132024',
            '#17272B',
            'rgba(79, 219, 200, 0.24)',
            0.6,
          );
          drawIsoBox(
            cx - 1.1,
            cy - 0.95,
            0.13,
            2.2,
            1.9,
            0.04,
            '#20363B',
            '#152529',
            '#1A2E32',
            'rgba(79, 219, 200, 0.45)',
            0.9,
          );

          // Central Reflecting Fountain with animated water shimmer
          drawIsoBox(
            cx - 0.72,
            cy - 0.62,
            0.17,
            1.44,
            1.24,
            0.22,
            '#1B484F',
            '#112E33',
            '#163B42',
            '#4FDBC8',
            1.1,
          );
          const waterPulse = Math.sin(time * 2.4) * 0.04;
          drawIsoBox(
            cx - 0.58,
            cy - 0.48,
            0.34,
            1.16,
            0.96,
            0.07 + waterPulse,
            '#2AD1BC',
            '#14887A',
            '#1CA897',
            '#7FF5E6',
            0.9,
          );
          drawIsoBox(
            cx - 0.18,
            cy - 0.18,
            0.4,
            0.36,
            0.36,
            0.42,
            '#4FDBC8',
            '#16877A',
            '#22B5A3',
            '#FFFFFF',
            0.9,
          );

          // Open-air Timber Pergola / Study Gazebo on the west lawn
          const gx = b.x + 0.65;
          const gy = b.y + 1.68;
          drawIsoBox(
            gx,
            gy,
            0.14,
            1.3,
            1.25,
            0.12,
            '#2D291C',
            '#1F1C13',
            '#383222',
            'rgba(255, 185, 95, 0.5)',
            0.8,
          );
          const postCoords: [number, number][] = [
            [gx + 0.06, gy + 0.06],
            [gx + 1.14, gy + 0.06],
            [gx + 0.06, gy + 1.09],
            [gx + 1.14, gy + 1.09],
          ];
          for (const [px, py] of postCoords) {
            drawIsoBox(px, py, 0.26, 0.09, 0.09, 0.76, '#6E4C28', '#4A3219', '#5D4021');
          }
          // Pergola slatted roof
          drawIsoBox(
            gx - 0.08,
            gy - 0.08,
            1.02,
            1.46,
            1.41,
            0.13,
            '#3A3221',
            '#262015',
            '#312A1C',
            '#FFB95F',
            1.1,
          );

          // Park Benches facing walkways & fountain
          drawParkBench(cx - 0.36, cy - 1.48, true, 0.14);
          drawParkBench(cx - 0.36, cy + 1.18, true, 0.14);
          drawParkBench(cx + 1.45, cy - 0.36, false, 0.14);
          drawParkBench(cx + 1.45, cy + 0.56, false, 0.14);
          drawParkBench(b.x + 3.7, b.y + 0.75, true, 0.16);
          drawParkBench(b.x + 3.7, b.y + 3.55, true, 0.16);
        } else if (b.isPond) {
          // Aurora Reflection Pond: Campus bio-pond, boardwalk bridge & floating glass reading pier
          drawIsoBox(
            b.x,
            b.y,
            0,
            b.w,
            b.d,
            0.14,
            '#13352D',
            '#0A1E19',
            '#174238',
            isSelected ? b.accent : 'rgba(79, 219, 200, 0.48)',
            isSelected ? 2 : 1.2,
          );
          // Sunken stone pond rim & shimmering bio-water basin
          drawIsoBox(
            b.x + 0.35,
            b.y + 0.35,
            0.09,
            b.w - 0.7,
            b.d - 0.7,
            0.09,
            '#0D464F',
            '#082D33',
            '#0B3940',
            '#4FDBC8',
            1.1,
          );
          const pondShimmer = Math.sin(time * 2.1) * 0.025;
          drawIsoBox(
            b.x + 0.5,
            b.y + 0.5,
            0.16,
            b.w - 1.0,
            b.d - 1.0,
            0.04 + pondShimmer,
            '#189E8E',
            '#0F665C',
            '#137F73',
            'rgba(127, 245, 230, 0.65)',
            0.8,
          );

          // Floating lily pads & glowing lotus lanterns
          const lilyCoords: [number, number][] = [
            [b.x + 1.05, b.y + 1.15],
            [b.x + 1.85, b.y + 3.1],
            [b.x + 4.95, b.y + 0.9],
            [b.x + 5.75, b.y + 3.35],
          ];
          for (const [lx, ly] of lilyCoords) {
            drawIsoBox(lx, ly, 0.21, 0.42, 0.38, 0.03, '#10B981', '#096E4D', '#0D9468', '#4FDBC8', 0.6);
            const lantern = projectPoint(lx + 0.21, ly + 0.19, 0.28);
            ctx.beginPath();
            ctx.arc(lantern[0], lantern[1], Math.max(2, 2.2 * cam.zoom), 0, Math.PI * 2);
            ctx.fillStyle = '#FFB95F';
            ctx.fill();
          }

          // Animated koi fish gliding across the west water basin
          const koi1X = b.x + 1.55 + Math.cos(time * 0.9) * 0.62;
          const koi1Y = b.y + 2.15 + Math.sin(time * 0.9) * 0.75;
          const k1 = projectPoint(koi1X, koi1Y, 0.22);
          ctx.beginPath();
          ctx.ellipse(k1[0], k1[1], Math.max(2.6, 3.2 * cam.zoom), Math.max(1.4, 1.8 * cam.zoom), time * 0.9, 0, Math.PI * 2);
          ctx.fillStyle = '#FFB95F';
          ctx.fill();

          const koi2X = b.x + 1.65 + Math.sin(time * 0.7 + 1.4) * 0.52;
          const koi2Y = b.y + 2.2 + Math.cos(time * 0.7 + 1.4) * 0.65;
          const k2 = projectPoint(koi2X, koi2Y, 0.22);
          ctx.beginPath();
          ctx.ellipse(k2[0], k2[1], Math.max(2.2, 2.8 * cam.zoom), Math.max(1.2, 1.5 * cam.zoom), -time * 0.7, 0, Math.PI * 2);
          ctx.fillStyle = '#FF7E5F';
          ctx.fill();

          // Curved/stepped timber boardwalk footbridge spanning north-to-south
          drawIsoBox(
            b.x + 2.75,
            b.y + 0.12,
            0.22,
            0.95,
            b.d - 0.24,
            0.1,
            '#8F6235',
            '#5C3D1E',
            '#734D28',
            'rgba(255, 185, 95, 0.65)',
            0.9,
          );
          // Bridge railing posts
          for (const py of [b.y + 0.4, b.y + 1.5, b.y + 2.6, b.y + 3.8]) {
            drawIsoBox(b.x + 2.77, py, 0.32, 0.08, 0.08, 0.22, '#FFB95F', '#9E681E', '#C9892C');
            drawIsoBox(b.x + 3.6, py, 0.32, 0.08, 0.08, 0.22, '#FFB95F', '#9E681E', '#C9892C');
          }

          // Floating Glass & Timber Study Pier over the East Basin
          const px = b.x + 4.15;
          const py = b.y + 1.25;
          drawIsoBox(
            px,
            py,
            0.22,
            2.1,
            1.95,
            0.12,
            '#7C542D',
            '#4F341B',
            '#664423',
            '#FFB95F',
            1.0,
          );
          // Pier canopy posts & translucent glass roof
          for (const [cxp, cyp] of [
            [px + 0.1, py + 0.1],
            [px + 1.9, py + 0.1],
            [px + 0.1, py + 1.75],
            [px + 1.9, py + 1.75],
          ]) {
            drawIsoBox(cxp, cyp, 0.34, 0.09, 0.09, 0.72, '#4FDBC8', '#155E56', '#218A7E');
          }
          drawIsoBox(
            px + 0.02,
            py + 0.02,
            1.06,
            2.06,
            1.91,
            0.09,
            'rgba(79, 219, 200, 0.45)',
            'rgba(20, 184, 166, 0.35)',
            'rgba(45, 212, 191, 0.4)',
            '#4FDBC8',
            1.1,
          );
          drawParkBench(px + 0.68, py + 0.75, true, 0.34);
        } else if (b.isDroneLab) {
          // AeroDrone & Fab Lab: Geodesic Makerspace Dome + Outdoor Autonomous Drone Flight Pad
          drawIsoBox(
            b.x,
            b.y,
            0,
            3.5,
            b.d,
            b.h,
            b.colorTop,
            b.colorLeft,
            b.colorRight,
            isSelected ? b.accent : 'rgba(79,219,200,0.45)',
            isSelected ? 2 : 1.1,
          );
          // Geodesic skylight dome tiers on makerspace roof
          drawIsoBox(
            b.x + 0.55,
            b.y + 0.55,
            b.h,
            2.4,
            2.3,
            0.38,
            '#1D4E59',
            '#113038',
            '#163F48',
            '#4FDBC8',
            1.0,
          );
          drawIsoBox(
            b.x + 0.95,
            b.y + 0.95,
            b.h + 0.38,
            1.6,
            1.5,
            0.35,
            'rgba(79, 219, 200, 0.42)',
            'rgba(20, 184, 166, 0.34)',
            'rgba(37, 191, 173, 0.38)',
            '#7FF5E6',
            1.1,
          );

          // Outdoor Autonomous Drone Flight Pad on the east wing
          const padX = b.x + 3.7;
          const padY = b.y + 0.2;
          const padW = b.w - 3.7;
          const padD = b.d - 0.4;
          drawIsoBox(
            padX,
            padY,
            0,
            padW,
            padD,
            0.38,
            '#142930',
            '#0B191E',
            '#102127',
            '#4FDBC8',
            1.2,
          );
          // Helipad ring & beacon corners
          const padCenter = projectPoint(padX + padW * 0.5, padY + padD * 0.5, 0.4);
          ctx.beginPath();
          ctx.ellipse(
            padCenter[0],
            padCenter[1],
            Math.max(10, 20 * cam.zoom),
            Math.max(6, 11 * cam.zoom),
            0,
            0,
            Math.PI * 2,
          );
          ctx.strokeStyle = '#FFB95F';
          ctx.lineWidth = Math.max(1.4, 1.8 * cam.zoom);
          ctx.stroke();

          // Live hovering autonomous quadcopter drone bobbing above flight pad
          const hoverZ = 1.28 + Math.sin(time * 3.2) * 0.16;
          const dcx = padX + padW * 0.5 - 0.18;
          const dcy = padY + padD * 0.5 - 0.18;
          drawIsoBox(dcx, dcy, hoverZ, 0.36, 0.36, 0.12, '#4FDBC8', '#158074', '#22B5A3', '#FFFFFF', 0.9);
          for (const [rx, ry] of [
            [dcx - 0.18, dcy - 0.18],
            [dcx + 0.42, dcy - 0.18],
            [dcx - 0.18, dcy + 0.42],
            [dcx + 0.42, dcy + 0.42],
          ]) {
            const rotor = projectPoint(rx, ry, hoverZ + 0.14);
            ctx.beginPath();
            ctx.arc(rotor[0], rotor[1], Math.max(2.4, 3.4 * cam.zoom), 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(255, 185, 95, 0.78)';
            ctx.fill();
          }
        } else if (b.isAmphitheater) {
          // Starlight Amphitheater: Tiered stone seating bowl + glowing acoustic stage halo
          drawIsoBox(
            b.x,
            b.y,
            0,
            b.w,
            b.d,
            0.22,
            '#1D2830',
            '#11191E',
            '#162026',
            isSelected ? b.accent : 'rgba(255, 185, 95, 0.45)',
            isSelected ? 2 : 1.1,
          );
          // Three descending seating terraces along north side
          drawIsoBox(
            b.x + 0.25,
            b.y + 0.18,
            0.22,
            b.w - 0.5,
            1.15,
            0.24,
            '#24333D',
            '#162027',
            '#1C2932',
            'rgba(255, 185, 95, 0.4)',
            0.8,
          );
          drawIsoBox(
            b.x + 0.55,
            b.y + 0.25,
            0.46,
            b.w - 1.1,
            0.78,
            0.22,
            '#2B3D48',
            '#1A262E',
            '#22313B',
            'rgba(255, 185, 95, 0.5)',
            0.8,
          );
          drawIsoBox(
            b.x + 0.9,
            b.y + 0.3,
            0.68,
            b.w - 1.8,
            0.46,
            0.2,
            '#334854',
            '#202E36',
            '#283944',
            '#FFB95F',
            0.9,
          );

          // Illuminated Performance Stage & Acoustic Halo Arch on south edge
          const stX = b.x + 1.15;
          const stY = b.y + 1.42;
          drawIsoBox(stX, stY, 0.22, b.w - 2.3, 0.62, 0.18, '#163D44', '#0E282D', '#123238', '#4FDBC8', 1.0);
          drawIsoBox(stX + 0.08, stY + 0.1, 0.4, 0.1, 0.1, 0.68, '#FFB95F', '#9E681E', '#C9892C');
          drawIsoBox(stX + b.w - 2.48, stY + 0.1, 0.4, 0.1, 0.1, 0.68, '#FFB95F', '#9E681E', '#C9892C');
          drawIsoBox(
            stX + 0.04,
            stY + 0.06,
            1.08,
            b.w - 2.38,
            0.18,
            0.1,
            '#FFB95F',
            '#A66D1C',
            '#D48F2A',
            '#FFFFFF',
            0.9,
          );
        } else {
          drawIsoBox(
            b.x,
            b.y,
            0,
            b.w,
            b.d,
            b.h,
            b.colorTop,
            b.colorLeft,
            b.colorRight,
            isSelected ? b.accent : 'rgba(79,219,200,0.3)',
            isSelected ? 2 : 1,
          );

          if (b.h > 1.2) {
            const floors = Math.floor(b.h / 0.72);
            for (let fl = 1; fl <= floors; fl++) {
              const wz = fl * 0.62;
              const w1 = projectPoint(b.x + 0.25, b.y + b.d, wz);
              const w2 = projectPoint(b.x + b.w - 0.25, b.y + b.d, wz);
              const w3 = projectPoint(b.x + b.w, b.y + b.d - 0.25, wz);
              const w4 = projectPoint(b.x + b.w, b.y + 0.25, wz);
              ctx.strokeStyle =
                b.category === 'dorm' ? 'rgba(255, 185, 95, 0.48)' : 'rgba(79, 219, 200, 0.36)';
              ctx.lineWidth = Math.max(1.4, 2.0 * cam.zoom);
              ctx.beginPath();
              ctx.moveTo(w1[0], w1[1]);
              ctx.lineTo(w2[0], w2[1]);
              ctx.stroke();
              ctx.beginPath();
              ctx.moveTo(w3[0], w3[1]);
              ctx.lineTo(w4[0], w4[1]);
              ctx.stroke();
            }
          }

          if (b.hasClockTower) {
            drawIsoBox(
              b.x + b.w * 0.5 - 0.6,
              b.y + b.d * 0.5 - 0.6,
              b.h,
              1.2,
              1.2,
              2.2,
              '#22525A',
              '#153439',
              '#1B444B',
              '#4FDBC8',
              1.4,
            );
            drawIsoBox(
              b.x + b.w * 0.5 - 0.25,
              b.y + b.d * 0.5 - 0.25,
              b.h + 2.2,
              0.5,
              0.5,
              0.9,
              '#4FDBC8',
              '#14B8A6',
              '#25BFAD',
              '#FFFFFF',
              1,
            );
          } else if (b.category === 'academic' || b.category === 'dorm') {
            drawIsoBox(
              b.x + 0.5,
              b.y + 0.5,
              b.h,
              b.w - 1.0,
              b.d - 1.0,
              0.32,
              b.colorRight,
              b.colorLeft,
              b.colorTop,
              isSelected ? b.accent : 'rgba(79,219,200,0.25)',
              1,
            );
          }

          if (b.category === 'parking') {
            if (b.parkingRole === 'faculty') {
              // Senators Crest Court: Lecturers & Professors Solar-Canopy Wing
              // Security gatehouse kiosk & boom arm at north entrance
              drawIsoBox(
                b.x + 0.35,
                b.y + 0.25,
                b.h,
                0.75,
                0.65,
                0.55,
                '#224C54',
                '#143036',
                '#1B3E45',
                '#4FDBC8',
                1.0,
              );
              const gateA = projectPoint(b.x + 1.15, b.y + 0.52, b.h + 0.25);
              const gateB = projectPoint(b.x + 2.35, b.y + 0.52, b.h + 0.25);
              ctx.strokeStyle = '#FFB95F';
              ctx.lineWidth = Math.max(1.8, 2.2 * cam.zoom);
              ctx.beginPath();
              ctx.moveTo(gateA[0], gateA[1]);
              ctx.lineTo(gateB[0], gateB[1]);
              ctx.stroke();

              // Reserved lecturer bay stripes (two rows)
              ctx.strokeStyle = 'rgba(79, 219, 200, 0.65)';
              ctx.lineWidth = 1.2;
              for (let s = 1.6; s < b.w - 0.5; s += 0.8) {
                const n1 = projectPoint(b.x + s, b.y + 0.45, b.h + 0.02);
                const n2 = projectPoint(b.x + s, b.y + 1.45, b.h + 0.02);
                ctx.beginPath();
                ctx.moveTo(n1[0], n1[1]);
                ctx.lineTo(n2[0], n2[1]);
                ctx.stroke();

                const s1 = projectPoint(b.x + s, b.y + 2.65, b.h + 0.02);
                const s2 = projectPoint(b.x + s, b.y + 3.65, b.h + 0.02);
                ctx.beginPath();
                ctx.moveTo(s1[0], s1[1]);
                ctx.lineTo(s2[0], s2[1]);
                ctx.stroke();
              }

              // Parked faculty sedans in reserved bays
              drawParkedCar(b.x + 1.78, b.y + 0.58, b.h, '#2B616C', '#183A42', '#4FDBC8');
              drawParkedCar(b.x + 3.38, b.y + 0.58, b.h, '#455A64', '#263238', '#4FDBC8');
              drawParkedCar(b.x + 4.98, b.y + 0.58, b.h, '#2B616C', '#183A42', '#4FDBC8');
              drawParkedCar(b.x + 2.58, b.y + 2.78, b.h, '#52442B', '#332919', '#FFB95F');
              drawParkedCar(b.x + 4.18, b.y + 2.78, b.h, '#2B616C', '#183A42', '#4FDBC8');
              drawParkedCar(b.x + 5.78, b.y + 2.78, b.h, '#3D4F58', '#222E34', '#4FDBC8');

              // Solar Carport Canopy pillars + elevated solar roof over South Lecturer row
              const canopyY = b.y + 2.55;
              const canopyW = b.w - 2.0;
              for (const px of [b.x + 1.55, b.x + 1.55 + canopyW * 0.5, b.x + 1.45 + canopyW]) {
                drawIsoBox(px, canopyY + 0.55, b.h, 0.1, 0.1, 0.68, '#3C4947', '#242C2B', '#2F3A38');
              }
              drawIsoBox(
                b.x + 1.4,
                canopyY,
                b.h + 0.68,
                canopyW,
                1.25,
                0.09,
                '#173D47',
                '#0E282F',
                '#12333B',
                '#4FDBC8',
                1.0,
              );
            } else {
              // Vanguard Motor Court: Expanded Student Vehicles, Two-Wheeler Deck & Shuttle Terminal
              // Left Zone: Student Four-Wheeler & EV Charging Bays
              ctx.strokeStyle = 'rgba(255, 185, 95, 0.6)';
              ctx.lineWidth = 1.2;
              for (let s = 0.55; s < 6.35; s += 0.78) {
                const r1 = projectPoint(b.x + s, b.y + 0.35, b.h + 0.02);
                const r2 = projectPoint(b.x + s, b.y + 1.35, b.h + 0.02);
                ctx.beginPath();
                ctx.moveTo(r1[0], r1[1]);
                ctx.lineTo(r2[0], r2[1]);
                ctx.stroke();

                const r3 = projectPoint(b.x + s, b.y + 1.95, b.h + 0.02);
                const r4 = projectPoint(b.x + s, b.y + 2.95, b.h + 0.02);
                ctx.beginPath();
                ctx.moveTo(r3[0], r3[1]);
                ctx.lineTo(r4[0], r4[1]);
                ctx.stroke();
              }

              // EV Charging Spine between student car rows
              drawIsoBox(
                b.x + 0.55,
                b.y + 1.5,
                b.h,
                5.7,
                0.3,
                0.28,
                '#1D3C42',
                '#13282C',
                '#183338',
                '#FFB95F',
                0.9,
              );

              // Parked student cars
              drawParkedCar(b.x + 0.72, b.y + 0.48, b.h, '#375A63', '#1E353B', '#FFB95F');
              drawParkedCar(b.x + 2.28, b.y + 0.48, b.h, '#4B5B63', '#293338', '#4FDBC8');
              drawParkedCar(b.x + 3.84, b.y + 0.48, b.h, '#5A4728', '#382B18', '#FFB95F');
              drawParkedCar(b.x + 1.5, b.y + 2.08, b.h, '#2C5C66', '#18363D', '#4FDBC8');
              drawParkedCar(b.x + 3.06, b.y + 2.08, b.h, '#44535B', '#242F35', '#FFB95F');
              drawParkedCar(b.x + 4.62, b.y + 2.08, b.h, '#2C5C66', '#18363D', '#4FDBC8');

              // Right Zone: Covered Student Two-Wheeler & Scooter Wing
              drawIsoBox(
                b.x + 6.75,
                b.y + 0.35,
                b.h,
                3.55,
                2.55,
                0.04,
                '#1A2E33',
                '#111F23',
                '#15272B',
                'rgba(79, 219, 200, 0.45)',
                0.8,
              );
              ctx.strokeStyle = 'rgba(79, 219, 200, 0.45)';
              ctx.lineWidth = 1;
              for (let m = 7.1; m < 10.1; m += 0.42) {
                const m1 = projectPoint(b.x + m, b.y + 0.55, b.h + 0.05);
                const m2 = projectPoint(b.x + m, b.y + 1.25, b.h + 0.05);
                ctx.beginPath();
                ctx.moveTo(m1[0], m1[1]);
                ctx.lineTo(m2[0], m2[1]);
                ctx.stroke();

                const m3 = projectPoint(b.x + m, b.y + 1.85, b.h + 0.05);
                const m4 = projectPoint(b.x + m, b.y + 2.55, b.h + 0.05);
                ctx.beginPath();
                ctx.moveTo(m3[0], m3[1]);
                ctx.lineTo(m4[0], m4[1]);
                ctx.stroke();
              }
              // Two-wheeler shade canopy
              drawIsoBox(
                b.x + 6.9,
                b.y + 0.5,
                b.h + 0.58,
                3.25,
                2.2,
                0.08,
                '#29352E',
                '#19221D',
                '#212C26',
                'rgba(255, 185, 95, 0.65)',
                0.9,
              );

              // South Shuttle Bus Dock
              drawParkedBus(b.x + 1.0, b.y + 3.55, b.h);
              drawParkedBus(b.x + 3.6, b.y + 3.55, b.h);
              drawParkedBus(b.x + 6.2, b.y + 3.55, b.h);
            }
          }
        }
        ctx.restore();
      }

      // College benches along the central botanical gardens
      drawParkBench(-4.1, 2.02, true, 0.02);
      drawParkBench(-2.3, 2.02, true, 0.02);
      drawParkBench(2.3, 2.02, true, 0.02);
      drawParkBench(4.1, 2.02, true, 0.02);

      for (const [tx, ty] of CAMPUS_TREES) {
        drawTree(tx, ty, 1.0);
      }

      if (cam.zoom > 1.05) {
        for (const [lx, ly] of CAMPUS_LAMP_POSTS) {
          drawLampPost(lx, ly);
        }
      }

      // Interactive Draggable Current Location Pin (Amber Beacon)
      const uScreen = projectPoint(uPos.x, uPos.y, 0.14);
      const pulse = 10 + Math.sin(time * 3.5) * 3;
      ctx.beginPath();
      ctx.arc(uScreen[0], uScreen[1], pulse, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 185, 95, 0.28)';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(uScreen[0], uScreen[1], 5.5, 0, Math.PI * 2);
      ctx.fillStyle = '#FFB95F';
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      updatePins();
      if (zoomReadoutRef.current) {
        zoomReadoutRef.current.textContent = `${cam.zoom.toFixed(2)}x`;
      }

      const nextTier = getZoomTier(cam.targetZoom);
      if (nextTier !== zoomTierRef.current) {
        zoomTierRef.current = nextTier;
        setZoomTier(nextTier);
      }

      rafId = requestAnimationFrame(render);
    }

    resize();
    window.addEventListener('resize', resize);
    rafId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, [projectPoint]);

  // Canvas pointer & wheel interactions
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    function handlePointerDown(e: PointerEvent) {
      if (!canvas) return;
      const uPos = userPosRef.current;
      const uScreen = projectPoint(uPos.x, uPos.y, 0.14);
      if (Math.hypot(e.clientX - uScreen[0], e.clientY - uScreen[1]) < 18) {
        isDraggingStartPinRef.current = true;
        canvas.style.cursor = 'grabbing';
        canvas.setPointerCapture(e.pointerId);
        return;
      }
      draggingRef.current = true;
      didDragRef.current = false;
      walkAnimRef.current = null;
      lastPointerRef.current = { x: e.clientX, y: e.clientY };
      canvas.setPointerCapture(e.pointerId);
    }

    function handlePointerMove(e: PointerEvent) {
      if (isDraggingStartPinRef.current) {
        const pt = screenToWorld(e.clientX, e.clientY);
        updateStartPin(pt.x, pt.y);
        return;
      }
      if (!draggingRef.current) return;
      const moveDist = Math.hypot(
        e.clientX - lastPointerRef.current.x,
        e.clientY - lastPointerRef.current.y,
      );
      if (moveDist > 3) didDragRef.current = true;
      const cam = camRef.current;
      const dx = (e.clientX - lastPointerRef.current.x) / (44 * cam.zoom);
      const dy = (e.clientY - lastPointerRef.current.y) / (44 * cam.zoom);
      cam.targetX -= dx * 0.577 + dy;
      cam.targetY -= dy - dx * 0.577;
      lastPointerRef.current = { x: e.clientX, y: e.clientY };
    }

    function handlePointerUp(e: PointerEvent) {
      if (!canvas) return;
      if (isDraggingStartPinRef.current) {
        isDraggingStartPinRef.current = false;
        canvas.style.cursor = isPlacingRef.current ? 'crosshair' : 'grab';
        persistStartPin(userPosRef.current.x, userPosRef.current.y, null);
        return;
      }
      if (!didDragRef.current) {
        const pt = screenToWorld(e.clientX, e.clientY);
        if (isPlacingRef.current) {
          updateStartPin(pt.x, pt.y, null, true);
          isPlacingRef.current = false;
          setIsPlacingStartPin(false);
          canvas.style.cursor = 'grab';
        } else {
          // Allow clicking directly on a building footprint to select it
          const clickedBuilding = FACILITIES.find(
            (b) => pt.x >= b.x && pt.x <= b.x + b.w && pt.y >= b.y && pt.y <= b.y + b.d,
          );
          if (clickedBuilding) {
            selectFacility(clickedBuilding.id, false);
          }
        }
      }
      draggingRef.current = false;
    }

    function handleDblClick(e: MouseEvent) {
      const pt = screenToWorld(e.clientX, e.clientY);
      updateStartPin(pt.x, pt.y, null, true);
    }

    function handleWheel(e: WheelEvent) {
      e.preventDefault();
      walkAnimRef.current = null;
      const cam = camRef.current;
      const before = screenToWorld(e.clientX, e.clientY);
      const factor = e.deltaY < 0 ? 1.14 : 0.88;
      const nextZoom = Math.max(0.4, Math.min(4.8, cam.targetZoom * factor));
      cam.targetZoom = nextZoom;
      cam.targetX += (before.x - cam.targetX) * 0.14;
      cam.targetY += (before.y - cam.targetY) * 0.14;
    }

    canvas.addEventListener('pointerdown', handlePointerDown);
    canvas.addEventListener('pointermove', handlePointerMove);
    canvas.addEventListener('pointerup', handlePointerUp);
    canvas.addEventListener('dblclick', handleDblClick);
    canvas.addEventListener('wheel', handleWheel, { passive: false });

    return () => {
      canvas.removeEventListener('pointerdown', handlePointerDown);
      canvas.removeEventListener('pointermove', handlePointerMove);
      canvas.removeEventListener('pointerup', handlePointerUp);
      canvas.removeEventListener('dblclick', handleDblClick);
      canvas.removeEventListener('wheel', handleWheel);
    };
  }, [persistStartPin, projectPoint, screenToWorld, selectFacility, updateStartPin]);

  const sortedFacilities = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return FACILITIES.filter((f) => {
      if (startFacilityId && f.id === startFacilityId) return false;
      const catOk = activeCategory === 'all' || f.category === activeCategory;
      const qOk =
        !q ||
        f.name.toLowerCase().includes(q) ||
        f.sector.toLowerCase().includes(q) ||
        f.desc.toLowerCase().includes(q) ||
        (f.rooms && f.rooms.some((r) => r.toLowerCase().includes(q)));
      return catOk && qOk;
    })
      .map((f) => ({
        facility: f,
        dist: getDistanceInfo(f, userPos.x, userPos.y),
      }))
      .sort((a, b) => a.dist.meters - b.dist.meters);
  }, [activeCategory, searchQuery, startFacilityId, userPos.x, userPos.y]);

  const selectedFacility = useMemo(
    () => FACILITIES.find((f) => f.id === selectedId) || FACILITIES[0],
    [selectedId],
  );

  const selectedDistance = useMemo(
    () => getDistanceInfo(selectedFacility, userPos.x, userPos.y),
    [selectedFacility, userPos.x, userPos.y],
  );

  const startFacility = useMemo(
    () => (startFacilityId ? FACILITIES.find((f) => f.id === startFacilityId) || null : null),
    [startFacilityId],
  );

  const startLabel = useMemo(() => {
    if (startFacility) return `Start: ${startFacility.name}`;
    return `Start: ${getNearestZoneLabel(userPos.x, userPos.y)}`;
  }, [startFacility, userPos.x, userPos.y]);

  function handleZoomPreset(targetZoom: number, tier: ZoomTier) {
    walkAnimRef.current = null;
    camRef.current.targetZoom = targetZoom;
    zoomTierRef.current = tier;
    setZoomTier(tier);
  }

  function handleZoomStep(multiplier: number) {
    walkAnimRef.current = null;
    const next = Math.max(0.4, Math.min(4.8, camRef.current.targetZoom * multiplier));
    camRef.current.targetZoom = next;
    const tier = getZoomTier(next);
    zoomTierRef.current = tier;
    setZoomTier(tier);
  }

  function handleResetCamera() {
    walkAnimRef.current = null;
    camRef.current.targetX = -0.5;
    camRef.current.targetY = 1.2;
    camRef.current.targetZoom = 0.58;
    zoomTierRef.current = 'macro';
    setZoomTier('macro');
  }

  function handleZoomInterior() {
    walkAnimRef.current = null;
    camRef.current.targetX = selectedFacility.x + selectedFacility.w * 0.5;
    camRef.current.targetY = selectedFacility.y + selectedFacility.d * 0.5;
    const targetZoom = selectedFacility.hasInterior ? 3.85 : 2.0;
    camRef.current.targetZoom = targetZoom;
    const tier = getZoomTier(targetZoom);
    zoomTierRef.current = tier;
    setZoomTier(tier);
  }

  function handleWalkRoute() {
    showRouteRef.current = true;
    walkAnimRef.current = {
      sx: userPosRef.current.x,
      sy: userPosRef.current.y,
      ex: selectedFacility.x + selectedFacility.w * 0.5,
      ey: selectedFacility.y + selectedFacility.d * 0.5,
      t: 0,
    };
  }

  function handleSetBuildingStart() {
    chooseStartFacility(selectedFacility.id);
  }

  function handleToggleDropPin() {
    setStartMenuOpen(false);
    setIsPlacingStartPin((prev) => {
      const next = !prev;
      if (canvasRef.current) {
        canvasRef.current.style.cursor = next ? 'crosshair' : 'grab';
      }
      return next;
    });
  }

  function flashToast(msg: string) {
    setActionToast(msg);
    window.setTimeout(() => {
      setActionToast((cur) => (cur === msg ? '' : cur));
    }, 3500);
  }

  async function handleCheckInToggle() {
    if (!user) {
      setGuestPromptMsg('Sign in with Google to check in and save data.');
      return;
    }
    setGuestPromptMsg('');
    setDbBusy(true);
    try {
      const next = await toggleCheckIn(user, selectedFacility.id);
      setCheckedInFacilityId(next);
      flashToast(
        next === selectedFacility.id
          ? `Checked in at ${selectedFacility.name}`
          : `Checked out from ${selectedFacility.name}`,
      );
    } finally {
      setDbBusy(false);
    }
  }

  async function handleBookmarkToggle() {
    if (!user) {
      setGuestPromptMsg('Sign in with Google to bookmark buildings.');
      return;
    }
    setGuestPromptMsg('');
    setDbBusy(true);
    const wasBookmarked = bookmarkedIds.has(selectedFacility.id);
    try {
      await toggleBookmark(user, selectedFacility.id, wasBookmarked);
      flashToast(
        wasBookmarked
          ? `Removed ${selectedFacility.name} from Saved`
          : `Marked ${selectedFacility.name} in Saved & Reports`,
      );
    } finally {
      setDbBusy(false);
    }
  }

  async function handlePostNote(e: FormEvent) {
    e.preventDefault();
    if (!user) {
      setGuestPromptMsg('Sign in with Google to post a building report.');
      return;
    }
    if (noteDraft.trim().length < 2) return;
    setGuestPromptMsg('');
    setDbBusy(true);
    try {
      await postCampusNote(user, campusId, selectedFacility.id, noteDraft);
      setNoteDraft('');
      setNoticesOpen(true);
      flashToast(`Report saved for ${selectedFacility.name}`);
    } finally {
      setDbBusy(false);
    }
  }

  async function handleDeleteNote(noteId: string) {
    if (!user) return;
    setDbBusy(true);
    try {
      await deleteCampusNote(noteId);
      flashToast('Report deleted');
    } finally {
      setDbBusy(false);
    }
  }

  async function handleInlineGoogleSignIn() {
    setGuestPromptMsg('');
    try {
      await onGoogleSignIn(campusId);
    } catch {
      setGuestPromptMsg('Sign-in was cancelled. Try again to enable cloud sync.');
    }
  }

  const inspectorTitle =
    zoomTier === 'classroom' && selectedFacility.hasInterior && selectedFacility.roomName
      ? selectedFacility.roomName
      : selectedFacility.name;

  const selectedLiveCheckIns = liveCheckIns[selectedFacility.id] || 0;
  const isCheckedInSelected = checkedInFacilityId === selectedFacility.id;
  const isBookmarkedSelected = bookmarkedIds.has(selectedFacility.id);

  return (
    <main className="relative min-h-screen w-full overflow-hidden bg-dark-surface text-dark-on-surface">
      {/* Full-Bleed 3D Isometric Campus Canvas */}
      <canvas
        ref={canvasRef}
        id="campus-canvas"
        className="fixed inset-0 w-full h-full block"
        aria-label="Interactive 3D isometric campus map of Nova Polytechnic"
      />

      {/* Dynamic Floating 3D Location Tags Container */}
      <div id="map-pins-layer" className="fixed inset-0 pointer-events-none z-10 overflow-hidden">
        {FACILITIES.map((b) => {
          const isStart = b.id === startFacilityId;
          const isBookmarked = bookmarkedIds.has(b.id);
          return (
            <button
              key={b.id}
              ref={(el) => {
                pinRefs.current[b.id] = el;
              }}
              type="button"
              onClick={() => selectFacility(b.id, true)}
              className="pointer-events-auto absolute -translate-x-1/2 -translate-y-full rounded-full bg-dark-surface-container/90 backdrop-blur-md border border-dark-outline-variant px-gutter-sm py-gutter-xs flex items-center gap-gutter-xs shadow-lg hover:border-dark-primary transition-colors duration-state-change cursor-pointer"
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  isStart || b.status === 'BUSY' ? 'bg-dark-secondary' : 'bg-dark-primary'
                }`}
                aria-hidden="true"
              />
              <span className="font-label text-label-sm text-dark-on-surface whitespace-nowrap">
                {b.name}
              </span>
              {isBookmarked && (
                <span
                  className="material-symbols-outlined text-label-sm text-dark-secondary"
                  aria-label="Marked"
                >
                  bookmark
                </span>
              )}
              {isStart && (
                <span className="font-mono text-mono-sm text-dark-secondary whitespace-nowrap">
                  · Start
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* TOP-LEFT HUD: Brand Pill, Search & Category Chips */}
      <header className="fixed top-gutter-md left-gutter-md right-gutter-md md:top-gutter-lg md:left-gutter-lg md:right-auto z-20 flex flex-col gap-gutter-sm max-w-xl pointer-events-none">
        <div className="flex flex-wrap sm:flex-nowrap items-center gap-gutter-sm pointer-events-auto">
          {/* Brand & Back to Sign-In */}
          <button
            type="button"
            onClick={onBackToSignIn}
            aria-label="Back to Campus Verse Sign In"
            className="inline-flex items-center gap-gutter-sm rounded-full bg-dark-surface-container/90 backdrop-blur-md border border-dark-outline-variant px-gutter-md py-gutter-sm hover:border-dark-primary transition-colors duration-state-change cursor-pointer shrink-0"
          >
            <span className="material-symbols-outlined text-title-md text-dark-primary" aria-hidden="true">
              deployed_code
            </span>
            <span className="font-headline text-label-lg text-dark-on-surface whitespace-nowrap">
              Campus Verse
            </span>
          </button>

          {/* Search Capsule */}
          <div className="relative flex-1 min-w-52 sm:min-w-72">
            <label className="relative flex items-center w-full">
              <span className="sr-only">Search campus facilities</span>
              <span
                aria-hidden="true"
                className="material-symbols-outlined text-title-md text-dark-primary absolute left-gutter-md pointer-events-none"
              >
                search
              </span>
              <input
                id="hud-search"
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search buildings, rooms, dining..."
                className="w-full rounded-full bg-dark-surface-container/90 backdrop-blur-md border border-dark-outline-variant pl-11 pr-gutter-md py-gutter-sm font-body text-body-md text-dark-on-surface placeholder:text-dark-outline focus:border-dark-primary focus:ring-1 focus:ring-dark-primary focus:outline-none transition-colors duration-state-change"
              />
            </label>
          </div>
        </div>

        {/* Category Filter Chips */}
        <nav aria-label="Facility categories" className="flex flex-wrap items-center gap-gutter-xs pointer-events-auto">
          {CATEGORY_FILTERS.map((cat) => {
            const isActive = activeCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setActiveCategory(cat.id)}
                className={
                  isActive
                    ? 'rounded-full bg-dark-primary text-dark-on-primary px-gutter-md py-gutter-xs font-label text-label-md transition-colors duration-state-change whitespace-nowrap shrink-0 cursor-pointer'
                    : 'rounded-full bg-dark-surface-container/90 backdrop-blur-md border border-dark-outline-variant text-dark-on-surface-variant hover:text-dark-on-surface hover:border-dark-primary px-gutter-md py-gutter-xs font-label text-label-md transition-colors duration-state-change whitespace-nowrap shrink-0 cursor-pointer'
                }
              >
                {cat.label}
              </button>
            );
          })}
        </nav>
      </header>

      {/* RIGHT HUD: Collapsible Interactive Directory & Selected Facility Inspector */}
      <aside
        aria-label="Campus facility directory"
        className="fixed bottom-16 right-gutter-md left-gutter-md md:left-auto md:top-gutter-lg md:right-gutter-lg md:bottom-gutter-lg z-20 flex flex-col gap-gutter-md md:w-80 pointer-events-none max-h-[52vh] md:max-h-none justify-end md:justify-start"
      >
        {/* Directory Toggle & Header */}
        <div className="hidden md:flex rounded-xl bg-dark-surface-container/90 backdrop-blur-md border border-dark-outline-variant p-gutter-md flex-col gap-gutter-md pointer-events-auto max-h-full overflow-hidden">
          <div className="flex items-center justify-between gap-gutter-sm">
            <div className="flex items-center gap-gutter-sm">
              <span className="material-symbols-outlined text-title-md text-dark-primary" aria-hidden="true">
                apartment
              </span>
              <h2 className="font-headline text-title-md text-dark-on-surface whitespace-nowrap">
                Nearby Facilities
              </h2>
            </div>
            <div className="flex items-center gap-gutter-xs">
              <span
                id="directory-count"
                role="status"
                className="inline-flex items-center justify-center rounded-full bg-dark-primary/15 border border-dark-primary/30 text-dark-primary px-gutter-sm py-gutter-xs font-mono text-mono-sm tabular-nums"
              >
                <span>{sortedFacilities.length}</span>
              </span>
              <button
                id="toggle-directory-btn"
                type="button"
                onClick={() => setDirectoryCollapsed((prev) => !prev)}
                aria-label={directoryCollapsed ? 'Expand directory' : 'Collapse directory'}
                aria-expanded={!directoryCollapsed}
                className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-dark-surface-container-high text-dark-on-surface border border-dark-outline-variant transition-colors duration-state-change hover:bg-dark-surface-bright hover:text-dark-primary cursor-pointer"
              >
                <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                  {directoryCollapsed ? 'expand_more' : 'expand_less'}
                </span>
              </button>
            </div>
          </div>

          {/* Directory Mode Switcher: Nearby Places vs Saved Marks & Submitted Reports */}
          {!directoryCollapsed && (
            <div className="grid grid-cols-2 gap-gutter-xs rounded-md bg-dark-surface-container-low p-gutter-xs border border-dark-outline-variant">
              <button
                type="button"
                onClick={() => setDirectoryTab('nearby')}
                className={`rounded-sm px-gutter-sm py-gutter-xs font-label text-label-sm transition-colors cursor-pointer ${
                  directoryTab === 'nearby'
                    ? 'bg-dark-primary text-dark-on-primary'
                    : 'text-dark-on-surface-variant hover:text-dark-on-surface'
                }`}
              >
                Nearby ({sortedFacilities.length})
              </button>
              <button
                type="button"
                onClick={() => setDirectoryTab('activity')}
                className={`rounded-sm px-gutter-sm py-gutter-xs font-label text-label-sm transition-colors cursor-pointer ${
                  directoryTab === 'activity'
                    ? 'bg-dark-primary text-dark-on-primary'
                    : 'text-dark-on-surface-variant hover:text-dark-on-surface'
                }`}
              >
                Saved &amp; Reports ({bookmarkedIds.size + myNotes.length})
              </button>
            </div>
          )}

          {/* Scrollable Facility List OR User Marks & Submitted Reports */}
          {!directoryCollapsed && directoryTab === 'nearby' && (
            <div id="directory-list" className="flex flex-col gap-gutter-sm overflow-y-auto pr-gutter-xs">
              {sortedFacilities.length === 0 ? (
                <div className="rounded-md border border-dark-outline-variant bg-dark-surface-container-low p-gutter-md text-center">
                  <p className="font-body text-body-md text-dark-on-surface-variant">
                    No facilities match your filter.
                  </p>
                </div>
              ) : (
                sortedFacilities.map(({ facility, dist }) => {
                  const isSelected = facility.id === selectedId;
                  const isMarked = bookmarkedIds.has(facility.id);
                  const isCheckedHere = checkedInFacilityId === facility.id;
                  return (
                    <div
                      key={facility.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => selectFacility(facility.id, true)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          selectFacility(facility.id, true);
                        }
                      }}
                      className={`rounded-md border ${
                        isSelected
                          ? 'border-dark-primary bg-dark-surface-container-high'
                          : 'border-dark-outline-variant bg-dark-surface-container-low'
                      } p-gutter-md flex flex-col gap-gutter-xs cursor-pointer transition-colors duration-state-change hover:bg-dark-surface-container-high hover:border-dark-primary`}
                    >
                      <header className="flex items-center justify-between gap-gutter-sm">
                        <div className="flex items-center gap-gutter-xs min-w-0">
                          <h3 className="font-title text-title-md text-dark-on-surface truncate">
                            {facility.name}
                          </h3>
                          {isMarked && (
                            <span
                              className="material-symbols-outlined text-body-md text-dark-secondary shrink-0"
                              title="Marked in Saved"
                            >
                              bookmark
                            </span>
                          )}
                          {isCheckedHere && (
                            <span
                              className="material-symbols-outlined text-body-md text-dark-primary shrink-0"
                              title="Checked In"
                            >
                              check_circle
                            </span>
                          )}
                        </div>
                        <span className="font-mono text-mono-sm text-dark-primary tabular-nums shrink-0">
                          {dist.meters}m
                        </span>
                      </header>
                      <div className="flex items-center justify-between gap-gutter-sm">
                        <p className="font-body text-body-md text-dark-on-surface-variant">
                          {dist.mins} min walk · {facility.sector}
                        </p>
                        <span
                          className={`font-mono text-mono-sm ${
                            facility.status === 'BUSY' ? 'text-dark-secondary' : 'text-dark-primary'
                          }`}
                        >
                          {facility.status}
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {!directoryCollapsed && directoryTab === 'activity' && (
            <div className="flex flex-col gap-gutter-md overflow-y-auto pr-gutter-xs">
              <div className="flex flex-col gap-gutter-xs">
                <span className="font-label text-label-sm text-dark-on-surface-variant">
                  Marked Places ({bookmarkedIds.size})
                </span>
                {bookmarkedIds.size === 0 ? (
                  <p className="font-body text-label-sm text-dark-on-surface-variant rounded-md border border-dark-outline-variant bg-dark-surface-container-low p-gutter-sm">
                    No places marked yet. Click the bookmark icon on any building.
                  </p>
                ) : (
                  FACILITIES.filter((f) => bookmarkedIds.has(f.id)).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => selectFacility(f.id, true)}
                      className="rounded-md border border-dark-outline-variant bg-dark-surface-container-low hover:border-dark-primary p-gutter-sm flex items-center justify-between gap-gutter-sm text-left cursor-pointer"
                    >
                      <div className="flex items-center gap-gutter-xs min-w-0">
                        <span className="material-symbols-outlined text-body-md text-dark-secondary">
                          bookmark
                        </span>
                        <span className="font-label text-label-md text-dark-on-surface truncate">
                          {f.name}
                        </span>
                      </div>
                      <span className="font-mono text-mono-sm text-dark-primary shrink-0">
                        {f.sector}
                      </span>
                    </button>
                  ))
                )}
              </div>

              <div className="flex flex-col gap-gutter-xs">
                <span className="font-label text-label-sm text-dark-on-surface-variant">
                  My Submitted Reports ({myNotes.length})
                </span>
                {myNotes.length === 0 ? (
                  <p className="font-body text-label-sm text-dark-on-surface-variant rounded-md border border-dark-outline-variant bg-dark-surface-container-low p-gutter-sm">
                    No reports posted yet. Select a building and click Report / Notice.
                  </p>
                ) : (
                  myNotes.map((note) => {
                    const place = FACILITIES.find((f) => f.id === note.facilityId);
                    return (
                      <div
                        key={note.noteId}
                        className="rounded-md border border-dark-outline-variant bg-dark-surface-container-low p-gutter-sm flex flex-col gap-gutter-xs"
                      >
                        <div className="flex items-center justify-between gap-gutter-xs">
                          <button
                            type="button"
                            onClick={() => {
                              if (place) {
                                selectFacility(place.id, true);
                                setNoticesOpen(true);
                              }
                            }}
                            className="font-label text-label-sm text-dark-primary hover:underline text-left cursor-pointer truncate"
                          >
                            {place ? place.name : note.facilityId}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteNote(note.noteId)}
                            aria-label="Delete report"
                            className="text-dark-on-surface-variant hover:text-dark-error shrink-0 cursor-pointer"
                          >
                            <span className="material-symbols-outlined text-body-md" aria-hidden="true">
                              delete
                            </span>
                          </button>
                        </div>
                        <p className="font-body text-label-md text-dark-on-surface break-words">
                          {note.message}
                        </p>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>

        {/* Active Selection / Classroom Interior Inspector Card */}
        {inspectorOpen && (
          <article
            id="inspector-card"
            className="rounded-xl bg-dark-surface-container/95 backdrop-blur-md border border-dark-primary/50 p-gutter-lg flex flex-col gap-gutter-md pointer-events-auto shadow-xl shrink-0"
          >
            <header className="flex items-start justify-between gap-gutter-sm">
              <div className="flex flex-col gap-gutter-xs">
                <div className="flex items-center gap-gutter-xs">
                  <span
                    id="inspector-badge"
                    role="status"
                    className="inline-flex items-center gap-gutter-xs rounded-full bg-dark-surface-container-high border border-dark-outline-variant text-dark-primary px-gutter-sm py-gutter-xs font-mono text-mono-sm"
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        selectedFacility.status === 'BUSY' ? 'bg-dark-secondary' : 'bg-dark-primary'
                      }`}
                      aria-hidden="true"
                    />
                    <span>{selectedFacility.status}</span>
                  </span>
                  <span className="font-mono text-mono-sm text-dark-on-surface-variant tabular-nums">
                    {selectedFacility.sector}
                  </span>
                </div>
                <h3 className="font-headline text-title-lg text-dark-on-surface">{inspectorTitle}</h3>
              </div>
              <div className="flex items-center gap-gutter-xs shrink-0">
                <button
                  type="button"
                  onClick={handleBookmarkToggle}
                  disabled={dbBusy}
                  aria-label={isBookmarkedSelected ? 'Remove bookmark' : 'Bookmark building'}
                  title={isBookmarkedSelected ? 'Saved in favorites' : 'Bookmark building'}
                  className={`inline-flex items-center justify-center w-8 h-8 rounded-full border transition-colors duration-state-change cursor-pointer ${
                    isBookmarkedSelected
                      ? 'bg-dark-secondary/20 border-dark-secondary text-dark-secondary'
                      : 'bg-dark-surface-container-high border-dark-outline-variant text-dark-on-surface-variant hover:text-dark-primary'
                  }`}
                >
                  <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                    {isBookmarkedSelected ? 'bookmark' : 'bookmark_border'}
                  </span>
                </button>
                <button
                  id="close-inspector-btn"
                  type="button"
                  onClick={() => setInspectorOpen(false)}
                  aria-label="Close inspector"
                  className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-dark-surface-container-high text-dark-on-surface-variant hover:text-dark-on-surface transition-colors duration-state-change cursor-pointer shrink-0"
                >
                  <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                    close
                  </span>
                </button>
              </div>
            </header>

            <p className="font-body text-body-md text-dark-on-surface-variant">
              {selectedFacility.desc}
            </p>

            <div className="grid grid-cols-2 gap-gutter-sm rounded-md bg-dark-surface-container-low p-gutter-sm border border-dark-outline-variant">
              <div className="flex flex-col">
                <span className="font-label text-label-sm text-dark-on-surface-variant">
                  Occupancy
                </span>
                <span className="font-mono text-mono-md text-dark-on-surface tabular-nums">
                  {selectedFacility.occupancy}
                  {selectedLiveCheckIns > 0 ? ` · +${selectedLiveCheckIns}` : ''}
                </span>
              </div>
              <div className="flex flex-col">
                <span className="font-label text-label-sm text-dark-on-surface-variant">
                  From Start Pin
                </span>
                <span className="font-mono text-mono-md text-dark-primary tabular-nums">
                  {selectedDistance.mins} min · {selectedDistance.meters}m
                </span>
              </div>
            </div>

            {/* Live Check-In & Building Notices Controls */}
            <div className="flex items-center gap-gutter-xs">
              <button
                type="button"
                onClick={handleCheckInToggle}
                disabled={dbBusy}
                className={`flex-1 inline-flex items-center justify-center gap-gutter-xs rounded-md border px-gutter-sm py-gutter-xs font-label text-label-sm transition-colors duration-state-change whitespace-nowrap cursor-pointer ${
                  isCheckedInSelected
                    ? 'bg-dark-primary/20 border-dark-primary text-dark-primary'
                    : 'bg-dark-surface-container-low border-dark-outline-variant text-dark-on-surface-variant hover:text-dark-on-surface hover:border-dark-primary'
                }`}
              >
                <span className="material-symbols-outlined text-body-md" aria-hidden="true">
                  {isCheckedInSelected ? 'check_circle' : 'where_to_vote'}
                </span>
                <span>{isCheckedInSelected ? 'Checked In' : 'Check In'}</span>
              </button>
              <button
                type="button"
                onClick={() => setNoticesOpen((prev) => !prev)}
                className={`inline-flex items-center justify-center gap-gutter-xs rounded-md border px-gutter-sm py-gutter-xs font-label text-label-sm transition-colors duration-state-change whitespace-nowrap cursor-pointer ${
                  noticesOpen
                    ? 'bg-dark-surface-container-high border-dark-primary text-dark-primary'
                    : 'bg-dark-surface-container-low border-dark-outline-variant text-dark-on-surface-variant hover:text-dark-on-surface'
                }`}
              >
                <span className="material-symbols-outlined text-body-md" aria-hidden="true">
                  forum
                </span>
                <span>Reports ({facilityNotes.length})</span>
              </button>
            </div>

            {actionToast && (
              <div
                role="status"
                className="rounded-md bg-dark-primary/15 border border-dark-primary/40 px-gutter-sm py-gutter-xs font-label text-label-sm text-dark-primary"
              >
                {actionToast}
              </div>
            )}

            {guestPromptMsg && (
              <div className="rounded-md bg-dark-surface-container-low border border-dark-secondary/50 p-gutter-sm flex items-center justify-between gap-gutter-sm">
                <span className="font-body text-label-sm text-dark-on-surface-variant">
                  {guestPromptMsg}
                </span>
                <button
                  type="button"
                  onClick={handleInlineGoogleSignIn}
                  className="rounded-full bg-dark-primary text-dark-on-primary px-gutter-sm py-gutter-xs font-label text-label-sm whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Sign In
                </button>
              </div>
            )}

            {(noticesOpen || facilityNotes.length > 0) && (
              <div className="rounded-md bg-dark-surface-container-low border border-dark-outline-variant p-gutter-sm flex flex-col gap-gutter-sm">
                {user ? (
                  <form onSubmit={handlePostNote} className="flex items-center gap-gutter-xs">
                    <input
                      type="text"
                      value={noteDraft}
                      onChange={(e) => setNoteDraft(e.target.value)}
                      maxLength={180}
                      placeholder="Post room report or campus notice..."
                      className="flex-1 min-w-0 rounded-sm bg-dark-surface-container border border-dark-outline-variant px-gutter-sm py-gutter-xs font-body text-label-md text-dark-on-surface placeholder:text-dark-outline focus:border-dark-primary focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={dbBusy || noteDraft.trim().length < 2}
                      className="rounded-sm bg-dark-primary text-dark-on-primary px-gutter-sm py-gutter-xs font-label text-label-sm disabled:opacity-50 cursor-pointer shrink-0"
                    >
                      Post
                    </button>
                  </form>
                ) : (
                  <div className="flex items-center justify-between gap-gutter-xs">
                    <span className="font-body text-label-sm text-dark-on-surface-variant">
                      Sign in to read and post building notices.
                    </span>
                    <button
                      type="button"
                      onClick={handleInlineGoogleSignIn}
                      className="rounded-full bg-dark-primary text-dark-on-primary px-gutter-sm py-gutter-xs font-label text-label-sm whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Sign In
                    </button>
                  </div>
                )}

                {user && (
                  <div className="flex flex-col gap-gutter-xs max-h-28 overflow-y-auto">
                    {facilityNotes.length === 0 ? (
                      <p className="font-body text-label-sm text-dark-on-surface-variant">
                        No notices posted for {selectedFacility.name} yet.
                      </p>
                    ) : (
                      facilityNotes.map((note) => (
                        <div
                          key={note.noteId}
                          className="rounded-sm bg-dark-surface-container px-gutter-sm py-gutter-xs flex items-start justify-between gap-gutter-xs"
                        >
                          <div className="min-w-0">
                            <span className="font-mono text-mono-sm text-dark-primary">
                              {note.authorLabel}:{' '}
                            </span>
                            <span className="font-body text-label-sm text-dark-on-surface break-words">
                              {note.message}
                            </span>
                          </div>
                          {note.authorId === user.uid && (
                            <button
                              type="button"
                              onClick={() => handleDeleteNote(note.noteId)}
                              aria-label="Delete notice"
                              className="text-dark-on-surface-variant hover:text-dark-error shrink-0 cursor-pointer"
                            >
                              <span className="material-symbols-outlined text-body-md" aria-hidden="true">
                                delete
                              </span>
                            </button>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
            )}

            <footer className="flex items-center gap-gutter-xs">
              <button
                id="zoom-interior-btn"
                type="button"
                onClick={handleZoomInterior}
                className="flex-1 inline-flex items-center justify-center gap-gutter-xs rounded-full bg-dark-primary text-dark-on-primary px-gutter-md py-gutter-sm font-label text-label-md hover:bg-dark-primary-container transition-colors duration-state-change whitespace-nowrap cursor-pointer"
              >
                <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                  zoom_in
                </span>
                <span>{selectedFacility.hasInterior ? 'Interior' : 'Focus'}</span>
              </button>
              <button
                id="walk-route-btn"
                type="button"
                onClick={handleWalkRoute}
                className="inline-flex items-center justify-center gap-gutter-xs rounded-full bg-dark-surface-container-high border border-dark-outline-variant text-dark-on-surface px-gutter-md py-gutter-sm font-label text-label-md hover:border-dark-primary transition-colors duration-state-change whitespace-nowrap cursor-pointer"
              >
                <span
                  className="material-symbols-outlined text-title-md text-dark-secondary"
                  aria-hidden="true"
                >
                  directions_walk
                </span>
                <span>Walk</span>
              </button>
              <button
                id="set-building-start-btn"
                type="button"
                onClick={handleSetBuildingStart}
                title="Set this location as your starting point"
                className={`inline-flex items-center justify-center gap-gutter-xs rounded-full border px-gutter-sm py-gutter-sm font-label text-label-md transition-colors duration-state-change whitespace-nowrap cursor-pointer ${
                  startFacilityId === selectedFacility.id
                    ? 'bg-dark-secondary text-dark-on-secondary border-dark-secondary'
                    : 'bg-dark-surface-container-high border-dark-outline-variant text-dark-primary hover:border-dark-primary'
                }`}
              >
                <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                  pin_drop
                </span>
                <span>{startFacilityId === selectedFacility.id ? 'Starting Here' : 'Start'}</span>
              </button>
            </footer>
          </article>
        )}
      </aside>

      {/* BOTTOM-LEFT HUD: Interactive Starting Point Selector & Telemetry */}
      <div
        ref={startMenuRef}
        className="fixed bottom-16 left-gutter-md lg:bottom-gutter-lg lg:left-gutter-lg z-30 flex flex-col items-start gap-gutter-sm pointer-events-auto"
      >
        {startMenuOpen && (
          <div
            role="menu"
            aria-label="Choose starting point"
            className="w-72 rounded-xl bg-dark-surface-container/95 backdrop-blur-md border border-dark-outline-variant p-gutter-sm flex flex-col gap-gutter-xs shadow-2xl"
          >
            <div className="flex items-center justify-between px-gutter-sm py-gutter-xs">
              <span className="font-label text-label-sm text-dark-on-surface-variant">
                Choose Starting Point
              </span>
              <span className="font-mono text-mono-sm text-dark-secondary">
                {user ? 'SYNCED' : startFacility ? 'LOCKED' : 'PIN'}
              </span>
            </div>

            <button
              type="button"
              role="menuitem"
              onClick={chooseCustomQuadStart}
              className={`w-full flex items-center justify-between gap-gutter-sm rounded-md px-gutter-sm py-gutter-sm text-left transition-colors duration-state-change cursor-pointer ${
                startFacilityId === null && Math.hypot(userPos.x - 0.2, userPos.y - 6.2) < 0.2
                  ? 'bg-dark-surface-container-high text-dark-primary border border-dark-primary/50'
                  : 'text-dark-on-surface hover:bg-dark-surface-container-high border border-transparent'
              }`}
            >
              <span className="font-label text-label-md whitespace-nowrap">Central Quad</span>
              <span className="font-mono text-mono-sm text-dark-on-surface-variant whitespace-nowrap">
                Default Plaza
              </span>
            </button>

            <div className="h-px bg-dark-outline-variant my-gutter-xs" aria-hidden="true" />

            <div className="flex flex-col gap-gutter-xs max-h-60 overflow-y-auto">
              {FACILITIES.map((f) => {
                const isActive = startFacilityId === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    role="menuitem"
                    onClick={() => chooseStartFacility(f.id)}
                    className={`w-full flex items-center justify-between gap-gutter-sm rounded-md px-gutter-sm py-gutter-sm text-left transition-colors duration-state-change cursor-pointer ${
                      isActive
                        ? 'bg-dark-surface-container-high text-dark-secondary border border-dark-secondary/60'
                        : 'text-dark-on-surface hover:bg-dark-surface-container-high border border-transparent'
                    }`}
                  >
                    <span className="font-label text-label-md truncate">{f.name}</span>
                    <span className="font-mono text-mono-sm text-dark-on-surface-variant whitespace-nowrap shrink-0">
                      {isActive ? 'Active Start' : f.sector}
                    </span>
                  </button>
                );
              })}
            </div>
            {user && (
              <button
                type="button"
                onClick={() => {
                  setStartMenuOpen(false);
                  void onFirebaseSignOut();
                }}
                className="w-full mt-gutter-xs pt-gutter-xs border-t border-dark-outline-variant text-left px-gutter-sm py-gutter-xs font-label text-label-sm text-dark-on-surface-variant hover:text-dark-error transition-colors cursor-pointer"
              >
                Sign out ({user.email || campusId})
              </button>
            )}
          </div>
        )}

        <div className="rounded-full bg-dark-surface-container/90 backdrop-blur-md border border-dark-outline-variant p-gutter-xs pl-gutter-md flex items-center gap-gutter-sm shadow-xl">
          <button
            id="choose-start-btn"
            type="button"
            onClick={() => setStartMenuOpen((prev) => !prev)}
            aria-expanded={startMenuOpen}
            aria-haspopup="menu"
            className="flex items-center gap-gutter-xs hover:text-dark-primary transition-colors duration-state-change cursor-pointer"
          >
            <span
              role="status"
              aria-label="Current location pin active"
              className="inline-block w-2.5 h-2.5 rounded-full bg-dark-secondary ring-4 ring-dark-secondary/25 shrink-0"
            />
            <span className="font-label text-label-md text-dark-on-surface whitespace-nowrap">
              {startLabel}
            </span>
            <span
              className="material-symbols-outlined text-title-md text-dark-on-surface-variant"
              aria-hidden="true"
            >
              {startMenuOpen ? 'expand_more' : 'expand_less'}
            </span>
          </button>
          <button
            id="set-location-btn"
            type="button"
            onClick={handleToggleDropPin}
            className={`hidden sm:inline-flex items-center gap-gutter-xs rounded-full border px-gutter-sm py-gutter-xs font-label text-label-sm transition-colors duration-state-change whitespace-nowrap cursor-pointer ${
              isPlacingStartPin
                ? 'bg-dark-secondary text-dark-on-secondary border-dark-secondary'
                : 'bg-dark-surface-container-high border-dark-outline-variant text-dark-primary hover:border-dark-primary'
            }`}
          >
            <span className="material-symbols-outlined text-body-md" aria-hidden="true">
              my_location
            </span>
            <span>{isPlacingStartPin ? 'Click Map...' : 'Drop Pin'}</span>
          </button>
          <span className="hidden lg:inline-block h-4 w-px bg-dark-outline-variant" aria-hidden="true" />
          <span
            ref={zoomReadoutRef}
            id="coords-readout"
            className="hidden lg:inline-block font-mono text-mono-sm text-dark-on-surface-variant tabular-nums pr-gutter-sm"
          >
            0.58x
          </span>
        </div>
      </div>

      {/* BOTTOM-CENTER HUD: Seamless Walk-Through Zoom Switcher */}
      <div className="fixed bottom-gutter-md md:bottom-gutter-lg left-1/2 -translate-x-1/2 z-20 flex items-center gap-gutter-sm pointer-events-auto">
        <div className="rounded-full bg-dark-surface-container/90 backdrop-blur-md border border-dark-outline-variant p-gutter-xs flex items-center gap-gutter-xs shadow-xl">
          <button
            type="button"
            onClick={() => handleZoomPreset(0.58, 'macro')}
            className={
              zoomTier === 'macro'
                ? 'rounded-full bg-dark-primary text-dark-on-primary px-gutter-md py-gutter-xs font-label text-label-md transition-colors duration-state-change whitespace-nowrap cursor-pointer'
                : 'rounded-full text-dark-on-surface-variant hover:text-dark-on-surface px-gutter-md py-gutter-xs font-label text-label-md transition-colors duration-state-change whitespace-nowrap cursor-pointer'
            }
          >
            Macro
          </button>
          <button
            type="button"
            onClick={() => handleZoomPreset(1.85, 'walk')}
            className={
              zoomTier === 'walk'
                ? 'rounded-full bg-dark-primary text-dark-on-primary px-gutter-md py-gutter-xs font-label text-label-md transition-colors duration-state-change whitespace-nowrap cursor-pointer'
                : 'rounded-full text-dark-on-surface-variant hover:text-dark-on-surface px-gutter-md py-gutter-xs font-label text-label-md transition-colors duration-state-change whitespace-nowrap cursor-pointer'
            }
          >
            Walk-Through
          </button>
          <button
            type="button"
            onClick={() => handleZoomPreset(3.85, 'classroom')}
            className={
              zoomTier === 'classroom'
                ? 'rounded-full bg-dark-primary text-dark-on-primary px-gutter-md py-gutter-xs font-label text-label-md transition-colors duration-state-change whitespace-nowrap cursor-pointer'
                : 'rounded-full text-dark-on-surface-variant hover:text-dark-on-surface px-gutter-md py-gutter-xs font-label text-label-md transition-colors duration-state-change whitespace-nowrap cursor-pointer'
            }
          >
            Classroom
          </button>
          <span className="h-4 w-px bg-dark-outline-variant mx-gutter-xs" aria-hidden="true" />
          <button
            id="zoom-out-btn"
            type="button"
            onClick={() => handleZoomStep(0.8)}
            aria-label="Zoom out"
            className="w-8 h-8 rounded-full inline-flex items-center justify-center text-dark-on-surface hover:bg-dark-surface-container-high transition-colors duration-state-change cursor-pointer"
          >
            <span className="material-symbols-outlined text-title-md" aria-hidden="true">
              remove
            </span>
          </button>
          <button
            id="zoom-in-btn"
            type="button"
            onClick={() => handleZoomStep(1.25)}
            aria-label="Zoom in"
            className="w-8 h-8 rounded-full inline-flex items-center justify-center text-dark-on-surface hover:bg-dark-surface-container-high transition-colors duration-state-change cursor-pointer"
          >
            <span className="material-symbols-outlined text-title-md" aria-hidden="true">
              add
            </span>
          </button>
          <button
            id="reset-cam-btn"
            type="button"
            onClick={handleResetCamera}
            aria-label="Reset camera view"
            className="w-8 h-8 rounded-full inline-flex items-center justify-center text-dark-primary hover:bg-dark-surface-container-high transition-colors duration-state-change cursor-pointer"
          >
            <span className="material-symbols-outlined text-title-md" aria-hidden="true">
              my_location
            </span>
          </button>
        </div>
      </div>
    </main>
  );
}
