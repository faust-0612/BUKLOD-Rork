/** Schedule optional work after the first committed dashboard frame.
 * Cancellation prevents stale work on rapid tab switches. No network or timer
 * is required before routing; the short timer is only a fallback for hidden
 * browser tabs / unavailable frames. */
export function afterDashboardPaint(work: () => void): () => void {
  let done = false;
  let second = 0;
  const finish = () => {
    if (done) return;
    done = true;
    clearTimeout(backup);
    work();
  };
  const backup = setTimeout(finish, 120);
  const first = requestAnimationFrame(() => { if (!done) second = requestAnimationFrame(finish); });
  return () => {
    done = true;
    clearTimeout(backup);
    cancelAnimationFrame(first);
    if (second) cancelAnimationFrame(second);
  };
}
