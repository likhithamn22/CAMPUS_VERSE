import type { User } from 'firebase/auth';
import { useEffect, useRef, useState, type FormEvent } from 'react';

interface SignInViewProps {
  initialCampusId: string;
  user: User | null;
  onGoogleSignIn: (preferredHandle?: string) => Promise<User | null>;
  onEnterCampus: (campusId: string) => void;
}

export function SignInView({
  initialCampusId,
  user,
  onGoogleSignIn,
  onEnterCampus,
}: SignInViewProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const zoomBoostRef = useRef<number>(1);
  const [campusId, setCampusId] = useState(initialCampusId);
  const [isTransitioning, setIsTransitioning] = useState(false);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [inputError, setInputError] = useState('');

  useEffect(() => {
    if (user?.email) {
      setCampusId(user.email);
    }
  }, [user?.email]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = 0;
    let height = 0;
    let dpr = 1;
    let t = 0;
    let rafId = 0;

    function resize() {
      if (!canvas || !ctx) return;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function iso(gx: number, gy: number, gz: number): [number, number] {
      const scale = 34 * zoomBoostRef.current;
      const sx = width * 0.5 + (gx - gy) * scale * 0.866;
      const sy = height * 0.54 + (gx + gy) * scale * 0.5 - gz * scale;
      return [sx, sy];
    }

    function drawWireBox(
      x: number,
      y: number,
      w: number,
      d: number,
      h: number,
      stroke: string,
      fillTop: string,
    ) {
      if (!ctx) return;
      const p100 = iso(x + w, y, 0);
      const p110 = iso(x + w, y + d, 0);
      const p010 = iso(x, y + d, 0);
      const p001 = iso(x, y, h);
      const p101 = iso(x + w, y, h);
      const p111 = iso(x + w, y + d, h);
      const p011 = iso(x, y + d, h);

      ctx.beginPath();
      ctx.moveTo(p001[0], p001[1]);
      ctx.lineTo(p101[0], p101[1]);
      ctx.lineTo(p111[0], p111[1]);
      ctx.lineTo(p011[0], p011[1]);
      ctx.closePath();
      ctx.fillStyle = fillTop;
      ctx.fill();

      ctx.strokeStyle = stroke;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(p001[0], p001[1]);
      ctx.lineTo(p101[0], p101[1]);
      ctx.lineTo(p111[0], p111[1]);
      ctx.lineTo(p011[0], p011[1]);
      ctx.closePath();
      ctx.moveTo(p100[0], p100[1]);
      ctx.lineTo(p101[0], p101[1]);
      ctx.moveTo(p110[0], p110[1]);
      ctx.lineTo(p111[0], p111[1]);
      ctx.moveTo(p010[0], p010[1]);
      ctx.lineTo(p011[0], p011[1]);
      ctx.moveTo(p100[0], p100[1]);
      ctx.lineTo(p110[0], p110[1]);
      ctx.lineTo(p010[0], p010[1]);
      ctx.stroke();
    }

    function render() {
      if (!ctx) return;
      t += 0.008;
      ctx.clearRect(0, 0, width, height);

      // Subtle isometric grid
      ctx.strokeStyle = 'rgba(79, 219, 200, 0.08)';
      ctx.lineWidth = 1;
      for (let i = -14; i <= 14; i++) {
        const a = iso(i, -14, 0);
        const b = iso(i, 14, 0);
        ctx.beginPath();
        ctx.moveTo(a[0], a[1]);
        ctx.lineTo(b[0], b[1]);
        ctx.stroke();

        const c = iso(-14, i, 0);
        const d = iso(14, i, 0);
        ctx.beginPath();
        ctx.moveTo(c[0], c[1]);
        ctx.lineTo(d[0], d[1]);
        ctx.stroke();
      }

      // Ambient campus silhouettes
      const drift = Math.sin(t) * 0.15;
      drawWireBox(-6, -5, 3.5, 2.5, 2.2 + drift, 'rgba(79, 219, 200, 0.22)', 'rgba(20, 184, 166, 0.07)');
      drawWireBox(2, -6, 2.8, 3.2, 2.8 - drift, 'rgba(79, 219, 200, 0.18)', 'rgba(20, 184, 166, 0.05)');
      drawWireBox(-5, 3, 2.4, 2.4, 1.5, 'rgba(255, 185, 95, 0.22)', 'rgba(245, 158, 11, 0.06)');
      drawWireBox(3.5, 2.5, 3.0, 2.2, 1.9, 'rgba(79, 219, 200, 0.20)', 'rgba(20, 184, 166, 0.06)');

      rafId = requestAnimationFrame(render);
    }

    resize();
    window.addEventListener('resize', resize);
    rafId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, []);

  function launchTransition(targetId: string) {
    setIsTransitioning(true);
    const start = performance.now();
    function stepZoom(now: number) {
      const p = Math.min((now - start) / 420, 1);
      zoomBoostRef.current = 1 + p * 0.8;
      if (p < 1) {
        requestAnimationFrame(stepZoom);
      } else {
        onEnterCampus(targetId);
      }
    }
    requestAnimationFrame(stepZoom);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = campusId.trim();
    if (!trimmed) {
      setInputError('Please enter your Campus ID or email, or use Guest Preview.');
      return;
    }
    setInputError('');
    if (user) {
      launchTransition(trimmed);
      return;
    }
    try {
      setIsSigningIn(true);
      const signedUser = await onGoogleSignIn(trimmed);
      launchTransition(signedUser?.email || trimmed);
    } catch {
      setInputError('Google sign-in was cancelled. Retry or use Guest Preview.');
    } finally {
      setIsSigningIn(false);
    }
  }

  function handleGuestPreview() {
    setInputError('');
    launchTransition('guest@novapoly.edu');
  }

  return (
    <main className="relative min-h-screen w-full overflow-hidden flex flex-col items-center justify-center p-gutter-lg bg-dark-surface text-dark-on-surface">
      {/* Ambient 3D Isometric Grid Canvas */}
      <canvas
        ref={canvasRef}
        id="ambient-iso-canvas"
        className="fixed inset-0 w-full h-full pointer-events-none"
        aria-hidden="true"
      />

      {/* Subtle Radial Vignette */}
      <div
        className="fixed inset-0 pointer-events-none bg-gradient-to-b from-dark-surface/40 via-transparent to-dark-surface/90"
        aria-hidden="true"
      />

      {/* Top Telemetry Bar */}
      <header className="fixed top-gutter-lg left-gutter-lg right-gutter-lg flex items-center justify-between gap-4 z-10 pointer-events-none">
        <div className="inline-flex items-center gap-gutter-sm rounded-full bg-dark-surface-container/80 backdrop-blur-md border border-dark-outline-variant px-gutter-md py-gutter-xs pointer-events-auto">
          <span className="material-symbols-outlined text-title-md text-dark-primary" aria-hidden="true">
            deployed_code
          </span>
          <span className="font-headline text-label-lg text-dark-on-surface whitespace-nowrap">
            Nova Polytechnic
          </span>
        </div>

        <div className="inline-flex items-center gap-gutter-sm rounded-full bg-dark-surface-container/80 backdrop-blur-md border border-dark-outline-variant px-gutter-md py-gutter-xs pointer-events-auto">
          <span
            role="status"
            aria-label="Campus telemetry online"
            className="inline-block w-2.5 h-2.5 rounded-full bg-dark-primary ring-4 ring-dark-primary/25 shrink-0"
          />
          <span className="font-mono text-mono-sm text-dark-on-surface-variant tabular-nums whitespace-nowrap">
            142 LIVE BEACONS · N4 QUAD
          </span>
        </div>
      </header>

      {/* Single-Step Login Card */}
      <section className="relative z-10 w-full max-w-md portal-enter">
        <article className="w-full rounded-xl bg-dark-surface-container/90 backdrop-blur-md border border-dark-outline-variant p-gutter-xl flex flex-col gap-gutter-lg shadow-2xl">
          <header className="flex flex-col items-center text-center gap-gutter-sm">
            <div className="w-12 h-12 rounded-full bg-dark-surface-container-high border border-dark-primary/40 flex items-center justify-center">
              <span className="material-symbols-outlined text-headline-md text-dark-primary" aria-hidden="true">
                3d_rotation
              </span>
            </div>
            <h1 className="font-display text-headline-lg text-dark-on-surface text-balance">
              Campus Verse
            </h1>
            <p className="font-body text-body-md text-dark-on-surface-variant text-pretty max-w-xs">
              Enter your campus ID to launch the live 3D isometric map of Nova Polytechnic.
            </p>
          </header>

          <form onSubmit={handleSubmit} className="flex flex-col gap-gutter-md" noValidate>
            <label className="flex flex-col gap-gutter-xs w-full">
              <span className="font-label text-label-md text-dark-on-surface-variant">
                Campus ID or Email
              </span>
              <input
                id="campus-id-input"
                type="text"
                value={campusId}
                onChange={(e) => {
                  setCampusId(e.target.value);
                  if (inputError) setInputError('');
                }}
                placeholder="alex.chen@novapoly.edu"
                aria-describedby="input-field-text-1-hint"
                className="w-full rounded-md bg-dark-surface-container-low border border-dark-outline-variant px-gutter-md py-gutter-sm font-body text-body-md text-dark-on-surface placeholder:text-dark-outline focus:border-dark-primary focus:ring-1 focus:ring-dark-primary focus:outline-none transition-colors duration-state-change"
              />
              {inputError ? (
                <span className="font-label text-label-sm text-dark-error" role="alert">
                  {inputError}
                </span>
              ) : (
                <span
                  id="input-field-text-1-hint"
                  className="font-label text-label-sm text-dark-on-surface-variant"
                >
                  {user
                    ? 'Cloud sync active · Saved routes & check-ins ready'
                    : 'Google verification · Syncs check-ins & saved start points'}
                </span>
              )}
            </label>

            <button
              id="enter-campus-btn"
              type="submit"
              disabled={isTransitioning || isSigningIn}
              className="w-full inline-flex items-center justify-center gap-gutter-sm rounded-full bg-dark-primary text-dark-on-primary px-gutter-lg py-gutter-sm font-label text-label-lg transition-colors duration-state-change hover:bg-dark-primary-container focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-dark-primary cursor-pointer disabled:opacity-70"
            >
              <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                explore
              </span>
              <span>
                {isSigningIn
                  ? 'Connecting...'
                  : user
                    ? 'Enter Campus'
                    : 'Sign In & Enter Campus'}
              </span>
            </button>
          </form>

          <footer className="flex items-center justify-between pt-gutter-sm border-t border-dark-outline-variant">
            <span className="font-mono text-mono-sm text-dark-on-surface-variant tabular-nums">
              42.3601° N · 71.0942° W
            </span>
            <button
              type="button"
              onClick={handleGuestPreview}
              disabled={isTransitioning || isSigningIn}
              className="font-label text-label-md text-dark-primary hover:underline focus-visible:outline-2 focus-visible:outline-dark-primary rounded-sm cursor-pointer"
            >
              Guest Preview
            </button>
          </footer>
        </article>
      </section>

      {/* Transition Overlay */}
      {isTransitioning && (
        <div
          id="transition-curtain"
          className="fixed inset-0 z-50 bg-dark-surface/95 flex flex-col items-center justify-center gap-gutter-md"
        >
          <span
            className="material-symbols-outlined text-display-lg text-dark-primary animate-spin"
            aria-hidden="true"
          >
            progress_activity
          </span>
          <p className="font-mono text-mono-md text-dark-primary tabular-nums">
            INITIALIZING 3D ISOMETRIC CAMPUS...
          </p>
        </div>
      )}
    </main>
  );
}
