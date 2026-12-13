import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const source = (file: string) => readFileSync(join(process.cwd(), file), 'utf8');
describe('shared compact scoped Connect toolbar', () => {
  it('uses the same icon toolbar on native and web', () => {
    for (const suffix of ['', '.web']) {
      const header = source('src/components/connect/ConnectThreadHeader' + suffix + '.tsx');
      expect(header).toContain('compactEmbedded && onWorkspaceSection');
      expect(header).toContain('<ScopedConnectToolbar');
    }
    const toolbar = source('src/components/connect/ScopedConnectToolbar.tsx');
    for (const key of ['home', 'community', 'connect']) expect(toolbar).toContain("key: '" + key + "'");
    expect(toolbar).toContain('dots-vertical');
    expect(toolbar).toContain('{callSlot}');
    expect(toolbar).toContain('Group Files / Organizer Office');
  });
  it('replaces the duplicate workspace tabs and routes files to the current scope', () => {
    const workspace = source('src/app/scope/index.tsx');
    const thread = source('src/components/BuklodConnectThread.tsx');
    expect(workspace).toContain("!(blueWorkspaceTabs && section === 'connect')");
    expect(workspace).toContain('onWorkspaceSection={openSection}');
    expect(thread).toContain('onOpenScopeFiles={onWorkspaceSection && officeEnabled');
    expect(thread).toContain("pathname: '/office/[scopeId]'");
    expect(thread).toContain('params: { scopeId: effectiveContainerId }');
  });
});
