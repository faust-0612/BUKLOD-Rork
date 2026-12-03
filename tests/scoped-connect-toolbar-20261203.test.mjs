import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const workspace = read('src/app/scope/index.tsx');
const thread = read('src/components/BuklodConnectThread.tsx');
const toolbar = read('src/components/connect/ScopedConnectToolbar.tsx');
test('single workspace toolbar and scope isolation', () => {
  assert.ok(workspace.includes("!(blueWorkspaceTabs && section === 'connect')"));
  assert.ok(workspace.includes('onWorkspaceSection={openSection}'));
  assert.ok(workspace.includes('onWorkspaceSection={onWorkspaceSection}'));
  assert.ok(workspace.includes('key={scope.scope_id}'));
  assert.ok(thread.includes("(mode === 'scope' && Boolean(onWorkspaceSection)) ||"));
  assert.ok(workspace.includes("workspaceScope?.scope_type === 'ORGANIZATION' || workspaceScope?.scope_type === 'CLUSTER'"));
});
test('native and web use the same accessible icon navigation', () => {
  for (const suffix of ['', '.web']) {
    const header = read('src/components/connect/ConnectThreadHeader' + suffix + '.tsx');
    assert.ok(header.includes('compactEmbedded && onWorkspaceSection'));
    assert.ok(header.includes('<ScopedConnectToolbar'));
  }
  for (const key of ['home', 'community', 'connect']) assert.ok(toolbar.includes("key: '" + key + "'"));
  assert.ok(toolbar.includes('accessibilityRole="tab"'));
  assert.ok(toolbar.includes('minHeight: 44'));
  assert.ok(toolbar.includes('onSection(tab.key)'));
});
test('call stays adjacent to menu; existing scope authorization and search remain', () => {
  assert.ok(toolbar.indexOf('{callSlot}') < toolbar.indexOf('accessibilityLabel="Conversation options"'));
  assert.ok(toolbar.includes('onSearch && action('));
  assert.ok(toolbar.includes('onFiles && action('));
  assert.ok(toolbar.includes('Group Files / Organizer Office'));
  assert.ok(toolbar.includes('{appearanceSlot}'));
  assert.ok(thread.includes('onOpenLibrary={() => setLibraryOpen(true)}'));
  assert.ok(thread.includes('onOpenScopeFiles={onWorkspaceSection && officeEnabled'));
  assert.ok(thread.includes("pathname: '/office/[scopeId]'"));
  assert.ok(thread.includes('params: { scopeId: effectiveContainerId }'));
  assert.ok(thread.includes('onWorkspaceSection ? (officeEnabled ? <BuklodScopeCallLauncher'));
});
