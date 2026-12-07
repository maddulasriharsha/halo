// Builds helper/halo-media.exe (the light Windows media helper) with the C# compiler that ships with
// Windows (.NET Framework 4), so nothing extra needs installing. Runs before `npm run dist` and in CI.
// On a Mac or Linux it does nothing.
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
if (process.platform !== 'win32') process.exit(0);

const win = process.env.WINDIR || 'C:\\Windows';
const fw = path.join(win, 'Microsoft.NET', 'Framework64', 'v4.0.30319');
const csc = path.join(fw, 'csc.exe');
const md = path.join(win, 'System32', 'WinMetadata');
const facades = [path.join(fw, 'System.Runtime.dll'), path.join(fw, 'System.Threading.Tasks.dll')];
const refs = [
  ...facades.filter(f => fs.existsSync(f)),
  ...['Windows.Foundation', 'Windows.Media', 'Windows.Storage', 'Windows.System'].map(n => path.join(md, n + '.winmd')),
];
const root = path.join(__dirname, '..');
const out = path.join(root, 'helper', 'halo-media.exe');
const args = ['/nologo', '/optimize+', '/platform:anycpu', '/target:exe', '/out:' + out, ...refs.map(r => '/r:' + r), path.join(root, 'helper', 'HaloMedia.cs')];
try {
  execFileSync(csc, args, { stdio: 'inherit' });
  console.log('built', path.relative(root, out));
} catch (e) {
  console.error('could not build the media helper (Halo will use media.ps1 instead)');
  process.exit(1);
}
