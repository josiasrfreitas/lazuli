/**
 * One clock for every loading block on the page. CSS starts an animation when its element mounts,
 * so blocks that mount at different moments (a chunk replacing its fallback, a second query) would
 * breathe out of step and fade in again. Joining the running clock keeps them as one surface.
 */

/** Longer than a commit, shorter than anything a person would read as a separate loading. */
const CONTINUITY_MS = 120;

let mounted = 0;
let clock: CSSNumberish | null = null;
let emptySince = Number.NEGATIVE_INFINITY;

export function skeletonsOnScreen(): boolean {
  return mounted > 0;
}

/** Register a block and align its animations. Returns the matching cleanup. */
export function joinSkeletonClock(element: Element): () => void {
  const now = performance.now();
  const continues = mounted > 0 || now - emptySince < CONTINUITY_MS;
  mounted += 1;
  const animations = typeof element.getAnimations === "function" ? element.getAnimations() : [];
  if (!continues || clock === null)
    // Server-rendered blocks are already running when React attaches: keep their own start.
    clock = animations[0]?.startTime ?? document.timeline?.currentTime ?? null;
  if (clock !== null) for (const animation of animations) animation.startTime = clock;
  return () => {
    mounted -= 1;
    if (mounted === 0) emptySince = performance.now();
  };
}
