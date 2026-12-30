/* ==========================================================================
   앱 잠금 — 폰을 잠깐 남이 만졌을 때 문서·명단을 막는 기기 잠금.
   - 표지(첫 화면)는 그대로 열리고, '증명서 발급·노회 공문 발급·관리자'로 들어갈 때 숫자 4자리를 묻는다.
   - 한 번 풀면 24시간 유지, 그 뒤에 다시 잠긴다.
   - 비밀번호는 평문으로 저장하지 않는다(SHA-256 + 기기별 salt, Web Crypto).
   - 저장 위치는 이 기기 브라우저(localStorage)만. 저장소·드라이브 시트에는 넣지 않는다.
   ========================================================================== */
(function () {
  'use strict';

  var KEY = 'cert.lock.v1';
  var KEY_UNLOCKED = 'cert.unlocked.ts';
  var MIN = 24 * 60 * 60 * 1000;      /* 한 번 풀면 24시간 유지(목사님 지시 2026-12-30) */
  var UNLOCK_MAXAGE = 86400;           /* 쿠키 수명(초) — 잠금 해제 유지 시간과 같다 */
  var CFG_MAXAGE = 31536000;           /* 잠금 설정 쿠키 수명(초) */
  var DEFAULT_PW = '1004';             /* 관리자 비밀번호 처음 값(숫자 4자리, 문자도 넣을 수 있음) */
  var CFG_VER = 3;                     /* 3 = 처음 값 1004. 2 = churchsystem. 1 이전은 숫자 4자리였음 */
  var MASTER_KEY = 'church0515';        /* 마스터키(아이디 없이, 대소문자 무관) — 기기 비밀번호와 상관없이 잠금을 연다 */

  var $ = function (id) { return document.getElementById(id); };
  var cfg = null, tries = 0, waitUntil = 0, pending = null;

  /* 쿠키 — localStorage(약 5MB 한도)가 꽉 차 저장이 안 되어도 잠금 상태가 남도록 병행해 따른다 */
  function cookieGet(name) {
    try {
      var all = document.cookie ? document.cookie.split(';') : [];
      for (var i = 0; i < all.length; i++) {
        var p = all[i].replace(/^\s+/, ''), eq = p.indexOf('=');
        if (eq > 0 && p.slice(0, eq) === name) return decodeURIComponent(p.slice(eq + 1));
      }
    } catch (e) {}
    return '';
  }
  function cookieSet(name, val, maxAge) {
    try {
      document.cookie = name + '=' + encodeURIComponent(String(val)) + '; path=/; max-age=' + maxAge + '; SameSite=Lax'
        + (location.protocol === 'https:' ? '; Secure' : '');
      return true;
    } catch (e) { return false; }
  }
  function cookieDel(name) {
    try {
      document.cookie = name + '=; path=/; max-age=0; SameSite=Lax'
        + (location.protocol === 'https:' ? '; Secure' : '');
    } catch (e) {}
  }

  function loadLock() {
    var a = null, b = null;
    try { a = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) {}
    if (!a || typeof a !== 'object') a = null;
    try { b = JSON.parse(cookieGet(KEY) || 'null'); } catch (e2) {}
    if (!b || typeof b !== 'object') b = null;
    /* 둘 다 있으면 더 새것 — localStorage가 꽉 차 쿠키에만 남은 설정이 뒤처지지 않게 */
    if (a && b) return ((Number(b.at) || 0) > (Number(a.at) || 0)) ? b : a;
    return a || b || null;
  }
  function saveLock(o) {
    o.at = Date.now();
    var s = JSON.stringify(o), ok = false;
    try { localStorage.setItem(KEY, s); ok = true; } catch (e) {}
    cookieSet(KEY, s, CFG_MAXAGE);    /* localStorage가 꽉 차도 설정이 남도록 쿠키에도 병행 */
    return ok;
  }
  function loadJSON(k, fb) { try { var v = JSON.parse(localStorage.getItem(k) || 'null'); return v === null ? fb : v; } catch (e) { return fb; } }

  function rand(n) {
    var s = '', c = 'abcdefghijklmnopqrstuvwxyz0123456789', i;
    var buf = new Uint8Array(n);
    if (window.crypto && window.crypto.getRandomValues) window.crypto.getRandomValues(buf);
    for (i = 0; i < n; i++) s += c.charAt((buf[i] || Math.floor(Math.random() * 256)) % c.length);
    return s;
  }

  function hash(pass, salt) {
    var data = new TextEncoder().encode(String(salt) + '|' + String(pass));
    if (!(window.crypto && window.crypto.subtle)) {
      return Promise.resolve('plain:' + String(salt) + '|' + String(pass));
    }
    return window.crypto.subtle.digest('SHA-256', data).then(function (buf) {
      var b = new Uint8Array(buf), out = '', i;
      for (i = 0; i < b.length; i++) out += ('0' + b[i].toString(16)).slice(-2);
      return out;
    });
  }

  function unlockedTs() {
    var a = 0, b = 0;
    try { a = Number(loadJSON(KEY_UNLOCKED, 0)) || 0; } catch (e) {}
    b = Number(cookieGet(KEY_UNLOCKED)) || 0;
    return Math.max(a, b);       /* localStorage·쿠키 중 더 새 값 */
  }
  function unlockedRecently() {
    var t = unlockedTs();
    if (!t) return false;
    var d = Date.now() - t;
    return d < MIN && d > -60000;   /* 시계가 1분 넘게 뒤로 가 있으면 무효로 본다 */
  }
  function markUnlocked() {
    var now = String(Date.now());
    try { localStorage.setItem(KEY_UNLOCKED, now); } catch (e) {}
    cookieSet(KEY_UNLOCKED, now, UNLOCK_MAXAGE);
  }
  function clearUnlocked() {
    try { localStorage.removeItem(KEY_UNLOCKED); } catch (e) {}
    cookieDel(KEY_UNLOCKED);
  }

  function ensureDefault() {
    cfg = loadLock();
    /* 예전 숫자 4자리 잠금(0000 등)은 더 이상 쓰지 않는다 — 관리자 비밀번호로 새로 맞춘다.
       방식이 바뀌면(CFG_VER) 이 기기에 저장된 옛 비밀번호도 처음 값으로 되돌린다. */
    if (cfg && cfg.hash && cfg.v === CFG_VER) {
      /* 쿠키가 없으면(이 기능이 생기기 전에 쓰던 기기) 지금 설정을 쿠키에도 맞춰 둔다 */
      if (!cookieGet(KEY)) cookieSet(KEY, JSON.stringify(cfg), CFG_MAXAGE);
      return;
    }
    /* 옛 설정으로 풀려 있던 상태도 함께 풀어, 새 비밀번호부터 다시 검증한다.
       다만 저장소가 꽉 차 설정을 아예 읽지 못한 것(cfg 없음)이라면 풀림 상태는 남긴다
       — 지우면 저장이 안 되는 기기에서 열 때마다 다시 묻게 된다. */
    if (cfg) clearUnlocked();
    var keepOn = cfg && cfg.on === false ? false : true;
    var salt = rand(16);
    cfg = { v: CFG_VER, on: keepOn, salt: salt, hash: '', first: true, since: Date.now() };
    saveLock(cfg);
    hash(DEFAULT_PW, salt).then(function (h) { cfg.hash = h; saveLock(cfg); });
  }

  function err(msg, bad) {
    var e = $('lockErr');
    if (!e) return;
    e.textContent = msg || '';
    e.className = 'lock-err' + (bad ? ' bad' : '');
  }
  function dots(n) {
    var box = $('lockDots');
    if (!box) return;
    Array.prototype.forEach.call(box.children, function (d, i) {
      d.className = i < n ? 'on' : '';
    });
  }

  function show(cb) {
    pending = cb || null;
    var m = $('lockModal');
    if (!m) { if (pending) pending(); return; }
    m.hidden = false;
    document.documentElement.classList.add('ntlock');
    document.body.classList.add('ntlock');
    if ($('lockPass')) $('lockPass').value = '';
    dots(0);
    err('');
    setTimeout(function () { if ($('lockPass')) $('lockPass').focus(); }, 80);
  }
  function hide() {
    var m = $('lockModal');
    if (m) m.hidden = true;
    document.documentElement.classList.remove('ntlock');
    document.body.classList.remove('ntlock');
    if ($('lockPass')) $('lockPass').value = '';
    dots(0);
    err('');
  }

  function tryUnlock(pass) {
    if (Date.now() < waitUntil) {
      err('잠시 뒤에 다시 시도해 주세요. (' + Math.ceil((waitUntil - Date.now()) / 1000) + '초)', true);
      return;
    }
    function unlockOk() {
      tries = 0;
      markUnlocked();
      var cb = pending; pending = null;
      hide();
      if (cfg.first) {
        cfg.first = false; saveLock(cfg);
        setTimeout(function () {
          if (window.CertApp && window.CertApp.toast) {
            window.CertApp.toast('관리자 비밀번호는 1004입니다. 연결·설정에서 바꿀 수 있습니다.');
          }
        }, 400);
      }
      if (cb) setTimeout(cb, 60);
    }
    if (String(pass || '').trim().toLowerCase() === MASTER_KEY) { unlockOk(); return; }
    hash(pass, cfg.salt).then(function (h) {
      if (h === cfg.hash) { unlockOk(); return; }
      tries++;
      if ($('lockPass')) $('lockPass').value = '';
      dots(0);
      if (tries >= 5) {
        waitUntil = Date.now() + 30000;
        err('5번 틀렸습니다. 30초 뒤에 다시 시도해 주세요.', true);
      } else {
        err('비밀번호가 맞지 않습니다. 다시 넣어 주세요.', true);
      }
    });
  }

  function syncInput() {
    var v = String($('lockPass') ? $('lockPass').value : '');
    dots(v.length > 4 ? 4 : v.length);
  }

  function bind() {
    if (!$('lockModal')) return;
    if ($('lockPass')) $('lockPass').addEventListener('input', syncInput);
    if ($('lockPass')) $('lockPass').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); tryUnlock(this.value); }
    });
    if ($('lockGo')) $('lockGo').addEventListener('click', function () {
      tryUnlock(String($('lockPass') ? $('lockPass').value : ''));
    });
    var pad = $('lockPad');
    if (pad) pad.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('button[data-k]') : null;
      if (!b) return;
      var k = b.getAttribute('data-k');
      var inp = $('lockPass');
      if (!inp) return;
      if (k === 'del') inp.value = String(inp.value).slice(0, -1);
      else if (String(inp.value).length < 4) inp.value = String(inp.value) + k;
      syncInput();
    });
    if ($('lockCancel')) $('lockCancel').addEventListener('click', function () {
      pending = null; hide();
    });

    /* 관리자 › 연결·설정: 켜기/끄기 · 비밀번호(4자리) 바꾸기 */
    Array.prototype.forEach.call(document.querySelectorAll('input[name="lockOn"]'), function (r) {
      r.addEventListener('change', function () {
        if (!r.checked) return;
        cfg.on = (r.value === 'on');
        saveLock(cfg);
        if (!cfg.on) clearUnlocked();
        if (window.CertApp && window.CertApp.toast) {
          window.CertApp.toast(cfg.on ? '앱 잠금을 켰습니다.' : '앱 잠금을 껐습니다.');
        }
      });
    });
    if ($('lockSave')) $('lockSave').addEventListener('click', function () {
      var cur = String($('lockCur') ? $('lockCur').value : '');
      var p1 = String($('lockNew') ? $('lockNew').value : '');
      var p2 = String($('lockNew2') ? $('lockNew2').value : '');
      if (String(p1).length < 4) { alert('새 비밀번호는 4자 이상으로 정해 주세요.'); return; }
      if (/\s/.test(p1)) { alert('새 비밀번호에는 빈칸을 넣을 수 없습니다.'); return; }
      if (p1 !== p2) { alert('두 번 입력한 비밀번호가 다릅니다.'); return; }
      hash(cur, cfg.salt).then(function (h) {
        if (h !== cfg.hash) { alert('지금 비밀번호가 맞지 않습니다.'); return; }
        var salt = rand(16);
        return hash(p1, salt).then(function (nh) {
          cfg.salt = salt; cfg.hash = nh; cfg.on = true; cfg.first = false; cfg.v = CFG_VER;
          saveLock(cfg);
          clearUnlocked();
          ['lockCur', 'lockNew', 'lockNew2'].forEach(function (id) { if ($(id)) $(id).value = ''; });
          if (window.CertApp && window.CertApp.toast) window.CertApp.toast('비밀번호를 바꿨습니다. 이 기기에서만 적용됩니다.');
        });
      });
    });
  }

  function boot() {
    ensureDefault();
    bind();
    Array.prototype.forEach.call(document.querySelectorAll('input[name="lockOn"]'), function (r) {
      r.checked = (r.value === ((cfg && cfg.on === false) ? 'off' : 'on'));
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  window.CertLock = {
    /* 잠겨 있으면 비밀번호를 묻고, 풀리면 cb를 부른다 */
    require: function (cb, opts) {
      var always = !!(opts && opts.always);
      if (!cfg || cfg.on === false) return cb();
      if (!always && unlockedRecently()) return cb();
      if (always) clearUnlocked();          /* 관리자는 세션과 무관하게 매번 묻는다 */
      if (!cfg.hash) {   /* 첫 해시가 아직 준비되지 않은 순간 */
        return hash(DEFAULT_PW, cfg.salt).then(function (h) { cfg.hash = h; saveLock(cfg); show(cb); });
      }
      show(cb);
    },
    locked: function () { return !!(cfg && cfg.on !== false) && !unlockedRecently(); },
    lockNow: function () { clearUnlocked(); }
  };
})();
