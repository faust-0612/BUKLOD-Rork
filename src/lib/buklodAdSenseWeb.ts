const SCRIPT_ID = 'buklod-google-adsense-script';


function clean(value: string | undefined) {
  return String(value ?? '').trim();
}

const client = clean(process.env.EXPO_PUBLIC_ADSENSE_CLIENT_ID);
const liveIds =
  clean(process.env.EXPO_PUBLIC_ADS_ALLOW_LIVE_IDS).toLowerCase() === 'true';
const siteApproved =
  clean(process.env.EXPO_PUBLIC_ADSENSE_SITE_APPROVED).toLowerCase() === 'true';

function validClient(value: string) {
  return /^ca-pub-\d{16}$/.test(value);
}

export function buklodAdSenseTechnicalState() {
  return {
    platform: 'WEB' as const,
    provider: 'ADSENSE' as const,
    clientConfigured: validClient(client),
    siteApproved,
    liveIds,
    canLoadLiveScript: validClient(client) && siteApproved && liveIds,
  };
}

export function ensureWebAdSense() {
  if (typeof document === 'undefined' || !buklodAdSenseTechnicalState().canLoadLiveScript) return false;
  if (document.getElementById(SCRIPT_ID) || document.getElementById('buklod-adsense-auto-ads')) return true;
  const script = document.createElement('script');
  script.id = SCRIPT_ID;
  script.async = true;
  script.crossOrigin = 'anonymous';
  script.src = 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=' + encodeURIComponent(client);
  document.head.appendChild(script);
  return true;
}
