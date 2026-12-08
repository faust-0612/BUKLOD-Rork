const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const React = require('react');
const { act, create } = require('react-test-renderer');
const ts = require('typescript');
const scroll = require('../src/lib/buklodDashboardScroll.ts');

module.exports = async function verifyDashboardInsets() {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  let pathname, safeTop;
  const pushes = [];
  const noop = () => {};
  const status = { currentHeight: 0 };
  const native = {
    Platform: { OS: 'android' }, StatusBar: status,
    View: 'View', Text: 'Text', Pressable: 'Pressable', Image: 'Image',
    StyleSheet: { create: styles => styles },
    Keyboard: { addListener: () => ({ remove: noop }) },
    useWindowDimensions: () => ({ width: 390, fontScale: 1 }),
  };
  const ports = {
    react: React, 'react/jsx-runtime': require('react/jsx-runtime'),
    'expo-router': {
      usePathname: () => pathname, router: { push: route => pushes.push(route) },
      Tabs: Object.assign(props => React.createElement('Tabs', props), { Screen: 'Screen' }),
    },
    'react-native': native,
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: safeTop, bottom: 12 }) },
    '@expo/vector-icons': { MaterialCommunityIcons: 'Icon' },
    '@/lib/buklodDashboardScroll': scroll,
    '@/lib/buklodRouteDiagnostics': { rememberBuklodRoute: noop },
    '@/lib/buklodNavTypography': require('../src/lib/buklodNavTypography.ts'),
    '@/lib/buklodWebResponsivePolicy': {}, '@/lib/buklodScopeRoute': {},
    '@/features/season2/genesis/genesisContract': {
      isGenesisPreviewBuild: () => true, GENESIS_PALETTE: {}, GENESIS_IDENTITY: { title: 'Genesis' },
    },
    '@/providers/AuthProvider': { useAuth: () => ({ session: {}, profile: {} }) },
    '@/providers/BuklodScopeProvider': { useBuklodScope: () => ({ activeScope: { scope_type: 'PUBLIC' } }) },
    '@/providers/ComplianceProvider': { useCompliance: () => ({}) },
    '@/providers/RuntimeConfigProvider': { useRuntimeConfig: () => ({}) },
    '@/providers/BuklodThemeProvider': { useBuklodTheme: () => ({ theme: {} }) },
    '@/providers/NotificationProvider': { useNotifications: () => ({ unreadCount: 0, refreshUnread: noop }) },
  };
  function load(file) {
    const source = readFileSync(path.join(__dirname, '../src', file), 'utf8');
    const { outputText } = ts.transpileModule(source, { compilerOptions: {
      jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, esModuleInterop: true,
      target: ts.ScriptTarget.ES2022,
    } });
    const exports = {};
    Function('exports', 'require', outputText)(exports, name => {
      if (name in ports) return ports[name];
      if (name.startsWith('@/components/')) return name.split('/').pop();
      if (name.endsWith('.png')) return 1;
      throw new Error('Unexpected layout dependency ' + name);
    });
    return exports;
  }
  ports['@/lib/buklodSafeArea'] = load('lib/buklodSafeArea.ts');
  ports['@/components/BuklodAndroidDashboardTabs'] = load('components/BuklodAndroidDashboardTabs.tsx').default;
  const Layout = load('app/(tabs)/_layout.tsx').default;
  const Shell = load('components/BuklodNavSafeShell.tsx').default;
  for (pathname of ['/buklod', '/messages', '/hub', '/me', '/learn']) {
    for (const [provider, bar] of [[24, 24], [0, 54], [62, 24]]) {
      safeTop = provider;
      status.currentHeight = bar;
      const inset = Math.max(provider, bar);
      let mounted;
      await act(() => { mounted = create(React.createElement(Shell, {}, React.createElement(Layout))); });
      try {
        const root = mounted.root;
        const tabs = root.findByType('Tabs');
        assert.ok(tabs.findAllByType('Screen').some(s => '/' + s.props.name === pathname));
        assert.equal(tabs.props.tabBar(), null);
        assert.equal(tabs.props.screenOptions.headerShown, false);
        assert.equal(root.findAllByType('BuklodPersistentBottomNav').length, 1);
        function topSpacing(style) {
          const flat = Object.assign({}, ...[style].flat(Infinity));
          return (flat.paddingTop ?? flat.paddingVertical ?? flat.padding ?? 0)
            + (flat.marginTop ?? flat.marginVertical ?? flat.margin ?? 0);
        }
        assert.equal(topSpacing(tabs.props.screenOptions.sceneStyle), 0);
        for (let parent = tabs.parent; parent; parent = parent.parent) {
          if (parent.type === 'View') assert.equal(topSpacing(parent.props.style), 0, pathname);
        }
        const button = label => root.findAllByType('Pressable').find(b => b.props.accessibilityLabel === label);
        const menu = button('Open navigation menu');
        const header = menu.parent.parent;
        assert.equal(header.props.style.paddingTop, inset);
        assert.equal(header.props.style.minHeight, inset + 56);
        if (pathname === '/messages') {
          await act(() => scroll.reportBuklodDashboardScroll('connect', 150));
          assert.equal(header.props.style.minHeight, inset + 48);
          assert.equal(header.props.style.paddingTop, inset);
        }
        for (const control of [menu, button('Find a BUKLOD feature'), button('Notifications')]) {
          const style = control.props.style({ pressed: false });
          assert.ok((style.minHeight ?? style.height) >= 48);
          await act(() => control.props.onPress());
        }
        assert.equal(root.findByType('BuklodNavigationSideMenu').props.visible, true);
        assert.deepEqual(pushes.splice(0), ['/feature-search', '/notifications']);
      } finally {
        await act(() => mounted.unmount());
        scroll.resetBuklodDashboardScroll('connect');
      }
    }
  }
};
