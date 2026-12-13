import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
test('Home and Bayanihan refresh only in focus/foreground with overlap protection', () => {
  for (const path of ['src/components/BuklodUnifiedEarningsHomeCard.tsx', 'src/app/bayanihan/index.tsx']) {
    const s = read(path);
    assert.match(s, /useFocusEffect\(useCallback/);
    assert.match(s, /AppState\.currentState === 'active'/);
    assert.match(s, /clearInterval\(timer\)/);
    assert.match(s, /inFlight(?:Ref)?\.current/);
    assert.match(s, /60_000 \+ Math\.floor\(Math\.random\(\) \* 30_000\)/);
  }
  const home = read('src/components/BuklodUnifiedEarningsHomeCard.tsx');
  assert.match(home, /key=\{JSON\.stringify\(\[userId, props\.scopeId/);
  assert.match(home, /estimate_status === 'STALE'/);
  assert.match(home, /Revenue source:/);
  assert.match(home, /QMP last checked:/);
  assert.match(home, /Not finalized, funded, or withdrawable/);
});
test('provider reconciliation preserves verified daily source and bounded transient retry', () => {
  const s = read('supabase/functions/buklod-admob-revenue-preview-sync/index.ts');
  assert.match(s, /summarizeDatedAdmobReport/);
  assert.match(s, /buklod_write_admob_daily_preview_v2/);
  assert.match(s, /attempt === 0 && \(response\.status === 429 \|\| response\.status >= 500\)/);
  assert.match(s, /attempt >= 1/);
  assert.match(s, /oauth_error_code: safeOauthCode/);
  assert.match(s, /cash_credited: false, withdrawable: false/);
  assert.match(s, /hasGatewayVerifiedServiceRoleSecretKey/);
});
