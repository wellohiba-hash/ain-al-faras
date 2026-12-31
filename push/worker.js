/* Ain Al-Faras: sends a notification to a phone even when the app is closed. Runs on Cloudflare Workers.
   It keeps no data. The app says «something happened on order X»; this code reads the order from Firestore with the caller's own sign-in,
   so the Firestore rules decide what he may see, and it writes the text itself: a caller cannot send words of his own to anyone.
   One secret is needed, named KEY. Open the worker's address once: it makes the key inside your browser and shows where to put it. */
const PROJECT = 'ain-al-faras', ORIGIN = 'https://wellohiba-hash.github.io', APP = ORIGIN + '/ain-al-faras/';
const FS = 'https://firestore.googleapis.com/v1/projects/' + PROJECT + '/databases/(default)/documents';
const te = new TextEncoder();
const b64 = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const un64 = s => Uint8Array.from(atob(String(s).replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const cat = (...a) => { const r = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { r.set(x, i); i += x.length; } return r; };

export default {
  async fetch(req, env, ctx) {
    const cors = { 'Access-Control-Allow-Origin': ORIGIN, 'Access-Control-Allow-Headers': 'authorization,content-type', 'Access-Control-Allow-Methods': 'GET,POST', 'Access-Control-Max-Age': '86400', Vary: 'Origin' };
    const say = (o, s) => new Response(JSON.stringify(o), { status: s || 200, headers: { ...cors, 'content-type': 'application/json' } });
    const path = new URL(req.url).pathname;
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    let key = null;
    try { key = JSON.parse(env.KEY); if (!key.d || !key.x || !key.y) key = null; } catch (e) {}
    if (path === '/key') return key ? say({ k: b64(cat(new Uint8Array([4]), un64(key.x), un64(key.y))) }) : say({ e: 'no key' }, 503);
    if (path === '/send' && req.method === 'POST') {
      if (!key) return say({ e: 'no key' }, 503);
      try { return say(await send(req, key, ctx)); } catch (e) { return say({ e: e.pub || 'error' }, e.st || 500); }
    }
    if (path === '/') return new Response(key ? done : setup, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-frame-options': 'DENY' } });
    return say({ e: 'not found' }, 404);
  }
};
const fail = (st, pub) => Object.assign(new Error(pub), { st, pub });

/* ---- Firestore, always as the caller ---- */
const val = v => !v ? null : 'stringValue' in v ? v.stringValue : 'integerValue' in v ? +v.integerValue : 'doubleValue' in v ? v.doubleValue : 'booleanValue' in v ? v.booleanValue
  : v.mapValue ? obj(v.mapValue.fields) : v.arrayValue ? (v.arrayValue.values || []).map(val) : null;
const obj = f => { const o = {}; for (const k in f || {}) o[k] = val(f[k]); return o; };
async function read(path, auth) {
  const r = await fetch(FS + '/' + path, { headers: { authorization: auth } });
  if (r.status === 404) return null;
  if (!r.ok) throw fail(r.status === 401 || r.status === 403 ? 403 : 502, 'read');
  return obj((await r.json()).fields);
}
async function office(auth) {
  const r = await fetch(FS + ':runQuery', { method: 'POST', headers: { authorization: auth, 'content-type': 'application/json' }, body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'push' }], where: { fieldFilter: { field: { fieldPath: 'r' }, op: 'EQUAL', value: { stringValue: 'office' } } }, limit: 10 } }) });
  if (!r.ok) throw fail(502, 'office');
  return (await r.json()).filter(x => x.document).map(x => ({ u: x.document.name.split('/').pop(), ...obj(x.document.fields) }));
}

/* ---- who is told, and what. Everything is checked against the order as it is now ---- */
const cut = (s, n) => { s = String(s == null ? '' : s); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
const lyd = n => Math.round((+n || 0) * 100) / 100 + ' د.ل';
const KIND = {
  px: o => o.status === 'out' && o.px && !o.px.a && { to: ['s'], t: 'المندوب ينتظر موافقتك', b: cut(o.cust, 40) + ': يدفع ' + lyd(o.px.v) + ' بدل ' + lyd(o.cod) + '. ' + cut(o.px.n, 80) },
  pxa: o => o.status === 'out' && o.px && o.px.a && { to: ['d'], t: o.px.a === 'ok' ? 'تمت الموافقة على التعديل' : 'رُفض التعديل', b: cut(o.cust, 40) + '، المبلغ ' + lyd(o.px.a === 'ok' ? o.px.v : o.cod) },
  ms: (o, n, me) => { const m = (o.ms || []).slice(-1)[0]; return m && m.u === me && { to: ['s', 'd', 'o'], t: 'رسالة على الطلب ' + o.id, b: (m.r === 'store' ? o.snm || 'المتجر' : m.r === 'driver' ? 'المندوب ' + (o.dnm || '') : 'المكتب') + ': ' + cut(m.x, 140) }; },
  pp: o => o.status === 'out' && o.pp && { to: ['s'], t: 'تأجّل تسليم الطلب ' + o.id, b: cut(o.cust, 40) + '، الموعد ' + cut(o.pp.d, 10) + ' ' + cut(o.pp.h, 20) },
  done: (o, n) => o.status === 'delivered' && { to: ['s'], t: n > 1 ? 'تم تسليم ' + n + ' من طلباتك' : 'تم تسليم طلبك ' + o.id, b: n > 1 ? 'افتح طلباتي' : 'وصل للزبون ' + cut(o.cust, 40) },
  fail: o => o.status === 'failed' && { to: ['s'], t: 'لم يُسلَّم طلبك ' + o.id, b: cut(o.cust, 40) + ': ' + cut(o.reason, 80) + '. افتحه وقرّر قبل أن يرجع' },
  assign: (o, n) => o.status === 'out' && { to: ['d'], t: n > 1 ? 'عندك ' + n + ' طلبات جديدة' : 'طلب جديد بعهدتك ' + o.id, b: n > 1 ? 'افتح مهام اليوم' : cut(o.cust, 40) + '، ' + cut(o.zname, 40) },
  'new': (o, n) => o.status === 'request' && { to: ['o'], t: n > 1 ? n + ' طلبات شحن جديدة' : 'طلب شحن جديد ' + o.id, b: cut(o.snm || 'متجر', 40) + '، ' + cut(o.zname, 40) },
  rq: o => (o.status === 'failed' || o.status === 'atoffice') && o.rq && { to: ['o'], t: 'قرار المتجر على ' + o.id, b: cut(o.cust, 40) + ': ' + ({ again: 'أعد المحاولة', less: 'خفّض المبلغ', addr: 'صحّح العنوان أو الرقم', back: 'أرجع الطرد' }[o.rq.a] || '') }
};
async function send(req, key, ctx) {
  const auth = req.headers.get('authorization') || '';
  if (!/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/.test(auth) || auth.length > 4000) throw fail(401, 'sign in');
  const raw = await req.text(); if (raw.length > 500) throw fail(400, 'too long');
  let q, me; try { q = JSON.parse(raw); me = JSON.parse(new TextDecoder().decode(un64(auth.split('.')[1]))).email.split('@')[0].split('.')[0]; } catch (e) { throw fail(400, 'bad'); }
  if (!/^[\w-]{1,60}$/.test(me)) throw fail(400, 'bad');
  // the name in the sign-in counts only after Firestore accepted that sign-in in the first read below
  if (q.k === 'test') {
    const p = await read('push/' + me, auth); if (!p) throw fail(404, 'no device');
    ctx.waitUntil(new Promise(r => setTimeout(r, 8000)).then(() => push(devs(p), { t: 'التنبيهات تعمل', b: 'وصلك هذا والتطبيق مغلق', g: 'test', a: 1 }, key)));
    return { ok: 1 };
  }
  if (!Object.hasOwn(KIND, q.k) || !/^AF-\d{1,9}$/.test(q.id)) throw fail(400, 'bad');
  const o = await read('orders/' + q.id, auth); if (!o) throw fail(404, 'order');
  const n = Math.min(Math.max(parseInt(q.n) || 1, 1), 500), m = KIND[q.k](o, n, me); if (!m) return { ok: 0 };
  const jobs = [];
  if (m.to.includes('s') && o.store && o.store !== me) jobs.push(read('push/' + encodeURIComponent(o.store), auth).then(p => devs(p)));
  if (m.to.includes('d') && o.driver && o.driver !== me) jobs.push(read('push/' + encodeURIComponent(o.driver), auth).then(p => devs(p)));
  if (m.to.includes('o')) jobs.push(office(auth).then(l => l.filter(p => p.u !== me).flatMap(p => devs(p, 1))));
  const got = (await Promise.all(jobs.map(j => j.catch(() => [])))).flat();
  return { ok: await push(got, { t: m.t, b: m.b, g: n > 1 ? 'many' : o.id }, key) };
}
/* only the push services of the phone makers are ever called */
const HOST = /^(fcm\.googleapis\.com|([\w-]+\.)*push\.apple\.com|([\w-]+\.)*push\.services\.mozilla\.com|([\w-]+\.)*notify\.windows\.com)$/;
function devs(p, a) { return Object.values((p && p.d) || {}).filter(d => { try { const u = new URL(d.e); return u.protocol === 'https:' && !u.port && HOST.test(u.hostname) && un64(d.p).length === 65 && un64(d.a).length === 16; } catch (e) { return false; } }).slice(0, 5).map(d => ({ ...d, o: a })); }

/* ---- Web Push: RFC 8291 (encryption, so only the phone can read it) and RFC 8292 (the sender's signature) ---- */
async function push(list, msg, key) {
  const seen = new Set(); list = list.filter(d => !seen.has(d.e) && seen.add(d.e)).slice(0, 30);
  const sk = list.length && await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x: key.x, y: key.y, d: key.d }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const pub = b64(cat(new Uint8Array([4]), un64(key.x), un64(key.y))), jwt = {};
  const sign = aud => jwt[aud] = jwt[aud] || (async () => { const h = b64(te.encode('{"typ":"JWT","alg":"ES256"}')) + '.' + b64(te.encode(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 43200, sub: APP })));
    return h + '.' + b64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, sk, te.encode(h))); })();
  const r = await Promise.all(list.map(async d => { try {
    const x = await fetch(d.e, { method: 'POST', headers: { authorization: 'vapid t=' + await sign(new URL(d.e).origin) + ', k=' + pub, 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', ttl: '86400', urgency: 'high' }, body: await seal(d, te.encode(JSON.stringify(d.o ? { ...msg, a: 1 } : msg))) });
    return x.ok ? 1 : 0; } catch (e) { return 0; } }));
  return r.reduce((a, b) => a + b, 0);
}
async function seal(d, text) {
  const ua = un64(d.p), kp = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const as = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey)), uk = await crypto.subtle.importKey('raw', ua, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const hk = async (ikm, salt, info, n) => new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']), n * 8));
  const ss = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uk }, kp.privateKey, 256));
  const ikm = await hk(ss, un64(d.a), cat(te.encode('WebPush: info\0'), ua, as), 32), salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await crypto.subtle.importKey('raw', await hk(ikm, salt, te.encode('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['encrypt']);
  const body = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: await hk(ikm, salt, te.encode('Content-Encoding: nonce\0'), 12) }, cek, cat(text, new Uint8Array([2])));
  return cat(salt, new Uint8Array([0, 0, 16, 0, 65]), as, new Uint8Array(body));
}

/* ---- the one-time setup page ---- */
const page = b => '<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>تنبيهات عين الفرس</title><style>body{font:18px/1.8 system-ui,sans-serif;max-width:560px;margin:0 auto;padding:28px 18px;background:#FFF9ED;color:#0A2A38}h1{font-size:24px}textarea{width:100%;height:120px;direction:ltr;font:13px monospace;box-sizing:border-box}button{font:inherit;font-weight:700;padding:10px 20px;border:0;border-radius:12px;background:#01A8DC;color:#04222E;width:100%}</style>' + b;
const done = page('<h1>تنبيهات عين الفرس جاهزة</h1><p>المفتاح محفوظ. انسخ عنوان هذه الصفحة وأرسله، فهو ليس سراً.</p>');
const setup = page('<h1>خطوة أخيرة: المفتاح السري</h1><p>صُنع هذا المفتاح داخل متصفحك الآن، ولم يُرسل إلى أي مكان. <b>لا ترسله لأحد.</b></p><textarea id="k" readonly></textarea><button id="c">نسخ المفتاح</button><ol><li>ارجع إلى Cloudflare وافتح هذا الـ Worker.</li><li>Settings، ثم Variables and Secrets، ثم Add.</li><li>النوع Secret، والاسم <b dir="ltr">KEY</b> بحروف كبيرة.</li><li>الصق المفتاح في Value، ثم اضغط Deploy.</li><li>ارجع هنا وحدّث الصفحة.</li></ol><script>crypto.subtle.generateKey({name:"ECDSA",namedCurve:"P-256"},true,["sign"]).then(function(p){return crypto.subtle.exportKey("jwk",p.privateKey)}).then(function(j){k.value=JSON.stringify({x:j.x,y:j.y,d:j.d})});c.onclick=function(){k.select();navigator.clipboard.writeText(k.value).then(function(){c.textContent="تم النسخ"})}</script>');
