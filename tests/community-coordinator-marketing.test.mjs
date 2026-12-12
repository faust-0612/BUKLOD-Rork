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

import {COORDINATOR_REFERRAL_TARGET_CENTAVOS,COORDINATOR_TERRITORY_CENTAVOS,coordinatorReferralIncrement} from '../src/lib/communityCoordinatorCashPolicy.ts';
test('cash policy is exact centavos, not additive double referral',()=>{
 assert.equal(COORDINATOR_REFERRAL_TARGET_CENTAVOS,3000);
 assert.deepEqual(COORDINATOR_TERRITORY_CENTAVOS,{BARANGAY:100,MUNICIPALITY_CITY:50,PROVINCE:30});
 assert.equal(coordinatorReferralIncrement(2000),1000);
 assert.equal(coordinatorReferralIncrement(3000),0);
 assert.throws(()=>coordinatorReferralIncrement(3001));
 assert.throws(()=>coordinatorReferralIncrement(-1));
});

test('cash administration stays manual and standby referral is disabled by default',()=>{
 const sql=readFileSync('scripts/db-reconcile/community_coordinator_referral_standby.sql','utf8');
 assert.match(sql,/referral_enabled boolean not null default false/);
 assert.match(sql,/new.one_time_reward_centavos:=3000/);
 assert.doesNotMatch(sql,/update private\.buklod_pf_referrals/i);
 const ui=readFileSync('src/app/community-coordinator.tsx','utf8');
 assert.match(ui,/Record completed manual payment/);
 assert.match(ui,/buklod_ccs_admin_payout_batch_v1/);
});

test('manual settlement uses durable funded batch and does not generate new payment IDs',()=>{const src=readFileSync('src/app/community-coordinator.tsx','utf8');assert.match(src,/p_id:payoutBatch\.batch_id/);assert.match(src,/reservation remains/);assert.match(src,/p_confirm_no_transfer:true/);assert.match(src,/buklod_ccs_admin_record_funding_v1/);assert.match(src,/buklod_ccs_marketing_dashboard_v1/);});

import {buildCoordinatorInviteUrl} from '../src/lib/communityCoordinatorMarketing.ts';
test('QR uses same canonical referral URL without third-party QR service',()=>{assert.equal(buildCoordinatorInviteUrl('abc12345'),'https://buklod.expo.app/register?ref=ABC12345');assert.equal(buildCoordinatorInviteUrl('bad?redirect=evil'),null);const s=readFileSync('src/app/community-coordinator.tsx','utf8');assert.match(s,/BuklodQrMatrix value=\{inviteUrl\}/);assert.match(s,/outcomes\[x.id\]/);assert.match(s,/buklod_ccs_campaign_schedule_v1/);assert.match(s,/buklod_ccs_welfare_checkin_v1/);});

import {COORDINATOR_ORIENTATION,normalizeCoordinatorCredential} from '../src/lib/communityCoordinatorOrientation.ts';
test('coordinator ID input is constrained and orientation does not mint academic credits',()=>{
 assert.equal(normalizeCoordinatorCredential('BUKLOD-CCS:00000000-0000-4000-8000-000000000001'),'00000000-0000-4000-8000-000000000001');
 assert.equal(normalizeCoordinatorCredential('https://example.com'),null);
 assert.equal(COORDINATOR_ORIENTATION.length,4);
 const src=readFileSync('src/app/community-coordinator.tsx','utf8');
 assert.match(src,/buklod_ccs_verify_credential_v1/);
 assert.match(src,/buklod_ccs_orientation_submit_v1/);
 assert.match(src,/not Academy UC/);
});

test('career recognition and office retain separate geographic and financial authority',()=>{const sql=readFileSync('scripts/db-reconcile/community_coordinator_r1_candidate.sql','utf8');const ui=readFileSync('src/app/community-coordinator.tsx','utf8');assert.match(sql,/Sequential progression required/);assert.match(sql,/office_visible/);assert.match(ui,/Recognition does not change territorial authority or cash eligibility/);assert.match(ui,/buklod_ccs_office_read_v1/);assert.match(ui,/scopeId:'mine'/);});

test('protected complaint content is not exposed in ordinary admin review',()=>{const sql=readFileSync('scripts/db-reconcile/community_coordinator_r1_candidate.sql','utf8');assert.match(sql,/Independent protection workflow required/);assert.match(sql,/category not in \('PROTECTION','APPEAL'\)/);assert.match(sql,/protection_recusals/);assert.match(sql,/Assigned independent reviewer required/);});

import {parseVolunteerCode} from '../src/lib/communityCoordinatorVolunteer.ts';
import {buildCoordinatorPoster} from '../src/lib/communityCoordinatorMarketing.ts';
test('volunteer invitation and print poster use local, validated data',()=>{assert.equal(parseVolunteerCode('BUKLOD-VOLUNTEER:00000000-0000-4000-8000-000000000001'),'00000000-0000-4000-8000-000000000001');assert.equal(parseVolunteerCode('https://evil.example'),null);const matrix={size:21,data:new Uint8Array(441).fill(1)};const svg=buildCoordinatorPoster('abc12345',matrix);assert.match(svg,/https:\/\/buklod\.expo\.app\/register\?ref=ABC12345/);assert.doesNotMatch(svg,/<script|<image|foreignObject/);assert.equal(buildCoordinatorPoster('bad<script>',matrix),null);});

test('automatic enrollment adapter rejects other-account membership manipulation and ambiguous identity',()=>{const sql=readFileSync('scripts/db-reconcile/community_coordinator_enrollment_standby.sql','utf8');assert.match(sql,/auth\.uid\(\) is distinct from new\.user_id/);assert.match(sql,/geo_key=address_key/);assert.match(sql,/MULTIPLE_CANONICAL_IDENTITIES/);assert.match(sql,/risk_status is distinct from 'CLEAR'/);});

test('campaign milestones and development plans do not broaden organizational Action Tracker authority',()=>{const sql=readFileSync('scripts/db-reconcile/community_coordinator_r1_candidate.sql','utf8');assert.match(sql,/buklod_ccs_milestone_transition_v1/);assert.match(sql,/Reload changed milestone/);assert.match(sql,/where holder=u order by month desc/);assert.doesNotMatch(sql,/create or replace function private\.buklod_action_admin_v1/);});

test('welfare funding is independent, two-person reviewed and service evidence cannot mint BP',()=>{const sql=readFileSync('scripts/db-reconcile/community_coordinator_r1_candidate.sql','utf8');assert.match(sql,/Independent finance approval required/);assert.match(sql,/Insufficient independently approved welfare funds/);assert.match(sql,/w\.recommended_by<>u/);assert.match(sql,/'reward_activation',false/);assert.doesNotMatch(sql,/insert into public\.buklod_points_ledger/i);});

test('service BP standby preserves canonical claim flow and disables activation',()=>{const sql=readFileSync('scripts/db-reconcile/community_coordinator_bp_standby.sql','utf8');assert.match(sql,/enabled boolean not null default false/);assert.match(sql,/Canonical BP rule not approved/);assert.match(sql,/FINANCE_REVIEW/);assert.match(sql,/claim_state='voided'/);assert.doesNotMatch(sql,/insert into public\.buklod_point_rules/i);});

test('additional service categories are reviewed without minting BP',()=>{const sql=readFileSync('scripts/db-reconcile/community_coordinator_bp_standby.sql','utf8');assert.match(sql,/ccs_service_period_unique/);assert.match(sql,/ccs_service_campaign_unique/);assert.match(sql,/ccs_service_concern_unique/);assert.match(sql,/Campaign reserved for other service evidence/);assert.match(sql,/\('EXCEPTIONAL_PROJECT',500\)/);const ui=readFileSync('src/app/community-coordinator.tsx','utf8');assert.match(ui,/Verify evidence only/);assert.match(ui,/!serviceReview.enabled/);});

test('all service evidence awards use canonical rules and independent issuance',()=>{const sql=readFileSync('scripts/db-reconcile/community_coordinator_bp_standby.sql','utf8');assert.match(sql,/exceptional_enabled boolean not null default false/);assert.match(sql,/evidence_row.reviewer in \(u,p_holder\)/);assert.match(sql,/Canonical daily BP cap reached/);assert.match(sql,/Reward source conflict/);assert.match(sql,/Exceptional monthly cap reached/);});

test('leadership portfolio is isolated from theological UC and credentials',()=>{const sql=readFileSync('scripts/db-reconcile/community_coordinator_r1_candidate.sql','utf8');assert.match(sql,/leadership_portfolios/);assert.match(sql,/'academy_credit_enabled',false/);assert.match(sql,/p_consent>=80/);assert.doesNotMatch(sql,/insert into public\.buklod_university_uc_ledger/i);});

test('award function has distinct row and query aliases',()=>{const sql=readFileSync('scripts/db-reconcile/community_coordinator_bp_standby.sql','utf8').split('end $award$;')[0];assert.match(sql,/campaign_row buklod_ccs_private\.campaigns%rowtype/);assert.match(sql,/campaign_check\.id=evidence_row\.campaign_id/);assert.match(sql,/pending_evidence\.campaign_id/);assert.doesNotMatch(sql,/\bc\./);});

test('consolidated standby cannot mount coordinator hub or advertise its search shortcut',()=>{const src=readFileSync('src/app/community-coordinator.tsx','utf8');const nav=readFileSync('src/lib/buklodNavigationV2.ts','utf8');const gate=readFileSync('src/lib/communityCoordinatorMarketing.ts','utf8');assert.match(gate,/COORDINATOR_RELEASE_ENABLED: boolean = false/);assert.match(nav,/COORDINATOR_NAVIGATION_ENABLED: boolean = false/);assert.match(nav,/COORDINATOR_NAVIGATION_ENABLED \? \[/);assert.ok(src.indexOf('if(!COORDINATOR_RELEASE_ENABLED)')<src.indexOf('return <CoordinatorHub'));});

test('dedicated office messages retain appointment ACL and guarded Connect entry',()=>{const sql=readFileSync('scripts/db-reconcile/community_coordinator_r1_candidate.sql','utf8');assert.match(sql,/office_thread_access/);assert.match(sql,/office_messages_read_v1/);assert.match(sql,/Message rate limit/);const c=readFileSync('src/app/(tabs)/messages.tsx','utf8');assert.match(c,/COORDINATOR_RELEASE_ENABLED&&profileId/);assert.match(c,/Community Coordinator Office/);});

test('regional coverage and leadership credentials are isolated from shared geographic or academic authority',()=>{const sql=readFileSync('scripts/db-reconcile/community_coordinator_r1_candidate.sql','utf8');assert.match(sql,/Independent current-version review required/);assert.match(sql,/region_coverage/);assert.match(sql,/'credential_type','INTERNAL_LEADERSHIP_COMPLETION','academic_credit',false/);assert.doesNotMatch(sql,/insert into public\.buklod_university_uc_ledger/i);});

test('ordinary appointment termination requires notice and independent review',()=>{const s=readFileSync('scripts/db-reconcile/community_coordinator_r1_candidate.sql','utf8');assert.match(s,/Seven-day notice period not completed/);assert.match(s,/tr.requester=u/);assert.match(s,/seat.expires_at is distinct from tr.expected_expiry/);assert.match(s,/ccs_one_term_review/);});

test('office refresh fails closed when the server no longer confirms a selected appointment',()=>{
 const s=readFileSync('src/app/community-coordinator.tsx','utf8');
 assert.match(s,/confirmedThreads\.some\(\(t:\{appointment_id:string\}\)=>t.appointment_id===selectedOfficeThread.current\)\)clearOfficeThread\(\)/);
 assert.match(s,/function clearOfficeThread\(\)\{selectedOfficeThread.current='';\+\+officeThreadGeneration.current;officeMessageKey.current='';setOfficeThread\(''\);setOfficeMessages\(\[\]\);/);
 assert.match(s,/catch\{if\(current\(\)\)\{clearOfficeThread\(\);/);
});
