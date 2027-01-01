/* In-memory stand-in for the Firebase compat SDK (auth + firestore), with a small mirror of firestore.rules.
   It exists to exercise the app's cloud code paths offline. Rules here are an approximation for the users profile. */
(function () {
  var SEED = window.__SEED || {};
  var DBS = {}, CACHE = {}, ACC = {}, LISTEN = [], uidN = 0, DEF_AUTH = null, DEF_DB = null;
  var SENT = { __del: true };
  var opts = { oldRules: false };
  if (window.__SEED && window.__SEED.tell) window.__tell = 1; // customer messages are off by default
  if (window.__SEED && window.__SEED.noKey) opts.noKey = true;
  if (window.__SEED && window.__SEED.noCust) opts.noCust = true;
  if (window.__SEED && window.__SEED.noR2) opts.noR2 = true;
  if (window.__SEED && window.__SEED.noR3) opts.noR3 = true;
  if (window.__SEED && window.__SEED.noR4) opts.noR4 = true;
  if (window.__SEED && window.__SEED.noR5) opts.noR5 = true;
  window.__fake = { DBS: DBS, CACHE: CACHE, ACC: ACC, opts: opts, writes: [], reads: {}, readTotal: 0 };
  function clone(x) { return x === undefined ? undefined : JSON.parse(JSON.stringify(x)); }
  Object.keys(SEED.docs || {}).forEach(function (p) { DBS[p] = clone(SEED.docs[p]); });
  Object.keys(SEED.cache || {}).forEach(function (p) { CACHE[p] = clone(SEED.cache[p]); });
  (SEED.accounts || []).forEach(function (a) { ACC[a.email] = { uid: a.uid, pw: a.pw }; });
  function prefix(email) { return String(email).split('@')[0]; }
  function me(email) { return prefix(email).split('.')[0]; }
  function notifyAll() { LISTEN.forEach(function (l) { setTimeout(l.run, 0); }); }

  /* ---- rules mirror ---- */
  function cur() { return DEF_AUTH && DEF_AUTH.currentUser; }
  function profile(u) { return DBS['users/' + me(u.email)]; }
  function ok() { var u = cur(); if (!u) return false; var p = profile(u); return !!p && p.uid === u.uid; }
  function isAdmin() { return ok() && profile(cur()).role === 'admin'; }
  function isStaff() { return ok() && profile(cur()).role === 'staff'; }
  function firstAdmin(path, data) {
    var u = cur(); if (!u || prefix(u.email) !== 'admin.1') return false;
    return path === 'users/admin' && data && data.role === 'admin' && data.uid === u.uid;
  }
  function canRead(p) { p = String(p || ''); if (p === 'track') return false; if (p.indexOf('track/') === 0) return !opts.noTrack && !opts.oldRules; if (p.indexOf('backups') === 0) return isAdmin();
    // the key of the sealed commissions: the admin and the drivers only
    if (p === 'meta/key') return !opts.oldRules && !opts.noKey && ok() && /^(admin|driver)$/.test(profile(cur()).role);
    if (p.split('/')[0] === 'cust') return !opts.oldRules && !opts.noCust && ok() && (isAdmin() || (p !== 'cust' && /^(store|staff)$/.test(profile(cur()).role)));
    if (p === 'meta/r5') return !opts.oldRules && !opts.noR5 && ok();
    if (p === 'meta/r4') return !opts.oldRules && !opts.noR4 && ok();
    if (p === 'meta/r3') return !opts.oldRules && !opts.noR3 && ok();
    if (p === 'meta/r2') return !opts.oldRules && !opts.noCust && !opts.noR2 && ok();
    if (p === 'meta/oc') return !opts.oldRules && !opts.noOc && isAdmin();
    if (p.split('/')[0] === 'users') return isAdmin() || isStaff() || (ok() && p === 'users/' + me(cur().email));
    var mp = /^pod\/(.+)$/.exec(p); if (mp) { if (isAdmin()) return true; var pr = ok() && profile(cur()), o = DBS['orders/' + mp[1]]; return !!(pr && o && ((pr.role === 'store' && o.store === me(cur().email)) || (pr.role === 'driver' && o.driver === me(cur().email)))); }
    return ok(); }
  function canWrite(path, data, kind) {
    if (opts.noOc && path === 'meta/oc') return false;
    if (path.indexOf('cust/') === 0) return !opts.oldRules && !opts.noCust && isAdmin();
    if (path === 'meta/key') return !opts.oldRules && !opts.noKey && isAdmin() && kind === 'set' && !DBS[path] && String(data.k).length === 64;
    // the customer's tracking page: must match the order as it is after this save
    var mt = /^track\/(.+)$/.exec(path);
    if (mt) { if (opts.noTrack || opts.oldRules) return false; if (isAdmin()) return true; if (!ok() || kind === 'delete') return false;
      var after = clone(DBS['orders/' + data.id]) || {}; (window.__ops || []).forEach(function (x) { if (x.path === 'orders/' + data.id) Object.assign(after, x.data); });
      var tr = profile(cur()), tu = me(cur().email);
      return /^[A-Za-z0-9]{20}$/.test(mt[1]) && Object.keys(data).every(function (k) { return ['id','st','dn','dp','c','t'].indexOf(k) >= 0; }) && after.tk === mt[1] && data.st === after.status && ['', after.dnm || ''].indexOf(data.dn) >= 0 && ['', after.dph || ''].indexOf(data.dp) >= 0
        && (tr.role === 'staff' || (tr.role === 'store' && after.store === tu) || (tr.role === 'driver' && after.driver === tu)); }
    if (opts.oldRules) return isAdmin();
    if (path.indexOf('push/') === 0) return ok() && ((kind === 'delete' && isAdmin()) || (path === 'push/' + me(cur().email) && (kind === 'delete' || (Object.keys(data.d).length <= 5 && data.r === (/^(admin|staff)$/.test(profile(cur()).role) ? 'office' : 'user')))));
    if (opts.noBackups && String(path).indexOf('backups/') === 0) return false;
    // a store or driver may change only its own phone number
    if (kind === 'update' && ok() && path === 'users/' + me(cur().email) && data && Object.keys(data).join() === 'ph' && typeof data.ph === 'string' && data.ph.length >= 9 && data.ph.length <= 20) return true;
    // a driver: delivers or fails its own order (status, reason, log, pod) and adds the delivery photo while the order is out
    var pr = ok() && profile(cur());
    if (pr && pr.role !== 'admin' && kind === 'update' && /^orders\//.test(path) && Object.keys(data).join() === 'ms') { var mo0 = DBS[path], ol = (mo0 && mo0.ms) || [], nl = data.ms, lm = nl[nl.length - 1], mu = me(cur().email);
      return !opts.noR4 && !!mo0 && mo0.ar === '' && nl.length === ol.length + 1 && JSON.stringify(nl.slice(0, ol.length)) === JSON.stringify(ol) && lm.u === mu && lm.x.length > 0 && lm.x.length <= 300
        && ((lm.r === 'store' && mo0.store === mu) || (lm.r === 'driver' && mo0.driver === mu) || (lm.r === 'office' && pr.role === 'staff')); }
    if (pr && pr.role === 'driver') {
      var u = me(cur().email), mo = /^orders\/(.+)$/.exec(path), mp = /^pod\/(.+)$/.exec(path);
      if (mo && kind === 'update') { var od = DBS[path]; var ks = Object.keys(data), px0 = od && od.px, only = function (l) { return ks.every(function (k) { return l.indexOf(k) >= 0; }); };
        if (od && od.driver === u && od.status === 'out' && only(['pp', 'log']) && data.log) return !opts.noR4 && ('pp' in data || (data.log.length === od.log.length + 1 && data.log[data.log.length - 1].s === 'call'));
        if (!opts.noR3 && od && od.driver === u && od.status === 'out' && only(['px', 'log']) && 'px' in data) return data.px && !data.px.__del ? (data.px.k !== 'keep' || (!opts.noR5 && !!od.xc && data.px.v === od.cod)) && data.px.a === '' && data.px.v >= 0 && data.px.v <= od.cod && data.px.n.length >= 2 : !!px0 && px0.a !== 'ok';
        if (!opts.noR3 && ('cod' in data || 'cod0' in data)) return !!od && od.driver === u && od.status === 'out' && data.status === 'delivered' && only(['status', 'log', 'pod', 'cod', 'cod0', 'xg']) && px0.a === 'ok' && (('cod' in data) ? data.cod : od.cod) === px0.v && data.cod0 === od.cod;
        if ('xg' in data && (opts.noR5 || !od.xc || data.status !== 'delivered' || typeof data.xg !== 'number')) return false;
        return !!od && od.driver === u && od.status === 'out' && Object.keys(data).every(function (k) { return ['status', 'reason', 'log', 'pod', 'xg'].indexOf(k) >= 0; }); }
      if (mp) { var oo = DBS['orders/' + mp[1]]; return !!oo && oo.driver === u && oo.status === 'out' && data && data.id === mp[1] && typeof data.img === 'string'; }
    }
    // a store: what to do with its parcel after a failed delivery (rq), and nothing else
    if (pr && pr.role === 'store' && kind === 'update' && /^orders\//.test(path)) { var ro = DBS[path];
      var sk = Object.keys(data).sort().join();
      if (!opts.noR3 && ro && ro.store === me(cur().email) && sk === 'log,px') return ro.status === 'out' && ro.px.a === '' && /^(ok|no)$/.test(data.px.a) && data.px.v === ro.px.v && data.px.n === ro.px.n && data.px.t === ro.px.t;
      if (!opts.noR3 && ro && ro.store === me(cur().email) && sk === 'log,pb') return ro.status === 'delivered' && (ro.cod0 != null || (!opts.noR5 && ro.xg != null)) && !ro.pb && typeof data.pb === 'number';
      if (Object.keys(data).join() === 'ck') return !opts.noCust && !opts.noR2 && !!ro && ro.store === me(cur().email) && !ro.ck && /^[A-Za-z0-9]{20}$/.test(data.ck) && ['request', 'pending', 'out', 'failed', 'atoffice'].indexOf(ro.status) >= 0;
      return !opts.noCust && !!ro && ro.store === me(cur().email) && ['failed', 'atoffice'].indexOf(ro.status) >= 0 && Object.keys(data).every(function (k) { return ['rq', 'log'].indexOf(k) >= 0; }) && !!data.rq; }
    // the warehouse employee: mirror of staffStepOk / staffNewOk
    if (pr && pr.role === 'staff') {
      var su = me(cur().email), so = /^orders\/(.+)$/.exec(path), od0 = DBS[path];
      if (path === 'meta/counter') return kind === 'update' && data.next === DBS[path].next + 1 && Object.keys(data).length === 1;
      if (!so) return false;
      if (kind === 'set') return !od0 && data.id === so[1] && data.status === 'pending' && data.driver === '' && data.ar === '' && data.comm === null && data.drv === null
        && data.fee === DBS['meta/config'].fees[data.zone] && data.log[0].by === su && (DBS['users/' + data.store] || {}).role === 'store'
        && Object.keys(data).every(function (k) { return ['id','store','cust','phone','addr','map','note','zone','zname','cod','fee','comm','drv','status','driver','ar','ts','log','snm','sph'].concat(opts.noR3 ? [] : ['it','pc','ph2','fr','op'].concat(opts.noR5 ? [] : ['xc'])).indexOf(k) >= 0; });
      if (kind !== 'update' || !od0 || od0.ar !== '') return false;
      if (!Object.keys(data).every(function (k) { return ['status','driver','reason','log','back','pb','po','snm','sph','dnm','dph','tk'].indexOf(k) >= 0; })) return false;
      if ('po' in data) return !opts.noR5 && od0.status === 'delivered' && (od0.cod0 != null || od0.xg != null) && !od0.pb && !od0.po && !('pb' in data) && data.log[data.log.length - 1].by === su;
      if ('pb' in data) return !opts.noR3 && od0.status === 'delivered' && (od0.cod0 != null || (!opts.noR5 && od0.xg != null)) && !od0.pb && data.log[data.log.length - 1].by === su;
      var nx = Object.assign({}, od0, data), a = od0.status, b = nx.status, same = nx.driver === od0.driver && (nx.reason || '') === (od0.reason || '');
      if (nx.log[nx.log.length - 1].by !== su || (b !== 'cancelled' && 'back' in data)) return false;
      return (a === 'request' && b === 'pending' && !nx.driver) || (['pending','out','failed','atoffice'].indexOf(a) >= 0 && b === 'pending' && !nx.driver)
        || (same && ((a === 'out' && b === 'out') || (a === 'failed' && b === 'atoffice') || ((a === 'failed' || a === 'atoffice') && b === 'returned') || (a === 'cancelled' && b === 'cancelled' && typeof nx.back === 'number')))
        || (['request','pending','out','failed','atoffice'].indexOf(a) >= 0 && b === 'out' && !nx.reason && (DBS['users/' + nx.driver] || {}).role === 'driver');
    }
    if (path === 'logins/admin' && cur() && prefix(cur().email) === 'admin.1') return true;
    if (firstAdmin(path, data)) return true;
    return isAdmin();
  }
  function denied() { return { code: 'permission-denied', message: 'Missing or insufficient permissions.' }; }

  /* ---- auth ---- */
  function AuthInst() { this.currentUser = null; this.cbs = []; }
  AuthInst.prototype._set = function (u) { this.currentUser = u; var self = this; this.cbs.forEach(function (cb) { setTimeout(function () { cb(self.currentUser); }, 0); }); };
  AuthInst.prototype.onAuthStateChanged = function (cb) { this.cbs.push(cb); var self = this; setTimeout(function () { cb(self.currentUser); }, 0); return function () {}; };
  AuthInst.prototype.signInWithEmailAndPassword = function (email, pw) {
    var a = ACC[email]; if (!a || a.pw !== pw) return Promise.reject({ code: 'auth/invalid-credential', message: 'invalid' });
    var u = userObj(email, a.uid); this._set(u); return Promise.resolve({ user: u });
  };
  AuthInst.prototype.createUserWithEmailAndPassword = function (email, pw) {
    if (ACC[email]) return Promise.reject({ code: 'auth/email-already-in-use', message: 'exists' });
    var uid = 'u' + (++uidN) + 'x' + Math.random().toString(36).slice(2, 6);
    ACC[email] = { uid: uid, pw: pw }; var u = userObj(email, uid); this._set(u); return Promise.resolve({ user: u });
  };
  AuthInst.prototype.signOut = function () { this._set(null); return Promise.resolve(); };
  function userObj(email, uid) {
    return {
      uid: uid, email: email, getIdToken: function () { return Promise.resolve('tok-' + email.split('.')[0]); },
      reauthenticateWithCredential: function (c) { var a = ACC[email]; if (!a || a.pw !== c.password) return Promise.reject({ code: 'auth/wrong-password' }); return Promise.resolve(); },
      updatePassword: function (pw) { ACC[email].pw = pw; return Promise.resolve(); }
    };
  }

  /* ---- firestore ---- */
  function snap(path, d) {
    return { exists: d !== undefined, id: path.split('/').pop(), data: function () { return clone(d); }, metadata: { fromCache: false } };
  }
  function getDoc(path, source) {
    if (source === 'cache') {
      if (path in CACHE) return Promise.resolve(snap(path, CACHE[path]));
      return Promise.reject({ code: 'unavailable', message: 'Failed to get document from cache.' });
    }
    if (path.indexOf('logins/') !== 0 && !canRead(path)) return Promise.reject(denied());
    if (path.indexOf('logins/') === 0 && !(path in DBS)) return Promise.resolve(snap(path, undefined));
    var d = DBS[path];
    if (d !== undefined) CACHE[path] = clone(d); else delete CACHE[path];
    return Promise.resolve(snap(path, d));
  }
  // arrayUnion is worked out before the rules look at the write, as on the real server
  function resolve(o) {
    var d = Object.assign({}, o.data);
    Object.keys(d).forEach(function (k) { if (d[k] && d[k].__union) { var old = clone((DBS[o.path] || {})[k]) || [], has = old.map(function (x) { return JSON.stringify(x); });
      d[k] = old.concat(clone(d[k].__union).filter(function (x) { return has.indexOf(JSON.stringify(x)) < 0; })); } });
    return Object.assign({}, o, { data: d });
  }
  function commit(ops) {
    ops = ops.map(resolve); window.__ops = ops;
    for (var i = 0; i < ops.length; i++) {
      var o = ops[i];
      if (!canWrite(o.path, o.data, o.kind)) return Promise.reject(denied());
      if (o.kind === 'update' && DBS[o.path] === undefined) return Promise.reject({ code: 'not-found', message: 'No document to update' });
    }
    ops.forEach(function (o) {
      window.__fake.writes.push(o.kind + ' ' + o.path);
      if (o.kind === 'delete') { delete DBS[o.path]; delete CACHE[o.path]; return; }
      var base = o.kind === 'update' ? (DBS[o.path] || {}) : {};
      var next = o.kind === 'update' ? clone(base) : {};
      Object.keys(o.data).forEach(function (k) {
        var v = o.data[k];
        if (v === SENT) delete next[k]; else next[k] = clone(v);
      });
      DBS[o.path] = next; CACHE[o.path] = clone(next);
    });
    notifyAll();
    return Promise.resolve();
  }
  function DocRef(path) { this.path = path; this.id = path.split('/').pop(); }
  DocRef.prototype.get = function (o) { return getDoc(this.path, o && o.source); };
  DocRef.prototype.set = function (d) { return commit([{ kind: 'set', path: this.path, data: d }]); };
  DocRef.prototype.update = function (d) { return commit([{ kind: 'update', path: this.path, data: d }]); };
  DocRef.prototype.delete = function () { return commit([{ kind: 'delete', path: this.path, data: {} }]); };
  DocRef.prototype.onSnapshot = function (next, err) {
    var path = this.path, l = { run: function () {
      if (!canRead(path) && path.indexOf('logins/') !== 0) { if (err) err(denied()); return; }
      next(snap(path, DBS[path]));
    } };
    LISTEN.push(l); setTimeout(l.run, 0);
    return function () { LISTEN.splice(LISTEN.indexOf(l), 1); };
  };
  function Query(name, cons, ord, lim) { this.name = name; this.cons = cons || []; this.ord = ord; this.lim = lim; }
  Query.prototype.where = function (f, op, v) { return new Query(this.name, this.cons.concat([[f, op, v]]), this.ord, this.lim); };
  Query.prototype.orderBy = function (f, dir) { return new Query(this.name, this.cons, [f, dir || 'asc'], this.lim); };
  Query.prototype.limit = function (n) { return new Query(this.name, this.cons, this.ord, n); };
  Query.prototype._rows = function () {
    var name = this.name, rows = Object.keys(DBS).filter(function (p) { return p.indexOf(name + '/') === 0 && p.split('/').length === 2; })
      .map(function (p) { return { id: p.split('/')[1], data: DBS[p] }; });
    this.cons.forEach(function (c) { rows = rows.filter(function (r) { var x = r.data[c[0]], v = c[2];
      if (/[<>]/.test(c[1]) && typeof x !== typeof v) return false; // as on the server: a range only matches values of the same type
      switch (c[1]) { case '<': return x !== undefined && x < v; case '<=': return x !== undefined && x <= v; case '>': return x !== undefined && x > v; case '>=': return x !== undefined && x >= v; case 'in': return v.indexOf(x) >= 0; default: return x === v; } }); });
    if (this.ord) { var f = this.ord[0], s = this.ord[1] === 'desc' ? -1 : 1;
      rows.sort(function (a, b) { var x = a.data[f], y = b.data[f]; return (x > y ? 1 : x < y ? -1 : 0) * s; }); }
    if (this.lim) rows = rows.slice(0, this.lim);
    return rows;
  };
  Query.prototype._snap = function () {
    if (this.name === 'orders') { var key = this.cons.map(function (c) { return c[0] + '=' + c[2]; }).join('&'); var n = this._rows().length; window.__fake.reads[key] = (window.__fake.reads[key] || 0) + n; window.__fake.readTotal += n; }
    var nm = this.name;
    return { docs: this._rows().map(function (r) { return { id: r.id, ref: new DocRef(nm + '/' + r.id), data: function () { return clone(r.data); } }; }), metadata: { fromCache: false } };
  };
  // source 'cache': only what this same query brought before, and it costs no read
  var QC = {};
  Query.prototype.get = function (o) { var key = this.name + JSON.stringify(this.cons);
    if (o && o.source === 'cache') return Promise.resolve({ docs: (QC[key] || []).map(function (d) { return { id: d.id, data: function () { return clone(d); } }; }), metadata: { fromCache: true } });
    if (!canRead(this.name)) return Promise.reject(denied()); var s = this._snap(); QC[key] = s.docs.map(function (d) { return d.data(); }); return Promise.resolve(s); };
  Query.prototype.onSnapshot = function (next, err) {
    var self = this, l = { run: function () { if (!canRead(self.name)) { if (err) err(denied()); return; } next(self._snap()); } };
    LISTEN.push(l); setTimeout(l.run, 0);
    return function () { LISTEN.splice(LISTEN.indexOf(l), 1); };
  };
  function Batch() { this.ops = []; }
  Batch.prototype.set = function (r, d) { this.ops.push({ kind: 'set', path: r.path, data: d }); return this; };
  Batch.prototype.update = function (r, d) { this.ops.push({ kind: 'update', path: r.path, data: d }); return this; };
  Batch.prototype.delete = function (r) { this.ops.push({ kind: 'delete', path: r.path, data: {} }); return this; };
  Batch.prototype.commit = function () { return commit(this.ops); };
  function Firestore() {}
  Firestore.prototype.enablePersistence = function () { return Promise.resolve(); };
  Firestore.prototype.doc = function (p) { return new DocRef(p); };
  Firestore.prototype.collection = function (n) { return new Query(n); };
  Firestore.prototype.batch = function () { return new Batch(); };
  Firestore.prototype.runTransaction = function (fn) {
    var ops = [];
    var tx = {
      get: function (r) { return r.get(); },
      set: function (r, d) { ops.push({ kind: 'set', path: r.path, data: d }); },
      update: function (r, d) { ops.push({ kind: 'update', path: r.path, data: d }); }
    };
    return Promise.resolve().then(function () { return fn(tx); }).then(function (v) { return commit(ops).then(function () { return v; }); });
  };

  /* ---- app registry ---- */
  var apps = {};
  function App(name, cfg) { this.name = name; this._auth = new AuthInst(); }
  App.prototype.auth = function () { return this._auth; };
  App.prototype.firestore = function () { return DEF_DB; };
  App.prototype.delete = function () { return Promise.resolve(); };
  var firebase = {
    initializeApp: function (cfg, name) {
      var n = name || '[DEFAULT]';
      if (apps[n] && !name) throw { code: 'app/duplicate' };
      var app = new App(n, cfg); apps[n] = app;
      if (!name) { DEF_AUTH = app._auth; DEF_DB = new Firestore(); }
      return app;
    },
    auth: function () { return DEF_AUTH; },
    firestore: function () { return DEF_DB; }
  };
  firebase.auth.EmailAuthProvider = { credential: function (email, pw) { return { email: email, password: pw }; } };
  firebase.firestore.FieldValue = { delete: function () { return SENT; }, arrayUnion: function () { return { __union: [].slice.call(arguments) }; } };
  window.firebase = firebase;
})();
