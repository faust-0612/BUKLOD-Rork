import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildCoordinatorShareMessage,canPlanCampaign,CAMPAIGN_KINDS,MARKETING_MATERIALS} from '../src/lib/communityCoordinatorMarketing.ts';
test('marketing kit is neutral and uses only canonical validated invite codes',()=>{
 assert.equal(CAMPAIGN_KINDS.length,5);
 for(const m of MARKETING_MATERIALS){
  const text=buildCoordinatorShareMessage(m.id,'abc12345');
  assert.ok(text.endsWith('https://buklod.expo.app/register?ref=ABC12345'));
  assert.doesNotMatch(text,/guaranteed|earn money|church membership/i);
 }
 assert.equal(buildCoordinatorShareMessage('unknown','ABC12345'),null);
 assert.equal(buildCoordinatorShareMessage('intro','abc?redirect=bad'),null);
});
test('only active appointments enable new campaign creation',()=>{
 assert.equal(canPlanCampaign('ACTIVE'),true);
 for(const s of ['LEAVE','EXPIRED','RESIGNED','REVOKED',undefined])assert.equal(canPlanCampaign(s),false);
});
test('marketing is first and existing welfare remains in the authenticated route',()=>{
 const src=readFileSync('src/app/community-coordinator.tsx','utf8');
 assert.ok(src.indexOf("heading('Promotion & Marketing')")<src.indexOf("heading('Welfare & protection')"));
 assert.match(src,/if\(!session\)return <Redirect/);
 assert.match(src,/key=\{session.user.id\}/);
 assert.match(src,/loadMyBuklodReferralReconciliationV1/);
 assert.match(src,/Share.share/);
 assert.match(src,/buklod_ccs_case_v1/);
});
