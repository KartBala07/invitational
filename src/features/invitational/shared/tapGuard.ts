/**
 * Stops a double tap from acting on the next thing. After a tap the list often moves up,
 * so the same spot holds another row's button, or "Start" has become "Done".
 * A second tap on the same spot is ignored for a moment after the first tap, and for a
 * moment after a save that the first tap started.
 */
const AFTER_TAP_MS = 600;
const AFTER_SAVE_MS = 500;
/** Two taps this close, in CSS pixels, are on the same spot. */
const SAME_SPOT = 40;
/** A label passes its click on to its control straight away. No finger is this quick. */
const PASSED_ON_MS = 25;

let last: { x: number; y: number; at: number } | null = null;
let savedAt = -Infinity;

/** Called by useAct when a save ends, because that is when lists change. */
export const noteSaved = () => { savedAt = performance.now(); };

function onClick(e: MouseEvent) {
  // Keyboards and screen readers report no clicks in `detail`. They say which control they are on.
  if (e.detail === 0 || !(e.target instanceof Element)) return;
  const control = e.target.closest("button, label, [role=button], [role=checkbox]");
  if (!control) return;
  const now = performance.now();
  if (last && now - last.at <= PASSED_ON_MS) return;
  const same = last !== null && Math.hypot(e.clientX - last.x, e.clientY - last.y) < SAME_SPOT;
  const since = last ? now - last.at : Infinity;
  // The queue has its own rule, which also explains itself: see useJustMoved.
  if (same && (since < AFTER_TAP_MS || now - savedAt < AFTER_SAVE_MS) && !control.closest("[data-own-tap-guard]")) {
    e.preventDefault();
    e.stopImmediatePropagation();
    return;
  }
  last = { x: e.clientX, y: e.clientY, at: now };
}

/** Holding Enter down must not press a button over and over. */
function onKeyDown(e: KeyboardEvent) {
  if (e.repeat && (e.key === "Enter" || e.key === " ") && e.target instanceof Element && e.target.closest("button, a")) e.preventDefault();
}

/** Watch the whole page. Returns a way to stop, for tests. */
export function installTapGuard(): () => void {
  window.addEventListener("click", onClick, true);
  window.addEventListener("keydown", onKeyDown, true);
  return () => {
    window.removeEventListener("click", onClick, true);
    window.removeEventListener("keydown", onKeyDown, true);
    last = null;
    savedAt = -Infinity;
  };
}
