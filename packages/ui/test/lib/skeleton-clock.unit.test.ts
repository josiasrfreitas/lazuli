import assert from "node:assert/strict";
import { test } from "node:test";
import { joinSkeletonClock, skeletonsOnScreen } from "../../src/lib/skeleton-clock.js";

/** Stands in for a mounted block: the clock only reads and writes its animations' start. */
function block(startTime: number): {
  element: Parameters<typeof joinSkeletonClock>[0];
  starts: () => (CSSNumberish | null)[];
} {
  const animations: { startTime: CSSNumberish | null }[] = [{ startTime }, { startTime }];
  return {
    element: { getAnimations: () => animations },
    starts: () => animations.map((animation) => animation.startTime),
  };
}

void test("loading blocks share one clock until the last one leaves the screen", (context) => {
  let now = 1000;
  context.mock.method(performance, "now", () => now);

  const first = block(500);
  const leaveFirst = joinSkeletonClock(first.element);
  assert.deepEqual(first.starts(), [500, 500], "server-rendered blocks keep their own start");

  const later = block(900);
  const leaveLater = joinSkeletonClock(later.element);
  assert.deepEqual(later.starts(), [500, 500], "a block that mounts later joins the rhythm");

  leaveFirst();
  assert.equal(skeletonsOnScreen(), true);
  leaveLater();
  assert.equal(skeletonsOnScreen(), false);

  now += 10;
  const replacement = block(1010);
  const leaveReplacement = joinSkeletonClock(replacement.element);
  assert.deepEqual(replacement.starts(), [500, 500], "a swapped fallback does not fade in again");
  leaveReplacement();

  now += 5000;
  const separate = block(6000);
  const leaveSeparate = joinSkeletonClock(separate.element);
  assert.deepEqual(separate.starts(), [6000, 6000], "a later loading starts its own clock");
  leaveSeparate();
});
