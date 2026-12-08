const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");
const React = require("react");
const { act, create } = require("react-test-renderer");

module.exports = async function verifyFirstView(placement, placementId) {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const events = [],
    pushes = [];
  let consent = false;
  let rejectNative, resolveNative;
  const sdk = {
    TestIds: { NATIVE: "synthetic-native" },
    NativeAd: {
      createForAdRequest: () =>
        new Promise((resolve, reject) => {
          resolveNative = resolve;
          rejectNative = reject;
        }),
    },
    NativeAdView: "SdkNative",
    NativeAsset: "SdkAsset",
    NativeMediaView: "SdkMedia",
    NativeAssetType: { HEADLINE: "headline" },
    NativeAdEventType: { IMPRESSION: "impression" },
    BannerAd: "SdkBanner",
    BannerAdSize: { MEDIUM_RECTANGLE: "rectangle" },
  };
  const noop = () => {};
  const ports = {
    "react-native": {
      AppState: {
        currentState: "active",
        addEventListener: () => ({ remove: noop }),
      },
      Platform: { OS: "android" },
      StyleSheet: { create: (x) => x },
      useWindowDimensions: () => ({ width: 390 }),
      View: "View",
      Text: "Text",
      ScrollView: "ScrollView",
      Pressable: "Pressable",
      ActivityIndicator: "Spinner",
    },
    "expo-router": {
      usePathname: () => "/" + placement,
      useFocusEffect: (fn) => React.useEffect(fn, [fn]),
      router: { push: (route) => pushes.push(route) },
      Redirect: "Redirect",
    },
    "react-native-google-mobile-ads": sdk,
    "@/lib/buklodAdCoverageTelemetry": { useBuklodAdCoverage: noop },
    "@/lib/buklodAdUnits": {
      getBuklodBannerUnitId: () => "synthetic-banner",
      buklodAdsTestMode: true,
      diagnosticPlacementFor: (p) => p,
    },
    "@/lib/buklodAdDiagnostics": {
      recordBuklodAdEvent: (_, event) => events.push(event),
    },
    "@/lib/buklodGlobalAdController": {
      getBuklodPassiveAdRequestWaitMs: () => 0,
      isBuklodPassiveAdAllowed: () => true,
      reserveBuklodPassiveAdRequest: () => true,
      canRetainBuklodLoadedNativeCreative: () => true,
      getBuklodAdSafetyRevision: () => 0,
      subscribeBuklodAdSafety: () => noop,
    },
    "@/lib/buklodAdViewport": {
      useBuklodAdViewportGate: () => ({ ref: null, eligible: true }),
    },
    "@/hooks/useBuklodCommunityAdViewability": {
      useBuklodCommunityInlineVisibility: () => true,
    },
    "@/providers/AdsProvider": {
      useAds: () => ({ ready: true, canRequestAds: consent }),
    },
    "@/providers/NetworkProvider": {
      useNetwork: () => ({ isConnected: true, isInternetReachable: true }),
    },
    "@/lib/buklodAdMonetizationPolicy": { AD_SLOT_REMOUNT_COOLDOWN_MS: 120000 },
    "@/lib/buklodNativeAdRecovery": {
      preferBannerAfterNativeFailures: () => false,
      noteNativeRequestFailed: noop,
      noteNativeRequestSucceeded: noop,
    },
    "@/components/BuklodDashboardAdWarmup": {
      getBuklodDashboardAdPreloadState: () => "empty",
      noteBuklodDashboardNativeAdOwned: noop,
      releaseBuklodDashboardNativeAdOwned: noop,
    },
    "@/lib/buklodVisual": { buklodVisual: { space: { screen: 12 } } },
    "@/lib/buklodWebResponsivePolicy": {},
    "@/providers/BuklodThemeProvider": {
      useBuklodTheme: () => ({ theme: {} }),
    },
    "@/features/season2/genesis/genesisContract": {
      isGenesisPreviewBuild: () => true,
    },
    "@/features/season2/genesis/GenesisVisuals": {
      GenesisHomeHero: "Hero",
      GenesisCosmosBackground: "Background",
    },
    "@/components/BuklodSystemAnnouncementBoard": {
      BuklodSystemAnnouncementBoard: "Announcements",
    },
  };
  Object.assign(ports["react-native"], {
    AccessibilityInfo: {
      isReduceMotionEnabled: async () => true,
      addEventListener: () => ({ remove: noop }),
    },
    Animated: {
      View: "AnimatedView",
      Value: class {
        stopAnimation() {}
        setValue() {}
      },
    },
  });
  Object.assign(ports, {
    "expo-linear-gradient": { LinearGradient: "Gradient" },
    "@expo/vector-icons": { MaterialCommunityIcons: "Icon" },
    "react-native-svg": {
      __esModule: true,
      default: "Svg",
      Circle: "Circle",
      Ellipse: "Ellipse",
      Path: "Path",
    },
    "./GenesisFirstLightScene": { GenesisFirstLightScene: "FirstLight" },
    "./GenesisLivingWorldLayer": "WorldLayer",
    "./genesisContract": {
      GENESIS_IDENTITY: { title: "Genesis" },
      resolveGenesisMotion: () => ({ ambient: false }),
    },
    "./genesisDeviceQuality": { getGenesisDeviceQuality: () => "balanced" },
  });
  function load(path, named = false) {
    const js = ts.transpileModule(
      fs.readFileSync("src/" + path + ".tsx", "utf8"),
      {
        compilerOptions: {
          jsx: ts.JsxEmit.ReactJSX,
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2022,
          esModuleInterop: true,
        },
      },
    ).outputText;
    const exports = {};
    new Function("require", "exports", js)((name) => {
      if (name === "react" || name.startsWith("react/")) return require(name);
      if (name in ports) return ports[name];
      if (name.startsWith("@/components/"))
        return (props) => React.createElement(name.split("/").pop(), props);
      return {};
    }, exports);
    return named ? exports : exports.default;
  }
  ports["@/components/BuklodCommunityInlineAd"] = load(
    "components/BuklodCommunityInlineAd.android",
  );
  const FirstView = load("components/BuklodFirstViewAd.android");
  ports["@/components/BuklodFirstViewAd"] = FirstView;
  ports["@/providers/BuklodThemeProvider"].useBuklodTheme = () => ({
    theme: {},
    paletteId: "cloudWhite",
  });
  ports["@/features/season2/genesis/GenesisVisuals"] = load(
    "features/season2/genesis/GenesisVisuals",
    true,
  );
  const Screen = placement === "home" ? load("app/(tabs)/hub") : FirstView;
  const element = () => React.createElement(Screen, { placement, placementId });
  let tree;
  try {
    await act(async () => {
      tree = create(element());
    });
    const slot = tree.root.findByType(FirstView);
    assert.equal(slot.props.placementId, placementId);
    assert.equal(
      slot.findAllByType("View").length,
      0,
      "denied consent must collapse the dashboard slot",
    );
    assert.deepEqual(events, []);
    consent = true;
    await act(async () => tree.update(element()));
    assert.equal(slot.findByType("View").props.pointerEvents, "none");
    if (placement === "home") {
      const button = tree.root.findByProps({
        accessibilityLabel: "Kingdom · Living World",
      });
      assert.equal(button.props.accessibilityRole, "button");
      for (let node = button; node; node = node.parent) {
        assert.notEqual(node.props.pointerEvents, "none");
        assert.notEqual(node.props.pointerEvents, "box-only");
      }
      button.props.onPress();
      assert.deepEqual(pushes, ["/games"]);
    }
    await act(async () => rejectNative(new Error("synthetic no-fill")));
    const banner = slot.findByType("SdkBanner");
    const shell = () => banner.parent.parent;
    assert.equal(shell().props.pointerEvents, "none");
    assert.equal(
      shell().props.importantForAccessibility,
      "no-hide-descendants",
    );
    assert.equal(slot.findAllByType("Text").length, 0);
    await act(async () => banner.props.onAdLoaded());
    assert.equal(shell().props.pointerEvents, "auto");
    assert.notEqual(
      shell().props.importantForAccessibility,
      "no-hide-descendants",
    );
    assert.equal(slot.findByType("Text").props.children, "Sponsored");
    assert.equal(events.includes("ad_impression"), false);
    banner.props.onAdImpression();
    assert.equal(events.filter((x) => x === "ad_impression").length, 1);
    await act(async () =>
      banner.props.onAdFailedToLoad(new Error("synthetic terminal failure")),
    );
    assert.equal(slot.findAllByType("SdkBanner").length, 0);
    assert.equal(slot.findByType("View").props.pointerEvents, "none");
    await act(async () => tree.unmount());
    await act(async () => {
      tree = create(element());
    });
    let impression;
    let destroyed = false;
    const creative = {
      headline: "Fixture headline",
      addAdEventListener: (event, fn) => {
        assert.equal(event, "impression");
        impression = fn;
        return { remove: noop };
      },
      destroy: () => {
        destroyed = true;
      },
    };
    await act(async () => resolveNative(creative));
    assert.equal(tree.root.findByType("SdkNative").props.nativeAd, creative);
    assert.equal(tree.root.findAllByType("SdkBanner").length, 0);
    assert.equal(events.filter((x) => x === "ad_impression").length, 1);
    impression();
    assert.equal(events.filter((x) => x === "ad_impression").length, 2);
    consent = false;
    await act(async () => tree.update(element()));
    assert.equal(tree.root.findAllByType("SdkNative").length, 0);
    assert.equal(destroyed, true);
  } finally {
    if (tree) await act(async () => tree.unmount());
  }
};
