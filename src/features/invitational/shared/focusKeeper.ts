/**
 * Keeps the keyboard's place. When the focused control is removed or disabled, browsers
 * drop focus to the top of the page. This puts it back on the control, or on the
 * heading of the part of the page it was in.
 */
let path: HTMLElement[] = []; // the last focused element outside a dialog, then everything around it
const DIALOG = "[role=dialog], [role=alertdialog]";
let waiting = false;

const usable = (el: HTMLElement) => el.isConnected && !el.matches(":disabled");

function focusNear(el: HTMLElement) {
  const place = el.closest("header, nav") ? document.querySelector<HTMLElement>("main") : el;
  const target = place?.querySelector<HTMLElement>("h1, h2") ?? place;
  if (!target) return;
  // Reachable by this script, but not with Tab.
  if (!target.hasAttribute("tabindex")) target.tabIndex = -1;
  target.focus({ preventScroll: true });
}

function check() {
  waiting = false;
  const active = document.activeElement;
  const from = path[0];
  if (!from || document.querySelector(DIALOG) || (active && active !== document.body)) return;
  if (usable(from)) from.focus({ preventScroll: true });
  // Still there but switched off: wait until it comes back or goes away.
  else if (!from.isConnected) {
    const around = path.find((el) => el.isConnected && (el.matches("main, header") || el.querySelector("h1, h2")));
    if (around) focusNear(around);
  }
}
const checkSoon = () => {
  if (waiting) return;
  waiting = true;
  requestAnimationFrame(check);
};

function onFocusIn(e: FocusEvent) {
  // A dialog closes soon. What opened it is the place to go back to.
  if (e.target instanceof Element && e.target.closest(DIALOG)) return;
  path = [];
  for (let el = e.target instanceof HTMLElement ? e.target : null; el; el = el.parentElement) path.push(el);
}
/** Someone left the control on purpose, such as with "Done" on a phone keyboard. Don't pull them back later. */
function onFocusOut(e: FocusEvent) {
  const left = e.target;
  if (e.relatedTarget || !(left instanceof HTMLElement)) return;
  requestAnimationFrame(() => {
    if (left === path[0] && usable(left) && document.hasFocus() && document.activeElement === document.body && !document.querySelector(DIALOG)) path = [];
  });
}
function onPointerDown(e: PointerEvent) {
  // Someone pressed an empty part of the page on purpose.
  if (e.target instanceof Element && !e.target.closest("button, a, input, select, textarea, label, [tabindex]")) path = [];
}

/** Watch the whole page. Returns a way to stop, for tests. */
export function installFocusKeeper(): () => void {
  document.addEventListener("focusin", onFocusIn);
  document.addEventListener("focusout", onFocusOut);
  document.addEventListener("pointerdown", onPointerDown);
  const changes = new MutationObserver(checkSoon);
  changes.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["disabled"] });
  return () => {
    document.removeEventListener("focusin", onFocusIn);
    document.removeEventListener("focusout", onFocusOut);
    document.removeEventListener("pointerdown", onPointerDown);
    changes.disconnect();
    path = [];
  };
}
