// Runs after the app is packed, before the Mac disk image is made.
// Halo has no paid Apple developer certificate, and an Apple Silicon Mac calls an app with no signature at all
// "damaged". An ad-hoc signature (free, no certificate) turns that into the normal "unidentified developer" prompt,
// which the user can allow with right-click → Open, or System Settings → Privacy & Security → Open Anyway.
const { execFileSync } = require('child_process');
const path = require('path');

exports.default = async function (ctx) {
  if (ctx.electronPlatformName !== 'darwin') return;
  const app = path.join(ctx.appOutDir, `${ctx.packager.appInfo.productFilename}.app`);
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'inherit' });
  execFileSync('codesign', ['--verify', '--deep', '--strict', app], { stdio: 'inherit' });
};
