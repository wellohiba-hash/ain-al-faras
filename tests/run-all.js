// Runs the page through the admin flows twice: once as a local demo (no Firebase),
// once against an in-memory stand-in for Firebase that mirrors the security rules for profiles.
// Usage: node tests/run-all.js      (needs the `playwright` package and a Chromium it can launch)
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
// the local copy is the same page with the Firebase config switched off
const local = html.replace(/var CFG=\{[\s\S]*?\},VER=/, 'var CFG=null,VER=');
if (local === html) throw new Error('could not switch Firebase off in index.html');
const localPath = path.join(os.tmpdir(), 'ain-al-faras-local-' + process.pid + '.html');
fs.writeFileSync(localPath, local, 'utf8');

const run = (file, args) => execFileSync(process.execPath, [path.join(__dirname, file), ...args], { stdio: 'inherit' });
try {
  console.log('== local demo ==');
  run('local-flow.js', [localPath]);
  console.log('== zones (two-box selector, Tripoli prices) ==');
  run('zones-flow.js', [localPath]);
  console.log('== shipping requests (accept, driver actions, search) ==');
  run('requests-flow.js', [localPath]);
  console.log('== notifications and drivers report ==');
  run('notify-flow.js', [localPath]);
  console.log('== phone numbers of stores and drivers ==');
  run('phones-flow.js', [localPath]);
  console.log('== barcodes: labels, scanner device, photo, camera ==');
  run('barcode-flow.js', [localPath]);
  console.log('== delivered orders not settled with the store ==');
  run('unsettled-flow.js', [localPath]);
  console.log('== delivery settings: cash limit and delivery photo ==');
  run('delivery-flow.js', [localPath]);
  console.log('== office pickup, late orders, corrected statuses ==');
  run('office-flow.js', [localPath]);
  console.log('== cloud (offline Firebase stand-in) ==');
  run('cloud-flow.js', [path.join(root, 'index.html')]);
  console.log('== sealed commission of each order ==');
  run('seal-flow.js', [path.join(root, 'index.html')]);
  console.log('== customer record for stores ==');
  run('record-flow.js', [path.join(root, 'index.html')]);
  console.log('== parcel rescue: the store decides after a failed delivery ==');
  run('rescue-flow.js', [path.join(root, 'index.html')]);
  console.log('== at the door: partial delivery, lower amount, parcel details ==');
  run('door-flow.js', [path.join(root, 'index.html')]);
  console.log('== appointments, calls and messages ==');
  run('chat-flow.js', [path.join(root, 'index.html')]);
  console.log('== exchange ==');
  run('exchange-flow.js', [path.join(root, 'index.html')]);
  console.log('== notifications while the app is closed ==');
  run('push-worker.js', []);
  run('push-flow.js', [path.join(root, 'index.html')]);
  console.log('== the customer confirms before the driver goes out ==');
  run('confirm-flow.js', [path.join(root, 'index.html')]);
  console.log('== search in the closed months ==');
  run('find-flow.js', [path.join(root, 'index.html')]);
  console.log('== public page for new stores ==');
  run('about-flow.js', []);
  console.log('\nALL SUITES PASSED');
} finally {
  fs.unlinkSync(localPath);
}
