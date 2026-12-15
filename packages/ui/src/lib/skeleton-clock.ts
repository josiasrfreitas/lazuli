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

/** What the clock needs from a block: the animations running on it, where the platform has them. */
type AnimatedBlock = { getAnimations?: () => { startTime: CSSNumberish | null }[] };

/** Register a block and align its animations. Returns the matching cleanup. */
export function joinSkeletonClock(block: AnimatedBlock): () => void {
  const animations = block.getAnimations?.() ?? [];
  // Server-rendered blocks are already running when React attaches: keep their own start.
  if (!continuesLoading()) clock = animations[0]?.startTime ?? pageTime();
  mounted += 1;
  for (const animation of animations) animation.startTime = clock ?? animation.startTime;
  return () => {
    mounted -= 1;
    if (mounted === 0) emptySince = performance.now();
  };
}

function continuesLoading(): boolean {
  if (clock === null) return false;
  return mounted > 0 || performance.now() - emptySince < CONTINUITY_MS;
}

function pageTime(): CSSNumberish | null {
  return globalThis.document?.timeline?.currentTime ?? null;
}
