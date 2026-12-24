import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('startup preserves login, maintenance, mandatory update, pilot and privacy gate ordering',()=>{
 const s=read('src/app/index.tsx');
 const gates=['if (!session) return <Redirect','if (config?.maintenance_mode)','if (config?.update_required)','if (config?.pilot_access_required','if (requiresAcceptance)','if (!bootReady','if (isGenesisPreviewBuild() && !profile)','if (isGenesisPreviewBuild()) return <Redirect'];
 let previous=0;
 for(const gate of gates){const next=s.indexOf(gate,previous);assert.ok(next>previous,gate);previous=next;}
 const tabs=read('src/app/(tabs)/_layout.tsx');
 assert.ok(tabs.indexOf('if (requiresAcceptance)')<tabs.indexOf('if (!profile)'));
 assert.match(tabs,/membershipState === 'loading'/);
});
test('root mandatory update boundary remains independent of visual readiness',()=>{
 const root=read('src/app/_layout.tsx');
 const guard=read('src/components/BuklodMandatoryUpdateBoundary.tsx');
 assert.match(root,/<BuklodMandatoryUpdateBoundary>/);
 assert.match(guard,/config\?\.update_required/);
 assert.match(guard,/pointerEvents=\{blocked \? 'none' : 'auto'\}/);
});
