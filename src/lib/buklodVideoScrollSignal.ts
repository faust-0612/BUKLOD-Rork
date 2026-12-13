/** Shared playback pause: one clock, no hidden audio while a feed scrolls. */
export const BUKLOD_VIDEO_SCROLL_IDLE_MS = 180;
type Listener = (scrolling: boolean) => void;
const listeners = new Set<Listener>();
let scrolling = false;
let idleTimer: ReturnType<typeof setTimeout> | null = null;
let lastScrollAt = 0;
function finishScrollWhenIdle() {
  const remaining = BUKLOD_VIDEO_SCROLL_IDLE_MS - (Date.now() - lastScrollAt);
  if (remaining > 0) {
    idleTimer = setTimeout(finishScrollWhenIdle, remaining);
    return;
  }
  idleTimer = null;
  scrolling = false;
  listeners.forEach(listener => listener(false));
}
export function subscribeBuklodVideoScroll(listener: Listener) {
  listeners.add(listener);
  listener(scrolling);
  return () => { listeners.delete(listener); };
}
export function noteBuklodVideoScroll() {
  lastScrollAt = Date.now();
  if (!scrolling) {
    scrolling = true;
    listeners.forEach(listener => listener(true));
  }
  // One idle check per burst rather than cancel/recreate on every 16ms event.
  if (idleTimer === null) idleTimer = setTimeout(finishScrollWhenIdle, BUKLOD_VIDEO_SCROLL_IDLE_MS);
}
