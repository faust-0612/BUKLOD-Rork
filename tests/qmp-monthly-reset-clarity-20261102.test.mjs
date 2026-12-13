import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const card = readFileSync('src/components/BuklodCommunityContributionCard.tsx', 'utf8');
const detail = readFileSync('src/app/community-contribution.tsx', 'utf8');
const history = readFileSync('supabase/migrations/20261101052000_buklod_qmp_lifetime_read_v1.sql','utf8');

test('member display uses BP and period; internal lifetime QMP history remains private and read-only', () => {
  assert.match(card, /View my BP · Period:\s*\{data\.period\.key\}/);
  assert.match(detail, /VIEW MY BP AND ACTIVITY/);
  for(const screen of [card,detail]) {
    assert.doesNotMatch(screen, /loadMyCommunityQmpHistory\(|Lifetime QMP:|THIS MONTH QMP|data\.this_month_qmp/);
  }
  assert.match(history,/WHERE a.user_id = v_actor/);
  assert.match(history,/auth.uid\(\)/);
  assert.doesNotMatch(history,/\b(?:UPDATE|DELETE|TRUNCATE|DROP|INSERT)\s+(?:INTO\s+|FROM\s+)?private\./i);
});

test('monthly estimate and finalized carried-forward earnings remain distinct', () => {
  assert.match(card, /TOTAL AVAILABLE REVENUE/);
  assert.match(card, /Finalized balance · Carries forward monthly · Excludes reserved and paid/);
  assert.match(card, /YOUR ESTIMATED REVENUE SHARE \(\{data\.period\.key\}\)/);
  assert.match(card, /Earn BP through genuine participation/);
  assert.match(detail, /Older finalized earnings carry forward/);
  assert.match(detail, /not a fixed BP-to-peso conversion/);
});

test('financial estimate remains read-only, provisional and non-withdrawable', () => {
  assert.match(card, /ESTIMATED REVENUE SHARE/);
  assert.match(card, /Estimate only · Not final · Not withdrawable/i);
  assert.match(card, /No fresh estimate/);
  assert.match(card, /Below ₱0\.01/);
  assert.match(card, /data\.estimate_status !== 'PROVISIONAL_ADMOB'/);
  assert.match(card, /data\.estimated_share_minor === null/);
  assert.match(card, /data\.period\.key !== monthly\.current_month_key/);
});
