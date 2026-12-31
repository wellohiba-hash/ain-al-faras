// The notification service: who is told, what is refused, and that only the phone can read the notice. Google and the push services are played by this file.
// Usage: node tests/push-worker.js
const fs = require('fs'), os = require('os'), path = require('path'), C = require('crypto'), { pathToFileURL } = require('url');
let bad = 0; const check = (n, ok, x) => { console.log((ok ? 'PASS ' : 'FAIL ') + n + (ok || x === undefined ? '' : ' :: ' + JSON.stringify(x).slice(0, 600))); if (!ok) bad++; };
const u = b => Buffer.from(b).toString('base64url');
const enc = v => v === null ? { nullValue: null } : typeof v === 'string' ? { stringValue: v } : typeof v === 'number' ? (Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v }) : typeof v === 'boolean' ? { booleanValue: v } : Array.isArray(v) ? { arrayValue: v.length ? { values: v.map(enc) } : {} } : { mapValue: { fields: F(v) } };
const F = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, enc(v)]));
const phone = (host, n) => { const e = C.createECDH('prime256v1'); e.generateKeys(); const auth = C.randomBytes(16); return { e, auth, sub: { e: 'https://' + host + '/' + n, p: u(e.getPublicKey()), a: u(auth), t: 1 } }; };
const hk = (ikm, salt, info, n) => Buffer.from(C.hkdfSync('sha256', ikm, salt, info, n));
function open(ph, body) { const b = Buffer.from(body), salt = b.subarray(0, 16), as = b.subarray(21, 86), ct = b.subarray(86);
  const ikm = hk(ph.e.computeSecret(as), ph.auth, Buffer.concat([Buffer.from('WebPush: info\0'), ph.e.getPublicKey(), as]), 32), d = C.createDecipheriv('aes-128-gcm', hk(ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16), hk(ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
  d.setAuthTag(ct.subarray(-16)); const t = Buffer.concat([d.update(ct.subarray(0, -16)), d.final()]); return JSON.parse(t.subarray(0, t.lastIndexOf(2)).toString()); }
(async () => {
  const f = path.join(os.tmpdir(), 'af-worker-' + process.pid + '.mjs'); fs.copyFileSync(path.join(__dirname, '..', 'push', 'worker.js'), f); const W = (await import(pathToFileURL(f))).default; fs.unlinkSync(f);
  const kp = C.generateKeyPairSync('ec', { namedCurve: 'P-256' }), jwk = kp.privateKey.export({ format: 'jwk' }), KEY = JSON.stringify({ x: jwk.x, y: jwk.y, d: jwk.d });
  const P = { st: phone('fcm.googleapis.com', 'st'), st2: phone('web.push.apple.com', 'st2'), dr: phone('updates.push.services.mozilla.com', 'dr'), adm: phone('fcm.googleapis.com', 'adm'), sf: phone('fcm.googleapis.com', 'sf'), evil: phone('evil.example.com', 'x'), evil2: phone('fcm.googleapis.com.evil.com', 'x') };
  const DB = { 'push/st': { r: 'user', d: { a: P.st.sub, b: P.st2.sub, c: P.evil.sub, d: P.evil2.sub } }, 'push/dr': { r: 'user', d: { a: P.dr.sub } }, 'push/admin': { r: 'office', d: { a: P.adm.sub } }, 'push/sf': { r: 'office', d: { a: P.sf.sub } } };
  const base = { id: 'AF-1', store: 'st', driver: 'dr', snm: 'متجر النور', dnm: 'أحمد', cust: 'مريم', zname: 'أبوسليم', cod: 180, status: 'out' };
  let sent = [], calls = [];
  global.fetch = async (url, o) => { url = String(url); calls.push(url); const tok = (o.headers.authorization || '').split('.')[2];
    if (url.startsWith('https://firestore.googleapis.com/')) { if (tok !== 'good') return new Response('{}', { status: 401 });
      if (url.endsWith(':runQuery')) return Response.json(Object.keys(DB).filter(k => DB[k].r === 'office').map(k => ({ document: { name: 'x/documents/' + k, fields: F(DB[k]) } })));
      const p = url.split('/documents/')[1]; return DB[p] ? Response.json({ fields: F(DB[p]) }) : new Response('{}', { status: 404 }); }
    sent.push({ url, h: o.headers, body: o.body }); return new Response('', { status: 201 }); };
  let bg = []; const ctx = { waitUntil: p => bg.push(p) };
  const tk = (who, sig) => 'Bearer ' + u('{}') + '.' + u(JSON.stringify({ email: who + '.3@ain-al-faras.firebaseapp.com' })) + '.' + (sig || 'good');
  const go = async (who, body, env, sig) => { sent = []; calls = []; const r = await W.fetch(new Request('https://w/send', { method: 'POST', headers: who ? { authorization: tk(who, sig) } : {}, body: typeof body === 'string' ? body : JSON.stringify(body) }), env || { KEY }, ctx); return { s: r.status, j: await r.json(), r }; };
  const who = () => sent.map(x => x.url.split('/').pop()).sort().join(), read = n => { const x = sent.find(x => x.url.endsWith('/' + n)); return x && open(P[n], x.body); };
  const set = x => { DB['orders/AF-1'] = Object.assign({}, base, x); };

  set({ px: { k: 'part', v: 120.5, n: 'القميص', a: '' } }); let r = await go('dr', { k: 'px', id: 'AF-1' }), m = read('st');
  check('W1 the store\'s phones get the request, nobody else, no strange address', r.s === 200 && r.j.ok === 2 && who() === 'st,st2', [r.j, who()]);
  check('W2 the phone can open it and reads the amounts', m && m.t.includes('ينتظر موافقتك') && m.b.includes('120.5') && m.b.includes('180') && m.g === 'AF-1' && !m.a, m);
  const v = /^vapid t=(.+)\.(.+)\.(.+), k=(.+)$/.exec(sent[0].h.authorization), cl = JSON.parse(Buffer.from(v[2], 'base64url'));
  check('W3 signed with the secret key for that push service', C.verify('sha256', Buffer.from(v[1] + '.' + v[2]), { key: kp.publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(v[3], 'base64url')) && cl.aud === new URL(sent[0].url).origin && cl.exp > Date.now() / 1000 && cl.exp < Date.now() / 1000 + 86400, cl);
  const kr = await (await W.fetch(new Request('https://w/key'), { KEY }, ctx)).json(); check('W4 the public key matches and the secret is not given', kr.k === v[4] && Object.keys(kr).join() === 'k');
  set({ px: { k: 'part', v: 120, n: 'x', a: 'ok' } }); await go('st', { k: 'pxa', id: 'AF-1' }); check('W5 the answer goes to the driver', who() === 'dr' && read('dr').t.includes('تمت الموافقة') && read('dr').b.includes('120'));
  r = await go('dr', { k: 'px', id: 'AF-1' }); check('W6 an event that is not true on the order sends nothing', r.j.ok === 0 && !sent.length);
  set({ ms: [{ u: 'dr', r: 'driver', x: 'وصلت', t: 1 }] }); await go('dr', { k: 'ms', id: 'AF-1' }); check('W7 a message goes to the store and the office, not its writer', who() === 'adm,sf,st,st2' && read('st').b.includes('أحمد: وصلت') && read('adm').a === 1, who());
  r = await go('st', { k: 'ms', id: 'AF-1' }); check('W8 nobody can resend another\'s message', !sent.length);
  set({ ms: [{ u: 'sf', r: 'office', x: 'سنتابع', t: 1 }] }); await go('sf', { k: 'ms', id: 'AF-1' }); check('W9 the employee is shown as the office', who() === 'adm,dr,st,st2' && read('dr').b.startsWith('المكتب:'));
  set({ status: 'delivered' }); await go('dr', { k: 'done', id: 'AF-1', n: 3 }); check('W10 several are one notice', read('st').t.includes('3') && read('st').g === 'many');
  set({ status: 'request', driver: '' }); await go('st', { k: 'new', id: 'AF-1' }); check('W11 a new request goes to the office', who() === 'adm,sf' && read('sf').b.includes('متجر النور'));
  set({}); await go('admin', { k: 'assign', id: 'AF-1', n: 1 }); check('W12 a new task goes to the driver', who() === 'dr' && read('dr').t.includes('بعهدتك'));
  for (const [n, a, st] of [['a false sign-in', ['dr', { k: 'assign', id: 'AF-1' }, null, 'fake'], 403], ['no sign-in', ['', { k: 'assign', id: 'AF-1' }], 401], ['an unknown kind', ['dr', { k: 'constructor', id: 'AF-1' }], 400], ['a path in place of a number', ['dr', { k: 'px', id: '../users/admin' }], 400], ['an unknown order', ['dr', { k: 'px', id: 'AF-9' }], 404], ['not JSON', ['dr', 'x'], 400], ['too long', ['dr', 'x'.repeat(501)], 400], ['no key yet', ['dr', { k: 'px', id: 'AF-1' }, {}], 503]]) { r = await go(...a); check('R ' + n + ' is refused', r.s === st && !sent.length, r); }
  const keep = global.setTimeout; global.setTimeout = f => keep(f, 0); bg = []; r = await go('dr', { k: 'test' }); await Promise.all(bg); global.setTimeout = keep; check('W13 the test goes to one\'s own phone only', r.j.ok === 1 && who() === 'dr' && read('dr').a === 1);
  const h1 = await (await W.fetch(new Request('https://w/'), {}, ctx)).text(), h2 = await (await W.fetch(new Request('https://w/'), { KEY }, ctx)).text(); check('W14 the setup page shows only while there is no key, and never the key', h1.includes('generateKey') && !h2.includes('generateKey') && !h2.includes(jwk.d));
  const op = await W.fetch(new Request('https://w/send', { method: 'OPTIONS' }), { KEY }, ctx); check('W15 only our site may call it from a browser', op.headers.get('access-control-allow-origin') === 'https://wellohiba-hash.github.io');
  console.log(bad ? bad + ' FAILED' : 'ALL PUSH SERVICE CHECKS PASSED'); process.exit(bad ? 1 : 0);
})().catch(e => { console.error('TEST CRASH', e); process.exit(1); });
