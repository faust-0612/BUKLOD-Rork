import { connectOutboxRetryDelay } from './connectOutboxRetry.mjs';
/** Standalone foreground recovery; all I/O and authorization injected. */
export async function drainConnectAccountOutbox(deps) {
  if (!deps.shouldContinue()) return false;
  const candidates = (await deps.list()).filter(item => !deps.isFocused(item.context)).filter(item => {
    const delay = connectOutboxRetryDelay(item.row);
    if (delay > 0) { deps.onDeferred?.(delay); return false; }
    return true;
  });
  const batch = candidates.slice(0, 20);
  let authorizationDeferred = false;
  for (const {context, row} of batch) {
    if (!deps.shouldContinue() || authorizationDeferred) return false;
    await deps.runRoom(context, async () => {
      if (!deps.shouldContinue() || deps.isFocused(context)) return;
      const latest = await deps.get(context, row.id);
      if (!latest || latest.state !== 'queued' || !deps.shouldContinue() || deps.isFocused(context)) return;
      const delay = connectOutboxRetryDelay(latest);
      if(delay>0) {deps.onDeferred?.(delay); return;}
      if (!(await deps.authorize(context))) { authorizationDeferred = true; return; }
      if (!deps.shouldContinue() || deps.isFocused(context)) return;
      let receipt;
      try {
        receipt = await deps.send(context, latest);
      } catch (error) {
        // On a lost connection leave the same UUID queued. While connected,
        // keep ambiguous/permanent failures for explicit retry rather than spin.
        if (deps.shouldContinue()) {
          const current = await deps.get(context, row.id);
          if (current?.state === 'queued' && deps.shouldContinue()) {
            const next = await deps.fail(context, current, error);
            if(next?.state==='queued')deps.onDeferred?.(connectOutboxRetryDelay(next));
            else deps.onResult(context, row.id, null);
          }
        }
        return;
      }
      // A receipt is authoritative even if the local delete fails. A future
      // retry uses the same server UUID and validates the existing payload.
      if (deps.shouldContinue()) {
        await deps.remove(context, row.id).catch(() => undefined);
        deps.onResult(context, row.id, receipt);
      }
    });
  }
  return deps.shouldContinue() && !authorizationDeferred && candidates.length > batch.length;
}
