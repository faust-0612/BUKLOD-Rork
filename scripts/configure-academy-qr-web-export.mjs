import { pathToFileURL } from 'node:url';

// The protected Genesis approval binds the Android artifact. Web forwarding
// requires independent approval bound to the exact web export and relay.
export async function configureExport() {
  throw new Error('Academy QR packaging blocked: protected web artifact approval unavailable');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  configureExport(...process.argv.slice(2)).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
