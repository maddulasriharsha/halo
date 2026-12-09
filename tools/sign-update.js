// Signs a Mac update zip for Halo's own updater (macUpdate in main.js). Run by the GitHub build:
//   node tools/sign-update.js <zip> <version> <arch>
// The private key comes from the UPDATE_SIGNING_KEY secret (PEM). Writes <zip>.sig: an Ed25519 signature over
// "halo-update|<version>|<arch>|<sha512 of the zip>", so a file can't be swapped, renamed to another version or
// given to the other kind of Mac.
const crypto = require('crypto'), fs = require('fs');
const [zip, version, arch] = process.argv.slice(2);
const pem = process.env.UPDATE_SIGNING_KEY;
if (!zip || !version || !arch) { console.error('usage: sign-update.js <zip> <version> <arch>'); process.exit(2); }
if (!pem) { console.error('UPDATE_SIGNING_KEY is not set: Mac auto-update files are not signed'); process.exit(1); }
const hash = crypto.createHash('sha512').update(fs.readFileSync(zip)).digest('hex');
const msg = `halo-update|${version}|${arch}|${hash}`;
const sig = crypto.sign(null, Buffer.from(msg), crypto.createPrivateKey(pem)).toString('base64');
fs.writeFileSync(zip + '.sig', sig + '\n');
console.log('signed', zip, version, arch);
