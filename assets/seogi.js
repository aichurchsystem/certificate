/* ==========================================================================
   서기 — 백석총회 가입·전출 서식 (교회 교단 가입 · 교회 이전 · 교역자 교단 가입)

   description: forms.json(블록 구조)로 A4 지면(HTML)을 그리고,
     - 입력칸 → 지면의 {{key}} 자리 채움
     - 인쇄 · PDF · JPG
     - 편집 가능한 한글(.hwpx): assets/seogi/tpl/<id>.hwpx 를 받아 토큰만 바꿔 다시 저장
   지면 양식은 노회 공문(.nt-page)과 같은 틀(위 30mm 남색 띠 + 아래 군청 띠)을 쓴다.
   ========================================================================== */
(function () {
  'use strict';
  var A = window.CertApp;
  if (!A) return;
  var $ = function (id) { return document.getElementById(id); };
  var esc = A.esc;
  var MM = 3.779527559;
  var PAGE_W = 210;
  /* 지면 디자인 「청람 · 금선」(시안 A) — 2026-12-29 픽스, 12종 모두 기본으로 쓴다. */

  var DATA = null;            /* forms.json (관리자가 고친 값 반영) */
  var DATA_ORIG = null;       /* forms.json 원문 구조 — 관리자 되돌리기 기준 */
  var FORMS = {};             /* id → form */
  var FORMS_ORIG = {};        /* id → 원래 form */
  var BR = {};
  var S = { branch: null, form: null, vals: {}, screen: 'home', loaded: false, loading: null };
  var renderTimer = null;
  var ADM_KEY = 'cert.seogi.admin.v1';   /* 관리자: 칸 이름·기본값·문구 고친 값 */
  var ADM = null;

  /* ------------------------------------------------------------ 작은 도구 */
  function utf8dec(buf) { return new TextDecoder('utf-8').decode(buf); }
  function utf8enc(str) { return new TextEncoder().encode(str); }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function todayStr() { return (A.todayISO ? A.todayISO() : new Date().toISOString().slice(0, 10)); }
  function safeName(s) { return String(s || '').replace(/[\\/:*?"<>|]/g, '').replace(/\s+/g, ''); }

  var BLANK = {};
  function loadForms() {
    if (S.loading) return S.loading;
    fetch('assets/seogi/blank.json', { cache: 'no-cache' })
      .then(function (r) { return r.ok ? r.json() : {}; })
      .then(function (j) { BLANK = j || {}; })
      .catch(function () {});
    S.loading = fetch('assets/seogi/forms.json', { cache: 'no-cache' })
      .then(function (r) { return r.text(); })
      .then(function (txt) {
        DATA_ORIG = JSON.parse(txt);
        FORMS_ORIG = {};
        (DATA_ORIG.forms || []).forEach(function (f) { FORMS_ORIG[f.id] = f; });
        applyAdmin();
        S.loaded = true;
        return DATA;
      });
    return S.loading;
  }

  /* ------------------------------------------------------------ 저장 구조 (2026-12-29)
     한 문서(DOC)에 값·관리자 편집을 항목별 시각(t)과 함께 둔다. 여러 기기에서 고친 값을 합칠 때
     항목마다 더 새로운 쪽(t가 큰 쪽)이 이긴다. 입력 초기화·되돌리기는 그 시각만 새로 찍는다(tombstone).
     기기: localStorage cert.seogi.doc.v1
       (이전 버전의 cert.seogi.<id> · cert.seogi.admin.v1 은 처음 한 번 옮겨 오고, 쓰기도 계속 맞춰 둔다)
     서버: 드라이브 서기/seogi.json — Apps Script action seogi-get / seogi-save, 드라이브 연결 키가 있을 때만. */
  var DOC_KEY = 'cert.seogi.doc.v1';
  var SYNC_KEY = 'cert.seogi.sync.v1';
  var DOC = null;

  function newDoc() {
    return { v: 1, vals: {}, clears: {}, admin: { labels: {}, defaults: {}, texts: {}, clears: { labels: {}, defaults: {}, texts: {} } } };
  }
  function docSave() { try { localStorage.setItem(DOC_KEY, JSON.stringify(DOC)); } catch (e) {} }

  function ensureDoc() {
    if (DOC) return DOC;
    try { DOC = JSON.parse(localStorage.getItem(DOC_KEY) || 'null'); } catch (e) { DOC = null; }
    if (!DOC || typeof DOC !== 'object') {
      DOC = newDoc();
      /* 이전 버전 저장값 옮기기 — 시각은 0 (서버에 이미 있는 값이 있으면 서버 쪽이 이긴다) */
      (DATA_ORIG && DATA_ORIG.forms ? DATA_ORIG.forms : []).forEach(function (f) {
        var v = null;
        try { v = JSON.parse(localStorage.getItem('cert.seogi.' + f.id) || 'null'); } catch (e) {}
        if (v && typeof v === 'object') {
          var m = {};
          Object.keys(v).forEach(function (k) { m[k] = { v: String(v[k] == null ? '' : v[k]), t: 0 }; });
          DOC.vals[f.id] = m;
        }
      });
      var a = null;
      try { a = JSON.parse(localStorage.getItem(ADM_KEY) || 'null'); } catch (e) {}
      if (a && typeof a === 'object') {
        ['labels', 'defaults', 'texts'].forEach(function (kind) {
          var b = a[kind] || {};
          Object.keys(b).forEach(function (id) {
            if (!b[id] || typeof b[id] !== 'object') return;
            DOC.admin[kind][id] = DOC.admin[kind][id] || {};
            Object.keys(b[id]).forEach(function (k) { DOC.admin[kind][id][k] = { v: String(b[id][k]), t: 0 }; });
          });
        });
      }
      docSave();
      var sm = syncMetaGet(); sm.pending = true; syncMetaSet(sm);
      SY.pending = true;
    }
    DOC.vals = DOC.vals || {}; DOC.clears = DOC.clears || {};
    DOC.admin = DOC.admin || { labels: {}, defaults: {}, texts: {}, clears: {} };
    ['labels', 'defaults', 'texts'].forEach(function (kind) { DOC.admin[kind] = DOC.admin[kind] || {}; });
    DOC.admin.clears = DOC.admin.clears || {};
    ['labels', 'defaults', 'texts'].forEach(function (kind) { DOC.admin.clears[kind] = DOC.admin.clears[kind] || {}; });
    return DOC;
  }

  /* ------------------------------------------------------------ 관리자 고친 값
     칸 이름(labels) · 기본값(defaults) · 문구(texts)를 서식 id 별로 보관한다.
     되돌리기는 그 항목을 지우는 것 — 원래 forms.json 값이 기준이다. */
  function admGet() {
    var d = ensureDoc();
    var out = { labels: {}, defaults: {}, texts: {} };
    ['labels', 'defaults', 'texts'].forEach(function (kind) {
      var b = d.admin[kind] || {}, cl = (d.admin.clears || {})[kind] || {};
      Object.keys(b).forEach(function (id) {
        var m = b[id] || {}, c = Number(cl[id]) || 0, o = {};
        Object.keys(m).forEach(function (k) {
          var e = m[k];
          if (!e || e.v == null) return;
          if ((Number(e.t) || 0) < c) return;
          o[k] = e.v;
        });
        if (Object.keys(o).length) out[kind][id] = o;
      });
    });
    return out;
  }
  function admBucket(kind, id) { return (admGet()[kind] || {})[id] || {}; }
  function legacySaveAdmin() { try { localStorage.setItem(ADM_KEY, JSON.stringify(admGet())); } catch (e) {} }

  /* 관리자 값 하나 바꾸기 — value 가 null 이면 되돌리기(원래 forms.json 글자) */
  function admSet(kind, formId, key, value) {
    var d = ensureDoc();
    if (!d.admin[kind][formId]) d.admin[kind][formId] = {};
    d.admin[kind][formId][key] = { v: value, t: Date.now() };
    docSave(); legacySaveAdmin(); syncSoon();
  }
  function admClearForm(formId) {
    var d = ensureDoc(), now = Date.now();
    ['labels', 'defaults', 'texts'].forEach(function (kind) {
      d.admin.clears[kind][formId] = now; d.admin[kind][formId] = {};
    });
    docSave(); legacySaveAdmin(); syncSoon();
  }

  /* 문단·표 칸의 글자 자리 전부: path → 객체 (쪽 번호 포함) */
  function eachText(f, cb) {
    (f.pages || []).forEach(function (pg, pi) {
      pg.forEach(function (b, bi) {
        if (b.t === 'p') cb('p' + bi, b, pi);
        else if (b.t === 't') walkCells(b, 't' + bi, pi, cb);
      });
    });
  }
  function walkCells(t, base, pi, cb) {
    (t.rows || []).forEach(function (row) {
      row.forEach(function (c) {
        var p = base + '.' + c.r + '.' + c.c;
        if (c.inner) walkCells(c.inner, p, pi, cb);
        else cb(p, c, pi);
      });
    });
  }
  function hasStatic(x) { return String(x == null ? '' : x).replace(TOK, '').trim() !== ''; }

  function applyAdmin() {
    if (!DATA_ORIG) return;
    var keep = S.form ? S.form.id : null;
    DATA = JSON.parse(JSON.stringify(DATA_ORIG));
    FORMS = {}; BR = {};
    (DATA.branches || []).forEach(function (b) { BR[b.id] = b; });
    var a = admGet();
    (DATA.forms || []).forEach(function (f) {
      var L = (a.labels || {})[f.id] || {}, T = (a.texts || {})[f.id] || {};
      (f.fields || []).forEach(function (fd) {
        if (L[fd.k] != null && String(L[fd.k]).trim() !== '') fd.label = String(L[fd.k]);
      });
      var anyT = false; for (var tk in T) { anyT = true; break; }
      if (anyT) eachText(f, function (p, o) { if (T[p] != null) o.x = String(T[p]); });
      FORMS[f.id] = f;
    });
    if (keep && FORMS[keep]) S.form = FORMS[keep];
  }

  /* ------------------------------------------------------------ 값(토큰) */
  function dateParts(iso) {
    var m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(String(iso || ''));
    if (!m) return null;
    return { y: m[1].slice(2), m: String(Number(m[2])), d: String(Number(m[3])) };
  }
  /* 관리자의 기본값 — 서기가 그 칸을 아직(또는 비워) 두었을 때 대신 찍힌다 */
  function defVal(k) {
    if (!S.form) return '';
    var d = (admGet().defaults || {})[S.form.id] || {};
    var v = d[k];
    return v == null ? '' : String(v);
  }
  function rawVal(key) {
    if (Object.prototype.hasOwnProperty.call(S.vals, key)) {
      var v = S.vals[key];
      return v == null ? '' : String(v);
    }
    return defVal(key);
  }
  function val(key) {
    var v = rawVal(key);
    if (v !== '') return v;
    /* 날짜 입력 하나로 연·월·일 토큰을 함께 채운다 */
    var mm = /^([ymd])(\d?)$/.exec(key);
    if (mm) {
      var suf = mm[2] || '';
      var dp = dateParts(rawVal('date' + suf));
      if (dp) return dp[mm[1]];
    }
    return '';
  }
  var TOK = /\{\{(\w+)(?:\|([^}]*))?\}\}/g;

  function tokHtml(text) {
    return String(text == null ? '' : text).split('\n').map(function (line) {
      return esc(line).replace(/\{\{(\w+)(?:\|([^}]*))?\}\}/g, function (m, key, def) {
        var v = val(key);
        if (v) return '<span class="sg-v sg-tap" data-k="' + key + '">' + esc(v) + '</span>';
        if (def !== undefined) return '<span class="sg-def sg-tap" data-k="' + key + '" data-def="' + esc(def) + '">' + esc(def) + '</span>';
        return '<span class="sg-bl sg-tap" data-k="' + key + '">&nbsp;</span>';
      });
    }).join('<br>');
  }
  /* hwpx 안의 토큰 → 값(없으면 기본글 또는 빈칸) */
  function tokPlain(text) {
    return String(text == null ? '' : text).replace(TOK, function (m, key, def) {
      var v = val(key);
      if (v) return v.replace(/[\r\n]+/g, ' ');
      if (def !== undefined) return def;
      return '';
    });
  }
  function tokXml(text) {
    return String(text == null ? '' : text).replace(TOK, function (m, key, def) {
      var v = val(key);
      if (v) return esc(v.replace(/[\r\n]+/g, ' '));
      if (def !== undefined) return esc(def);
      return '';
    });
  }

  /* ------------------------------------------------------------ 화면 전환 */
  function showScreen(name) {
    S.screen = name;
    ['sgHome', 'sgList', 'sgDoc'].forEach(function (id) {
      var el = $(id);
      if (el) el.hidden = (id !== 'sg' + name.charAt(0).toUpperCase() + name.slice(1));
    });
    var c = $('sgCrumb');
    if (c) {
      if (name === 'home') c.textContent = '서기';
      else if (name === 'list') c.textContent = (BR[S.branch] ? BR[S.branch].name : '') + ' 서류';
      else if (name === 'doc' && S.form) c.textContent = S.form.code + ' · ' + S.form.title;
    }
    try { window.scrollTo(0, 0); } catch (e) {}
  }

  function branchIcon(id) {
    if (id === 'church') return '<path d="M4 20h16M6 20V10l6-4 6 4v10M10 20v-5h4v5"/>';
    if (id === 'cert') return '<circle cx="12" cy="9" r="5"/><path d="M8.6 13.2 7 21l5-2.6L17 21l-1.6-7.8"/>';
    if (id === 'call') return '<path d="M12 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM5 20c.7-3.4 3.4-5.2 7-5.2s6.3 1.8 7 5.2"/><path d="M19 8v4M17 10h4"/>';
    if (id === 'election') return '<rect x="4" y="4" width="16" height="16" rx="2.5"/><path d="M8.2 12.2l2.6 2.6 5-5.3"/>';
    if (id === 'transfer') return '<path d="M4 8h11l-2.5-2.5M20 16H9l2.5 2.5"/><path d="M4 12h16"/>';
    if (id === 'trial') return '<path d="M12 4v16M8 20h8M5 8h14M5 8l-2.4 6a2.6 2.6 0 0 0 4.8 0zM19 8l-2.4 6a2.6 2.6 0 0 0 4.8 0z"/>';
    if (id === 'finance') return '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8.5 7.5h7M8.5 11.5h1.5M12.2 11.5h1.5M8.5 15.5h1.5M12.2 15.5h1.5M16 11.5v4"/>';
    if (id === 'general') return '<path d="M7 3h7l4 4v14H7zM14 3v4h4M10 12h5M10 16h5"/>';
    if (id === 'etc') return '<circle cx="6" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="18" cy="12" r="1.3"/>';
    return '<path d="M7 3h7l4 4v14H7zM14 3v4h4M10 12h5M10 16h5"/>';
  }

  /* 첫 화면 — 갈래 머리띠만 두고, 누르면 그 갈래의 서류 목록이 펼쳐진다(접고 펴기). */
  function renderHome() {
    var box = $('sgBranch');
    if (!box) return;
    box.innerHTML = (DATA.branches || []).map(function (b) {
      var docs = (DATA.forms || []).filter(function (f) { return f.branch === b.id; });
      var refs = (DATA.refs || []).filter(function (r) { return r.branch === b.id; });
      var sh = canShareFiles();
      var rows = docs.map(function (f) {
        return '<div class="sg-doc" data-doc="' + esc(f.id) + '">' +
          '<button type="button" class="sg-doc-open" data-form="' + esc(f.id) + '">' +
            '<span class="sg-doc-code">' + esc(f.code) + '</span>' +
            '<span class="sg-doc-main"><b>' + esc(f.title) + '</b>' +
            (f.lede ? '<span>' + esc(f.lede) + '</span>' : '') + '</span>' +
          '</button>' +
          '<span class="sg-doc-x">' +
            (sh ? '<button type="button" class="sg-doc-xl sg-doc-sh" data-share="' + esc(f.id) + '" title="한글(.hwpx) 파일을 폰의 보내기 화면으로">보내기(한글 파일)</button>' : '') +
            '<button type="button" class="sg-doc-xl sg-doc-lk" data-link="' + esc(f.id) + '" title="빈 서식 주소를 복사하거나 카톡으로 보냅니다">주소 보내기</button>' +
            '<button type="button" class="sg-doc-xl sg-doc-dl" data-export="' + esc(f.id) + '" title="한글(.hwpx)로 내려받기">내려받기</button>' +
          '</span>' +
        '</div>';
      }).join('');
      rows += refs.map(function (r) {
        return '<div class="sg-doc sg-doc-ref">' +
          '<button type="button" class="sg-doc-open" data-ref="1">' +
            '<span class="sg-doc-code">' + esc(r.code) + '</span>' +
            '<span class="sg-doc-main"><b>' + esc(r.title) + '</b><span>' + esc(r.lede || '') + '</span></span>' +
            '<span class="sg-doc-go">공문 발급 →</span>' +
          '</button></div>';
      }).join('');
      return '<section class="sg-bs" data-br="' + esc(b.id) + '">' +
        '<button type="button" class="sg-bs-head" data-brtoggle="' + esc(b.id) + '" aria-expanded="false" aria-controls="sgDocs-' + esc(b.id) + '">' +
          '<span class="sg-bs-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' + branchIcon(b.id) + '</svg></span>' +
          '<span class="sg-bs-t"><b class="sg-bs-name">' + esc(b.name) + '</b><span class="sg-bs-desc">' + esc(b.desc || '') + '</span></span>' +
          '<span class="sg-bs-n">' + docs.length + '종</span>' +
          '<svg class="sg-bs-cv" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>' +
        '</button>' +
        '<div class="sg-bs-docs" id="sgDocs-' + esc(b.id) + '">' + rows + '</div>' +
      '</section>';
    }).join('');
  }

  function openList(branchId) {
    S.branch = branchId;
    var b = BR[branchId] || {};
    $('sgListTitle').textContent = b.name || '';
    $('sgListLede').textContent = b.desc || '';
    var docs = (DATA.forms || []).filter(function (f) { return f.branch === branchId; });
    var refs = (DATA.refs || []).filter(function (r) { return r.branch === branchId; });
    var html = docs.map(function (f) {
      return '<button type="button" class="sg-doc" data-form="' + esc(f.id) + '">' +
        '<span class="sg-doc-code">' + esc(f.code) + '</span>' +
        '<span class="sg-doc-main"><b>' + esc(f.title) + '</b><span>' + esc(f.lede || '') + '</span></span>' +
        '<span class="sg-doc-go">작성 →</span></button>';
    }).join('');
    html += refs.map(function (r) {
      return '<button type="button" class="sg-doc sg-doc-ref" data-ref="1">' +
        '<span class="sg-doc-code">' + esc(r.code) + '</span>' +
        '<span class="sg-doc-main"><b>' + esc(r.title) + '</b><span>' + esc(r.lede || '') + '</span></span>' +
        '<span class="sg-doc-go">공문 발급 →</span></button>';
    }).join('');
    $('sgDocs').innerHTML = html;
    showScreen('list');
  }

  function storeKey(id) { return 'cert.seogi.' + id; }
  function loadVals(id) {
    var d = ensureDoc(), out = {}, m = d.vals[id] || {}, cl = Number(d.clears[id]) || 0;
    Object.keys(m).forEach(function (k) {
      var e = m[k];
      if (e && (Number(e.t) || 0) >= cl) out[k] = e.v == null ? '' : String(e.v);
    });
    return out;
  }
  function saveVals() {
    /* 예전 형식(cert.seogi.<id>)도 계속 같은 값으로 맞춰 둔다 */
    if (!S.form) return;
    try { localStorage.setItem(storeKey(S.form.id), JSON.stringify(S.vals)); } catch (e) {}
  }
  /* 값 하나 바꾸기 — S.vals · DOC(시각 찍어 저장) · 예전 형식 · 서버 저장 예약 */
  function setVal(key, value) {
    if (!S.form) return;
    var id = S.form.id, d = ensureDoc();
    S.vals[key] = value;
    d.vals[id] = d.vals[id] || {};
    d.vals[id][key] = { v: String(value == null ? '' : value), t: Date.now() };
    docSave(); saveVals(); syncSoon();
  }
  /* 입력 초기화 — 이 서식의 값 전부를 지운다(지운 시각을 남겨 다른 기기에도 지워지게) */
  function resetVals() {
    if (!S.form) return;
    var id = S.form.id, d = ensureDoc();
    d.clears[id] = Date.now(); d.vals[id] = {};
    S.vals = {};
    docSave(); saveVals(); syncSoon();
  }

  function openForm(id) {
    var f = FORMS[id];
    if (!f) return;
    dropInline();
    S.form = f;
    S.vals = loadVals(id);
    buildForm();
    showScreen('doc');
    renderPages();
  }

  function fieldInputHtml(fd) {
    var has = Object.prototype.hasOwnProperty.call(S.vals, fd.k);
    var v = has ? (S.vals[fd.k] == null ? '' : String(S.vals[fd.k])) : defVal(fd.k);
    var wide = fd.w || (fd.label || '').length > 12 ? ' wide' : '';
    var type = fd.type === 'date' ? 'date' : 'text';
    var inp = type === 'date'
      ? '<input id="sgf-' + fd.k + '" data-k="' + fd.k + '" type="date" min="1950-01-01" max="2100-12-31" value="' + esc(v) + '">'
      : '<input id="sgf-' + fd.k + '" data-k="' + fd.k + '" value="' + esc(v) + '" placeholder="' + esc(fd.ph || '') + '" autocomplete="off">';
    return '<label class="sg-f' + wide + '" for="sgf-' + fd.k + '" data-fk="' + fd.k + '"><span>' + esc(fd.label) + '</span>' + inp + '</label>';
  }

  function groupsOf(f) {
    var gs = f.groups && f.groups.length ? f.groups : [{ id: '_', t: '' }];
    var out = gs.map(function (g) { return { id: g.id, t: g.t, fields: [] }; });
    var by = {};
    out.forEach(function (g) { by[g.id] = g; });
    (f.fields || []).forEach(function (fd) {
      var g = by[fd.g] || out[0];
      g.fields.push(fd);
    });
    return out.filter(function (g) { return g.fields.length; });
  }

  function buildForm() {
    var f = S.form, box = $('sgForm');
    var head = '<div class="card-head"><h2>' + esc(f.title) + '</h2>' +
      '<button type="button" class="mini" id="sgReset">입력 초기화</button></div>';
    var note = f.note ? '<p class="sg-formnote">' + esc(f.note) + '</p>' : '';
    var gs = groupsOf(f);
    var many = (f.fields || []).length > 12;
    var tools = many
      ? '<div class="sg-tools"><input id="sgFind" type="search" placeholder="칸 이름으로 찾기" autocomplete="off" aria-label="칸 이름으로 찾기">' +
        '<button type="button" class="mini" id="sgFold">모두 접기</button></div>'
      : '';
    var html = gs.map(function (g) {
      var open = g.id === gs[0].id || g.fields.length <= 12;
      var inner = '<div class="sg-fields">' + g.fields.map(fieldInputHtml).join('') + '</div>';
      if (!g.t) return '<div class="sg-g sg-gflat">' + inner + '</div>';
      return '<details class="sg-g" data-g="' + esc(g.id) + '" data-open0="' + (open ? '1' : '0') + '"' + (open ? ' open' : '') + '>' +
        '<summary><span class="sg-gt">' + esc(g.t) + '</span><span class="sg-gc">' + g.fields.length + '칸</span></summary>' + inner + '</details>';
    }).join('');
    box.innerHTML = head + note + tools + '<div class="sg-groups">' + html + '</div>';

    box.addEventListener('input', onFieldInput);
    if ($('sgReset')) $('sgReset').addEventListener('click', function () {
      resetVals();
      buildForm();
      renderPages();
    });
    if ($('sgFind')) $('sgFind').addEventListener('input', function () { applyFind(this.value); });
    if ($('sgFold')) $('sgFold').addEventListener('click', foldToggle);
    updateGroupCounts();
  }

  /* 칸 이름으로 찾기 — 맞는 칸만 남기고 그 구역을 펼친다 */
  function applyFind(q) {
    q = String(q || '').trim().toLowerCase();
    var box = $('sgForm'); if (!box) return;
    Array.prototype.forEach.call(box.querySelectorAll('.sg-f'), function (lb) {
      var k = lb.getAttribute('data-fk');
      var sp = lb.querySelector('span');
      var txt = (sp ? sp.textContent : '') + ' ' + k;
      lb.classList.toggle('sg-off', !!q && txt.toLowerCase().indexOf(q) < 0);
    });
    Array.prototype.forEach.call(box.querySelectorAll('details.sg-g'), function (d) {
      var vis = d.querySelectorAll('.sg-f:not(.sg-off)').length;
      d.hidden = !!q && vis === 0;
      d.open = q ? vis > 0 : d.getAttribute('data-open0') === '1';
    });
    Array.prototype.forEach.call(box.querySelectorAll('.sg-gflat'), function (d) {
      var vis = d.querySelectorAll('.sg-f:not(.sg-off)').length;
      d.hidden = !!q && vis === 0;
    });
  }

  function foldToggle() {
    var box = $('sgForm'); if (!box) return;
    var ds = box.querySelectorAll('details.sg-g');
    var anyOpen = false;
    Array.prototype.forEach.call(ds, function (d) { if (d.open && !d.hidden) anyOpen = true; });
    Array.prototype.forEach.call(ds, function (d) { d.open = !anyOpen; });
    var b = $('sgFold'); if (b) b.textContent = anyOpen ? '모두 펼치기' : '모두 접기';
  }

  function updateGroupCounts() {
    var box = $('sgForm'); if (!box) return;
    Array.prototype.forEach.call(box.querySelectorAll('details.sg-g'), function (d) {
      var n = 0;
      var all = d.querySelectorAll('.sg-f');
      Array.prototype.forEach.call(all, function (lb) {
        if (rawVal(lb.getAttribute('data-fk')) !== '') n++;
      });
      var gc = d.querySelector('.sg-gc');
      if (gc) gc.textContent = all.length + '칸' + (n ? ' · ' + n + ' 채움' : '');
    });
  }

  /* 지면의 빈칸을 누르면 그 입력칸으로 — 접힌 구역은 펼치고 옮겨 간다 */
  function focusField(key) {
    var k = key;
    if (!document.getElementById('sgf-' + k)) {
      var mm = /^([ymd])(\d?)$/.exec(k);
      if (mm) k = 'date' + (mm[2] || '');
    }
    var inp = document.getElementById('sgf-' + k);
    if (!inp) return;
    var det = inp.closest ? inp.closest('details') : null;
    if (det) det.open = true;
    if (inp.scrollIntoView) inp.scrollIntoView({ block: 'center', behavior: 'smooth' });
    try { inp.focus({ preventScroll: true }); } catch (e) { inp.focus(); }
  }

  function onFieldInput(e) {
    var t = e.target;
    if (!t || !t.getAttribute || !t.getAttribute('data-k')) return;
    setVal(t.getAttribute('data-k'), t.value);
    updateGroupCounts();
    if (renderTimer) clearTimeout(renderTimer);
    renderTimer = setTimeout(function () { renderPages(); }, 180);
  }

  /* ------------------------------------------------------------ 지면 위에서 바로 고치기
     지면의 값 칸(값이 있든 빈칸이든)을 누르면 그 자리에 작은 입력 상자가 뜬다.
     누구나(서기·관리자), 순서 없이, 구역을 펼치지 않아도 그 칸만 바로 고친다. */
  var INL = null;

  function fieldDef(k) {
    var fs = (S.form && S.form.fields) || [];
    for (var i = 0; i < fs.length; i++) if (fs[i].k === k) return fs[i];
    return null;
  }
  /* 날짜 토큰(y·m·d)은 날짜 입력칸(date) 하나로 고친다 */
  function tokenFieldKey(k) {
    var mm = /^([ymd])(\d?)$/.exec(k);
    if (mm) {
      var dk = 'date' + (mm[2] || '');
      if (fieldDef(dk)) return dk;
    }
    return k;
  }
  function tokenKeysOfField(fk) {
    var mm = /^date(\d?)$/.exec(fk);
    if (mm) { var suf = mm[1] || ''; return ['y' + suf, 'm' + suf, 'd' + suf]; }
    return [fk];
  }
  function refreshTokenSpans(fk) {
    var keys = tokenKeysOfField(fk);
    var pages = $('sgPages'); if (!pages) return;
    Array.prototype.forEach.call(pages.querySelectorAll('.sg-tap[data-k]'), function (sp) {
      var k = sp.getAttribute('data-k');
      if (keys.indexOf(k) < 0) return;
      var v = val(k);
      if (v) { sp.textContent = v; sp.className = 'sg-v sg-tap'; }
      else if (sp.getAttribute('data-def') !== null) { sp.textContent = sp.getAttribute('data-def'); sp.className = 'sg-def sg-tap'; }
      else { sp.innerHTML = '&nbsp;'; sp.className = 'sg-bl sg-tap'; }
    });
  }
  function setFieldValue(fk, value) {
    setVal(fk, value);
    updateGroupCounts();
    var inp = document.getElementById('sgf-' + fk);
    if (inp && inp.value !== value) inp.value = value;
    refreshTokenSpans(fk);
  }
  function dropInline() {
    if (!INL) return;
    try { INL.box.parentNode.removeChild(INL.box); } catch (e) {}
    INL = null;
  }
  function closeInline(commit) {
    if (!INL) return;
    var o = INL, fk = o.fk;
    var value = commit ? o.inp.value : o.orig;
    var typed = o.inp.value !== o.orig;
    dropInline();
    if (typed || commit) setFieldValue(fk, value);
    renderPages();
  }
  function openInline(span) {
    if (INL) closeInline(true);
    var tk = span.getAttribute('data-k');
    if (!tk) return;
    var fk = tokenFieldKey(tk);
    var fd = fieldDef(fk);
    if (!fd) return;
    var orig = rawVal(fk);
    var rect = span.getBoundingClientRect();
    var isDate = fd.type === 'date';
    var box = document.createElement('div');
    box.className = 'sg-inline';
    box.innerHTML = '<span class="sg-inline-cap">' + esc(fd.label || fk) + '</span>' +
      '<input type="' + (isDate ? 'date' : 'text') + '" autocomplete="off" aria-label="' + esc(fd.label || fk) + '">' +
      '<button type="button" class="ok" title="넣기" aria-label="넣기">✓</button>' +
      '<button type="button" class="no" title="닫기" aria-label="닫기">✕</button>';
    document.body.appendChild(box);
    var inp = box.querySelector('input');
    inp.value = orig;
    var w = Math.round(rect.width) + 24;
    inp.style.width = Math.max(140, Math.min(260, w)) + 'px';
    var bw = box.offsetWidth, bh = box.offsetHeight;
    var vw = window.innerWidth || 360, vh = window.innerHeight || 640;
    var left = Math.min(Math.max(6, rect.left), Math.max(6, vw - bw - 6));
    var top = rect.top + rect.height / 2 - bh / 2;
    top = Math.min(Math.max(6, top), Math.max(6, vh - bh - 6));
    box.style.left = left + 'px'; box.style.top = top + 'px';
    INL = { box: box, inp: inp, fk: fk, orig: orig };
    var ok = box.querySelector('button.ok'), no = box.querySelector('button.no');
    ok.addEventListener('mousedown', function (e) { e.preventDefault(); });
    no.addEventListener('mousedown', function (e) { e.preventDefault(); });
    ok.addEventListener('click', function () { closeInline(true); });
    no.addEventListener('click', function () { closeInline(false); });
    inp.addEventListener('input', function () { setFieldValue(fk, inp.value); });
    inp.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); closeInline(true); }
      else if (e.key === 'Escape') { e.preventDefault(); closeInline(false); }
    });
    inp.addEventListener('blur', function () {
      setTimeout(function () {
        if (INL && INL.box === box && !box.contains(document.activeElement)) closeInline(true);
      }, 140);
    });
    setTimeout(function () { try { inp.focus(); inp.select(); } catch (e) {} }, 20);
  }

  /* ------------------------------------------------------------ 지면 그리기 */
  function cellHtml(c, cls) {
    var sh = c.sh ? 'background:' + c.sh + ';' : '';
    var al = c.a === 'c' ? 'center' : (c.a === 'r' ? 'right' : 'left');
    var va = c.va === 'b' ? 'bottom' : 'middle';
    var span = (c.cs > 1 ? ' colspan="' + c.cs + '"' : '') + (c.rs > 1 ? ' rowspan="' + c.rs + '"' : '');
    var inner = '';
    if (c.inner) inner = tableHtml(c.inner, true);
    return '<td' + span + (cls ? ' class="' + cls + '"' : '') + ' style="' + sh + 'text-align:' + al + ';vertical-align:' + va + '">' +
      tokHtml(c.x || '') + inner + '</td>';
  }

  /* 머리칸(회색 음영)만으로 된 줄인가 — 마지막 머리줄에 .sg-thb 를 준다(시안 CSS 용) */
  function isHeadRow(row) {
    if (!row.length) return false;
    for (var i = 0; i < row.length; i++) {
      var s = row[i].sh;
      if (s !== '#e5e5e5' && s !== '#f2f2f2') return false;
    }
    return true;
  }

  function tableHtml(t, inner) {
    var w = Math.round(sum(t.cols) * 100) / 100;
    var cols = '<colgroup>' + t.cols.map(function (c) { return '<col style="width:' + c + 'mm">'; }).join('') + '</colgroup>';
    var nc = t.cols.length;
    var flags = t.rows.map(isHeadRow);
    var rows = t.rows.map(function (row, ri) {
      /* 구역 띠(.sg-sec)는 짧은 제목 한 줄만 — 안쪽 표·값 토큰·긴 문장이 든 한 줄은 값 칸으로 둔다 */
      var sTxt = String((row[0] && row[0].x) || '');
      var sec = row.length === 1 && (row[0].cs || 1) >= nc && !row[0].inner &&
        !/\{\{/.test(sTxt) && sTxt.trim().length <= 60;
      var thb = flags[ri] && !flags[ri + 1];
      return '<tr>' + row.map(function (c) {
        var cls = c.sh === '#e5e5e5' ? 'sg-th' : (c.sh === '#f2f2f2' ? 'sg-na' : (sec ? 'sg-sec' : 'sg-vc'));
        if (thb) cls += ' sg-thb';
        return cellHtml(c, cls);
      }).join('') + '</tr>';
    }).join('');
    /* 서명·날인 한 줄짜리 표(두 칸 모두 ㊞) — 시안의 서명 패널 */
    var sign = isSignTable(t);
    return '<table class="sg-t' + (inner ? ' sg-inner' : '') + (sign ? ' sg-sign' : '') + '" style="width:' + w + 'mm">' + cols + '<tbody>' + rows + '</tbody></table>';
  }
  function isSignTable(t) {
    return t.rows.length === 1 && t.rows[0].length === 2 &&
      String(t.rows[0][0].x || '').indexOf('㊞') >= 0 && String(t.rows[0][1].x || '').indexOf('㊞') >= 0;
  }
  function sum(a) { var s = 0; for (var i = 0; i < a.length; i++) s += a[i]; return s; }
  function tblSize(nc) { return nc <= 6 ? 10 : (nc <= 12 ? 9 : 8); }

  function blockHtml(b) {
    if (b.t === 'p') {
      var aa = b.a === 'c' ? 'center' : b.a === 'r' ? 'right' : b.a || 'left';
      if (aa !== 'center' && aa !== 'right' && aa !== 'justify') aa = 'left';
      var st = 'text-align:' + aa + ';' +
        'font-size:' + (b.sz || 10) + 'pt;';
      /* 줄 간격은 --lh 에 두고 calc 로 쓴다 — 서식별 높이 맞춤(--lhk)이 이 값을 배율로 조절한다 */
      if (b.lh) st += '--lh:' + (b.lsp && b.lsp !== 100 ? Math.round(b.lh * b.lsp / 100 * 100) / 100 : b.lh) + 'mm;' +
        'line-height:calc(var(--lh) * var(--lhk,1));';
      if (b.b) st += 'font-weight:700;';
      var pc = 'sg-p' + ((b.sz || 10) >= 18 ? ' sg-pt-lg' : '') + (aa === 'center' ? ' sg-pt-c' : (aa === 'right' ? ' sg-pt-r' : ''));
      return '<p class="' + pc + '" style="' + st + '">' + tokHtml(b.x || '') + '</p>';
    }
    if (b.t === 'sp') return '<div class="sg-sp" style="--sp:' + (b.h || 3.5) + 'mm;height:calc(var(--sp) * var(--spk,1))"></div>';
    if (b.t === 't') {
      return '<div class="sg-tblwrap' + (isSignTable(b) ? ' sg-signwrap' : '') + '" style="font-size:' + tblSize(b.nc) + 'pt">' + tableHtml(b, false) + '</div>';
    }
    return '';
  }

  function pageHtml(pg, idx) {
    var hasSign = pg.some(function (b) { return b.t === 't' && isSignTable(b); });
    return '<div class="sg-page" data-pg="' + (idx + 1) + '">' +
      '<img class="sg-wm" src="assets/seogi/watermark.png" alt="" aria-hidden="true">' +
      '<div class="sg-band"><div class="sg-brand">' +
        '<img class="sg-mark" src="assets/logo-white.svg" alt="">' +
        '<div class="sg-org">대한예수교장로회(백석) 서울강동노회</div>' +
      '</div></div>' +
      '<div class="sg-body"><div class="sg-flow' + (hasSign ? ' sg-flow-sign' : '') + '" data-pg="' + (idx + 1) + '">' +
        pg.map(blockHtml).join('') +
      '</div></div>' +
      '<div class="sg-foot"><span class="fl">서울특별시 광진구 구의강변로3가길 33, 2층 &nbsp;·&nbsp; Tel 02-429-1318 &nbsp;·&nbsp; Fax 02-429-1319</span></div>' +
    '</div>';
  }

  function fitFlows() {
    var flows = document.querySelectorAll('#sgPages .sg-flow');
    Array.prototype.forEach.call(flows, function (flow) {
      flow.style.transform = '';
      var avail = flow.parentNode.clientHeight;    /* .sg-body 높이(px) */
      var h = flow.scrollHeight;
      if (!avail || !h) return;
      var k = h > avail + 1 ? (avail / h) : 1;
      if (k < 0.86) k = 0.86;
      if (k < 1) flow.style.transform = 'scale(' + (Math.floor(k * 1000) / 1000) + ')';
      else flow.style.transform = '';
      /* 배율을 줄였어도 넘치면 조금 더 줄인다 */
      var guard = 0;
      while (flow.scrollHeight * k > avail + 1 && k > 0.6 && guard < 20) {
        k -= 0.02; guard++;
        flow.style.transform = 'scale(' + (Math.floor(k * 1000) / 1000) + ')';
        if (!flow.style.transform) break;
        break;
      }
    });
  }

  function fitPages() {
    var host = $('sgHost'), pages = $('sgPages');
    if (!host || !pages) return;
    var w = host.clientWidth || 320;
    var s = Math.min(w / (PAGE_W * MM), 1);
    pages.style.transformOrigin = 'top left';
    pages.style.transform = 'scale(' + s + ')';
    pages.style.left = Math.round((w - PAGE_W * MM * s) / 2) + 'px';
    host.style.height = Math.round(pages.offsetHeight * s) + 'px';
  }

  function renderPages() {
    if (!S.form) return;
    var html = S.form.pages.map(pageHtml).join('');
    $('sgPages').innerHTML = html;
    if ($('sgPages').classList) {
      $('sgPages').classList.add('sg-skin-a');
      Array.prototype.slice.call($('sgPages').classList).forEach(function (c) {
        if (c.indexOf('sg-fid-') === 0) $('sgPages').classList.remove(c);
      });
      $('sgPages').classList.add('sg-fid-' + S.form.id);
    }
    /* 숫자·날짜만 든 값 칸은 가운데로 (시안 CSS 용 .sg-num) */
    Array.prototype.forEach.call($('sgPages').querySelectorAll('td.sg-vc'), function (td) {
      var t = (td.textContent || '').trim();
      if (t && t.length <= 12 && /^[0-9][0-9\-.,\/ ]*$/.test(t) && !td.querySelector('.sg-bl,.sg-def')) td.classList.add('sg-num');
    });
    var tag = $('sgPageTag');
    if (tag) tag.textContent = 'A4 ' + S.form.pages.length + '장';
    fitFlows();
    fitPages();
  }

  /* ------------------------------------------------------------ 내보내기: PDF · JPG · 인쇄 */
  function capturePages(scale) {
    if (typeof window.html2canvas !== 'function') return Promise.reject(new Error('no html2canvas'));
    var nodes = Array.prototype.slice.call(document.querySelectorAll('#sgPages .sg-page'));
    if (!nodes.length) return Promise.reject(new Error('no pages'));
    var out = [];
    function next(i) {
      if (i >= nodes.length) return Promise.resolve(out);
      return window.html2canvas(nodes[i], {
        scale: scale || 2.2, backgroundColor: '#ffffff', useCORS: true, logging: false,
        width: Math.round(PAGE_W * MM), height: Math.round(297 * MM),
        windowWidth: Math.round(PAGE_W * MM), windowHeight: Math.round(297 * MM)
      }).then(function (canvas) { out.push(canvas); return next(i + 1); });
    }
    return next(0);
  }

  function withExportClass(fn) {
    var pages = $('sgPages');
    if (pages) pages.classList.add('sg-export');
    var restore = function () { if (pages) pages.classList.remove('sg-export'); };
    var p;
    try { p = fn(); } catch (e) { restore(); throw e; }
    return Promise.resolve(p).then(function (x) { restore(); return x; }, function (e) { restore(); throw e; });
  }

  function baseName(ext) {
    var f = S.form;
    return (f.code + '_' + safeName(f.title) + '_' + todayStr().replace(/-/g, '') + '.' + ext);
  }

  function exportPages(kind) {
    if (typeof window.html2canvas !== 'function') { A.toast('이미지 도구를 불러오지 못했습니다.'); return; }
    var host = $('sgHost'), pages = $('sgPages');
    var keepT = pages.style.transform, keepL = pages.style.left;
    pages.style.transform = 'none'; pages.style.left = '0px';
    host.style.height = 'auto';
    A.toast('지면을 만드는 중…');
    withExportClass(function () { return capturePages(2.2); }).then(function (canvases) {
      pages.style.transform = keepT; pages.style.left = keepL;
      fitPages();
      if (kind === 'jpg') {
        var idx = 0;
        if (canvases.length > 1) {
          /* 여러 장이면 첫 장만 — 전체는 PDF로 */
        }
        canvases[idx].toBlob(function (blob) {
          if (!blob) { A.toast('그림을 만들지 못했습니다.'); return; }
          var url = URL.createObjectURL(blob);
          A.openSheet({
            title: '이미지 저장',
            msg: canvases.length > 1 ? ('지면 ' + canvases.length + '장 중 첫 장을 그림으로 만들었습니다. 전체는 PDF로 받아 주세요.')
              : '지면을 그림(JPG)으로 만들었습니다.',
            blob: blob, url: url, name: baseName('jpg'), preview: true, kind: 'jpg',
            hint: '<b>저장</b>을 누르면 휴대폰 다운로드 폴더에 들어갑니다.'
          });
        }, 'image/jpeg', 0.92);
        return;
      }
      var list = canvases.map(function (c) {
        var u = c.toDataURL('image/jpeg', 0.9);
        return { jpeg: A.dataUrlBytes(u), w: c.width, h: c.height };
      });
      var blob = new Blob([A.buildPdfPages(list)], { type: 'application/pdf' });
      var purl = URL.createObjectURL(blob);
      A.openSheet({
        title: 'PDF 저장',
        msg: 'A4 ' + canvases.length + '장짜리 PDF를 만들었습니다.',
        blob: blob, url: purl, name: baseName('pdf'), file: true, kind: 'pdf',
        fileNote: 'A4 ' + canvases.length + '장 · ' + Math.round(blob.size / 1024) + 'KB',
        print: true,
        warn: A.inAppBrowser() ? '앱 안의 브라우저에서는 파일 저장이 막힐 수 있습니다. 오른쪽 위 ⋮ → ‘다른 브라우저로 열기’로 크롬에서 열면 확실합니다.' : '',
        hint: '<b>저장</b>을 누르면 휴대폰 다운로드 폴더에 들어갑니다. 안 되면 <b>새 창에서 열기</b>를 써 보세요.'
      });
    }).catch(function (e) {
      pages.style.transform = keepT; pages.style.left = keepL; fitPages();
      console.error(e);
      A.toast('지면을 만들지 못했습니다. [인쇄]에서 PDF 저장을 골라 주세요.');
    });
  }

  function doPrint() {
    var pages = $('sgPages');
    if (pages) pages.classList.add('sg-export');
    try { window.print(); } catch (e) {}
    setTimeout(function () { if (pages) pages.classList.remove('sg-export'); }, 800);
  }

  /* ------------------------------------------------------------ zip 읽기/쓰기 (무압축 템플릿용) */
  function u16(b, o) { return b[o] | (b[o + 1] << 8); }
  function u32(b, o) { return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0; }

  function inflateRaw(bytes) {
    if (typeof DecompressionStream !== 'function') return Promise.reject(new Error('no DecompressionStream'));
    var ds = new DecompressionStream('deflate-raw');
    return new Response(new Blob([bytes]).stream().pipeThrough(ds)).arrayBuffer()
      .then(function (ab) { return new Uint8Array(ab); });
  }

  function readZip(buf) {
    var u = new Uint8Array(buf);
    var eocd = -1;
    for (var i = u.length - 22; i >= Math.max(0, u.length - 22 - 65535); i--) {
      if (u32(u, i) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) return Promise.reject(new Error('zip 끝을 찾지 못했습니다.'));
    var count = u16(u, eocd + 10), cdOff = u32(u, eocd + 16);
    var p = cdOff, entries = [], jobs = [];
    for (var k = 0; k < count; k++) {
      if (u32(u, p) !== 0x02014b50) break;
      var method = u16(u, p + 10), csize = u32(u, p + 20);
      var nlen = u16(u, p + 28), elen = u16(u, p + 30), clen = u16(u, p + 32);
      var loff = u32(u, p + 42);
      var name = utf8dec(u.subarray(p + 46, p + 46 + nlen));
      var lnl = u16(u, loff + 26), lel = u16(u, loff + 28);
      var start = loff + 30 + lnl + lel;
      var data = u.slice(start, start + csize);
      var entry = { name: name, data: data, method: method };
      entries.push(entry);
      if (method === 8) {
        (function (ent) {
          jobs.push(inflateRaw(ent.data).then(function (d) { ent.data = d; ent.method = 0; }));
        })(entry);
      }
      p += 46 + nlen + elen + clen;
    }
    return Promise.all(jobs).then(function () { return entries; });
  }

  var CRC_TABLE = null;
  function crc32(u) {
    if (!CRC_TABLE) {
      CRC_TABLE = new Uint32Array(256);
      for (var n = 0; n < 256; n++) {
        var c = n;
        for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
        CRC_TABLE[n] = c >>> 0;
      }
    }
    var crc = 0xFFFFFFFF;
    for (var i = 0; i < u.length; i++) crc = CRC_TABLE[(crc ^ u[i]) & 0xFF] ^ (crc >>> 8);
    return (crc ^ 0xFFFFFFFF) >>> 0;
  }

  function zipStore(entries) {
    var parts = [], central = [], offset = 0;
    function w16(a, v) { a.push(v & 255, (v >>> 8) & 255); }
    function w32(a, v) { a.push(v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255); }
    entries.forEach(function (e) {
      var nameB = utf8enc(e.name);
      var crc = crc32(e.data), size = e.data.length;
      var lh = [];
      w32(lh, 0x04034b50); w16(lh, 20); w16(lh, 0); w16(lh, 0); w16(lh, 0); w16(lh, 0);
      w32(lh, crc); w32(lh, size); w32(lh, size);
      w16(lh, nameB.length); w16(lh, 0);
      var lhB = new Uint8Array(lh);
      parts.push(lhB, nameB, e.data);
      var ch = [];
      w32(ch, 0x02014b50); w16(ch, 20); w16(ch, 20); w16(ch, 0); w16(ch, 0); w16(ch, 0); w16(ch, 0);
      w32(ch, crc); w32(ch, size); w32(ch, size);
      w16(ch, nameB.length); w16(ch, 0); w16(ch, 0); w16(ch, 0); w16(ch, 0);
      w32(ch, 0); w32(ch, offset);
      var chB = new Uint8Array(ch);
      central.push(chB, nameB);
      offset += lhB.length + nameB.length + size;
    });
    var cdStart = offset, cdSize = 0;
    central.forEach(function (c) { cdSize += c.length; });
    var eocd = [];
    w32(eocd, 0x06054b50); w16(eocd, 0); w16(eocd, 0);
    w16(eocd, entries.length); w16(eocd, entries.length);
    w32(eocd, cdSize); w32(eocd, cdStart); w16(eocd, 0);
    var eocdB = new Uint8Array(eocd);
    var all = parts.concat(central, [eocdB]);
    var total = 0; all.forEach(function (c) { total += c.length; });
    var out = new Uint8Array(total), pos = 0;
    all.forEach(function (c) { out.set(c, pos); pos += c.length; });
    return out;
  }

  /* 관리자가 고친 문구를 hwpx 본문(section0.xml)에도 반영한다 — 원래 글자 그대로인 <hp:t>를 찾아 바꾼다.
     여러 줄 글자는 원래 문단 수만큼 차례로 찾아 첫 줄부터 새 글로 바꾼다. */
  function escXml(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  function patchHwpxTexts(xml, id) {
    var T = (admGet().texts || {})[id];
    var fo = FORMS_ORIG[id];
    if (!T || !fo) return xml;
    eachText(fo, function (path, o) {
      if (T[path] == null) return;
      var orig = o.x == null ? '' : String(o.x);
      var nw = String(T[path]);
      if (orig === nw || orig.trim() === '') return;
      var lines = orig.split('\n');
      var nl = nw.split('\n');
      var re = /<hp:t>([^<]*)<\/hp:t>/g, m, ms = [];
      while ((m = re.exec(xml))) ms.push({ s: m.index, e: re.lastIndex, txt: m[1] });
      for (var i = 0; i + lines.length <= ms.length; i++) {
        var ok = true;
        for (var k = 0; k < lines.length; k++) {
          if (ms[i + k].txt !== escXml(lines[k])) { ok = false; break; }
        }
        if (!ok) continue;
        for (var j = lines.length - 1; j >= 0; j--) {
          var seg = ms[i + j];
          var rep = j < nl.length ? nl[j] : '';
          if (j === lines.length - 1 && nl.length > lines.length) rep = nl.slice(j).join(' ');
          xml = xml.slice(0, seg.s) + '<hp:t>' + escXml(rep) + '</hp:t>' + xml.slice(seg.e);
        }
        return;
      }
    });
    return xml;
  }

  /* ------------------------------------------------------------ 한글(.hwpx) 저장 · 공유
     목록(첫 화면)에서도 부를 수 있게 서식 id 를 받는다. 그동안만 S.form·S.vals 를 그 서식 것으로 바꿔
     토큰을 채우고 끝나면 되돌린다(문서 화면을 열지 않는다). */
  var SHARE_OK = null;
  function canShareFiles() {
    if (SHARE_OK !== null) return SHARE_OK;
    SHARE_OK = false;
    try {
      if (navigator.share && navigator.canShare && window.File) {
        SHARE_OK = !!navigator.canShare({ files: [new File([new Uint8Array(1)], 'a.hwpx', { type: 'application/octet-stream' })] });
      }
    } catch (e) { SHARE_OK = false; }
    return SHARE_OK;
  }

  function buildHwpx(id) {
    var f = FORMS[id];
    if (!f) return Promise.reject(new Error('no form'));
    var prevForm = S.form, prevVals = S.vals;
    S.form = f; S.vals = loadVals(id);
    var restore = function () { S.form = prevForm; S.vals = prevVals; };
    return fetch('assets/seogi/tpl/' + id + '.hwpx', { cache: 'no-cache' })
      .then(function (r) { if (!r.ok) throw new Error('template'); return r.arrayBuffer(); })
      .then(function (ab) { return readZip(ab); })
      .then(function (entries) {
        var sec = null;
        entries.forEach(function (e) { if (e.name === 'Contents/section0.xml') sec = e; });
        if (!sec) throw new Error('section0 없음');
        var xml = utf8dec(sec.data);
        xml = patchHwpxTexts(xml, id);
        if (xml.indexOf('{{') >= 0) {
          xml = xml.replace(/\{\{(\w+)(?:\|([^}]*))?\}\}/g, function (m, key, def) {
            var v = val(key);
            if (v) return esc(v.replace(/[\r\n]+/g, ' '));
            if (def !== undefined) return esc(def);
            return '';
          });
        }
        sec.data = utf8enc(xml);
        var out = zipStore(entries);
        var blob = new Blob([out], { type: 'application/octet-stream' });
        var res = { blob: blob, name: baseName('hwpx'), title: f.title, code: f.code };
        restore();
        return res;
      })
      .catch(function (e) { restore(); throw e; });
  }

  function saveSheet(res, why) {
    var url = URL.createObjectURL(res.blob);
    A.openSheet({
      title: '한글(.hwpx) 저장',
      msg: why || '한글에서 열어 직접 고칠 수 있는 서식 파일을 만들었습니다. 표·글자 모두 편집할 수 있습니다.',
      blob: res.blob, url: url, name: res.name, file: true, kind: 'hwpx',
      fileNote: '.hwpx · ' + Math.round(res.blob.size / 1024) + 'KB · 편집 가능',
      warn: A.inAppBrowser() ? '앱 안의 브라우저에서는 파일 저장이 막힐 수 있습니다. 크롬에서 열어 주세요.' : '',
      hint: '<b>저장</b>을 누르면 휴대폰 내려받기 폴더에 저장됩니다. 카카오톡 대화방에서 파일 첨부(+)로 바로 고를 수 있어요. 한글(한컴오피스)에서 열면 표와 글자를 그대로 고칠 수 있습니다.'
    });
  }

  function exportHwpx(id) {
    var fid = id || (S.form && S.form.id);
    if (!fid || !FORMS[fid]) return;
    A.toast('한글 파일을 만드는 중…');
    buildHwpx(fid).then(function (res) { saveSheet(res); })
      .catch(function (e) {
        console.error(e);
        A.toast('한글 파일을 만들지 못했습니다. 잠시 뒤 다시 시도해 주세요.');
      });
  }

  /* 공유 — 한글(.hwpx) 파일만 기기 공유 시트(카카오톡·메일·드라이브 등)로 넘긴다. 이미지는 공유하지 않는다. */
  function shareHwpx(id) {
    var fid = id || (S.form && S.form.id);
    if (!fid || !FORMS[fid]) return;
    if (!canShareFiles()) {
      A.toast('이 브라우저는 파일 공유를 지원하지 않아 파일로 내려받습니다.');
      exportHwpx(fid);
      return;
    }
    A.toast('공유할 한글 파일을 만드는 중…');
    buildHwpx(fid).then(function (res) {
      var file;
      try { file = new File([res.blob], res.name, { type: 'application/octet-stream' }); } catch (e) { file = null; }
      if (!file || (navigator.canShare && !navigator.canShare({ files: [file] }))) {
        A.toast('이 브라우저는 파일 공유를 지원하지 않아 파일로 내려받습니다.');
        saveSheet(res, '이 브라우저는 파일 공유를 지원하지 않아 파일로 내려받았습니다.');
        return;
      }
      return navigator.share({
        files: [file],
        title: res.code + ' ' + res.title,
        text: '대한예수교장로회(백석) 서울강동노회 — ' + res.title + ' (.hwpx)'
      }).catch(function (e) {
        if (e && e.name === 'AbortError') return;      /* 사용자가 공유를 닫았다 */
        A.toast('공유를 열지 못해 파일로 내려받습니다.');
        saveSheet(res, '공유를 열지 못해 파일로 내려받았습니다.');
      });
    }).catch(function (e) {
      console.error(e);
      A.toast('한글 파일을 만들지 못했습니다. 잠시 뒤 다시 시도해 주세요.');
    });
  }

  /* 빈 서식 주소 — 작성하지 않은 빈 한글 파일을 받을 수 있는 주소를 그대로 보낸다.
     받는 사람이 그 주소를 열어 내려받아 자기 교회 이름으로 채워 쓴다. */
  function blankUrl(id) {
    if (!BLANK[id]) return '';
    try { return new URL(BLANK[id], location.href).href; } catch (e) { return ''; }
  }
  function copyText(txt) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(txt).then(function () { return true; }, function () { return false; });
    }
    return new Promise(function (res) {
      try {
        var ta = document.createElement('textarea');
        ta.value = txt; ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.select();
        var ok = document.execCommand('copy');
        document.body.removeChild(ta); res(!!ok);
      } catch (e) { res(false); }
    });
  }
  function sendBlankLink(id) {
    var f = FORMS[id]; var url = blankUrl(id);
    if (!f || !url) { A.toast('빈 서식 주소를 찾지 못했습니다.'); return; }
    var title = f.code + ' ' + f.title + ' (빈 서식)';
    if (navigator.share) {
      navigator.share({ title: title, text: title + '\n' + url }).then(function () {
        A.toast('빈 서식 주소를 보냈습니다.');
      }).catch(function (e) {
        if (e && e.name === 'AbortError') return;
        copyText(url).then(function (ok) {
          A.toast(ok ? '주소를 복사했습니다. 붙여넣어 보내세요.' : '주소: ' + url);
        });
      });
      return;
    }
    copyText(url).then(function (ok) {
      A.toast(ok ? '주소를 복사했습니다. 붙여넣어 보내세요.' : '주소: ' + url);
    });
  }

  /* ------------------------------------------------------------ 바인딩 */
  var bound = false;
  function bind() {
    if (bound) return;
    bound = true;
    if ($('sgBranch')) $('sgBranch').addEventListener('click', function (e) {
      var t = e.target;
      var tg = t.closest ? t.closest('[data-brtoggle]') : null;
      if (tg) {
        var sec = tg.closest('.sg-bs');
        var open = !(sec && sec.classList.contains('open'));
        if (sec) sec.classList.toggle('open', open);
        tg.setAttribute('aria-expanded', open ? 'true' : 'false');
        return;
      }
      var ex = t.closest ? t.closest('[data-export]') : null;
      if (ex) { exportHwpx(ex.getAttribute('data-export')); return; }
      var sh = t.closest ? t.closest('[data-share]') : null;
      if (sh) { shareHwpx(sh.getAttribute('data-share')); return; }
      var lk = t.closest ? t.closest('[data-link]') : null;
      if (lk) { sendBlankLink(lk.getAttribute('data-link')); return; }
      var f = t.closest ? t.closest('[data-form]') : null;
      if (f) { openForm(f.getAttribute('data-form')); return; }
      var r = t.closest ? t.closest('[data-ref]') : null;
      if (r) {
        A.toast('이 공문은 「노회 공문 발급」에서 작성합니다.');
        A.switchView('notice');
        return;
      }
    });
    if ($('sgDocs')) $('sgDocs').addEventListener('click', function (e) {
      var d = e.target.closest ? e.target.closest('[data-form],[data-ref]') : null;
      if (!d) return;
      if (d.getAttribute('data-ref')) {
        A.toast('이 공문은 「노회 공문 발급」에서 작성합니다.');
        A.switchView('notice');
        return;
      }
      openForm(d.getAttribute('data-form'));
    });
    if ($('sgBack')) $('sgBack').addEventListener('click', function () {
      if (S.screen === 'doc' || S.screen === 'list') showScreen('home');
      else A.switchView('cover');
    });
    if ($('sgListBack')) $('sgListBack').addEventListener('click', function () { showScreen('home'); });
    if ($('sgDocBack')) $('sgDocBack').addEventListener('click', function () { showScreen('home'); });

    if ($('sgPages')) $('sgPages').addEventListener('click', function (e) {
      var t = e.target.closest ? e.target.closest('.sg-tap') : null;
      if (!t) return;
      openInline(t);
    });

    /* 관리자 — 서기 서식 관리 */
    if ($('sgAdmForm')) $('sgAdmForm').addEventListener('change', function () {
      ADMS.form = this.value; ADMS.q = ''; admRender();
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-satab]'), function (b) {
      b.addEventListener('click', function () { ADMS.tab = b.getAttribute('data-satab'); ADMS.q = ''; admRender(); });
    });
    document.addEventListener('input', function (e) {
      var t = e.target; if (!t || !t.getAttribute) return;
      if (t.id === 'sgAdmFind') { admFilter(t.value); return; }
      var ak = t.getAttribute('data-ak');
      if (!ak || ak === 'undo' || !t.closest) return;
      if (ak === 'label' || ak === 'default') admEditField(t, ak);
      else if (ak === 'text') admEditText(t);
    });
    document.addEventListener('click', function (e) {
      var t = e.target && e.target.closest ? e.target.closest('[data-ak="undo"]') : null;
      if (t && $('sgAdminCard') && $('sgAdminCard').contains(t)) admUndo(t);
    });
    if ($('sgAdmReset')) $('sgAdmReset').addEventListener('click', admResetForm);
    if ($('sgSyncBtn')) $('sgSyncBtn').addEventListener('click', syncNow);

    if ($('sgPdfBtn')) $('sgPdfBtn').addEventListener('click', function () { exportPages('pdf'); });
    if ($('sgJpgBtn')) $('sgJpgBtn').addEventListener('click', function () { exportPages('jpg'); });
    if ($('sgPrintBtn')) $('sgPrintBtn').addEventListener('click', doPrint);
    if ($('sgHwpxBtn')) $('sgHwpxBtn').addEventListener('click', function () { exportHwpx(); });
    if ($('sgShareBtn')) {
      $('sgShareBtn').addEventListener('click', function () { shareHwpx(); });
      $('sgShareBtn').hidden = !canShareFiles();
    }
    if ($('sgLinkBtn')) $('sgLinkBtn').addEventListener('click', function () { sendBlankLink(); });

    var rz = null;
    window.addEventListener('resize', function () {
      if (S.screen !== 'doc') return;
      if (rz) clearTimeout(rz);
      rz = setTimeout(function () { fitPages(); }, 160);
    });
  }

  function enter() {
    bind();
    if (!S.loaded) {
      A.toast('서식 불러오는 중…');
      loadForms().then(function () {
        S.branch = (DATA.branches && DATA.branches[0]) ? DATA.branches[0].id : null;
        renderHome();
        showScreen('home');
        syncInit();
      }).catch(function () { A.toast('서식을 불러오지 못했습니다.'); });
      return;
    }
    renderHome();
    showScreen('home');
    syncInit();
  }

  /* ------------------------------------------------------------ 관리자 — 서기 서식 관리
     칸 이름 · 기본값 · 문구를 서식별로 고치고 하나씩/통째로 되돌린다. 값은 이 기기에만 저장된다. */
  var ADMS = { form: null, tab: 'fields', q: '' };

  function admFormList() {
    var sel = $('sgAdmForm'); if (!sel) return;
    if (!sel.options.length) {
      var html = '';
      (DATA.branches || []).forEach(function (b) {
        html += '<optgroup label="' + esc(b.name) + '">';
        (DATA.forms || []).forEach(function (f) {
          if (f.branch === b.id) html += '<option value="' + esc(f.id) + '">' + esc(f.code + ' ' + f.title) + '</option>';
        });
        html += '</optgroup>';
      });
      sel.innerHTML = html;
    }
    if (!ADMS.form || !FORMS[ADMS.form]) ADMS.form = (DATA.forms && DATA.forms[0]) ? DATA.forms[0].id : null;
    sel.value = ADMS.form;
  }

  function admFieldsHtml(f, fo) {
    var L = admBucket('labels', f.id), D = admBucket('defaults', f.id);
    var orig = {}; (fo.fields || []).forEach(function (fd) { orig[fd.k] = fd; });
    return groupsOf(f).map(function (g) {
      var rows = g.fields.map(function (fd) {
        var o = orig[fd.k] || fd;
        var lb = L[fd.k] != null ? L[fd.k] : '';
        var dv = D[fd.k] != null ? D[fd.k] : '';
        var sq = ((fd.label || '') + ' ' + (o.label || '') + ' ' + fd.k).toLowerCase();
        return '<div class="sg-adm-row" data-sq="' + esc(sq) + '" data-k="' + esc(fd.k) + '">' +
          '<label class="sg-adm-lb"><span class="sg-adm-cap">칸 이름</span><input data-ak="label" value="' + esc(lb) + '" placeholder="' + esc(o.label || '') + '" aria-label="칸 이름 ' + esc(fd.k) + '"></label>' +
          '<label class="sg-adm-dv"><span class="sg-adm-cap">기본값</span><input data-ak="default" value="' + esc(dv) + '" placeholder="(비워 둠)" aria-label="기본값 ' + esc(fd.k) + '"></label>' +
          '<button type="button" class="mini sg-adm-undo" data-ak="undo" title="이 칸 되돌리기" aria-label="이 칸 되돌리기">↺</button>' +
        '</div>';
      }).join('');
      return '<div class="sg-adm-sec"><h3 class="fmt-h">' + esc(g.t || '입력칸') + ' <small>' + g.fields.length + '칸</small></h3>' + rows + '</div>';
    }).join('');
  }

  function pathLabel(path, pi) {
    var m = /^p(\d+)$/.exec(path);
    if (m) return (pi + 1) + '쪽 · 문단 ' + (Number(m[1]) + 1);
    var parts = path.split('.');
    var bi = Number(parts[0].slice(1)) + 1;
    var cells = [];
    for (var i = 1; i + 1 < parts.length; i += 2) {
      cells.push((cells.length ? '안쪽 ' : '') + (Number(parts[i]) + 1) + '행 ' + (Number(parts[i + 1]) + 1) + '열');
    }
    return (pi + 1) + '쪽 · 표 ' + bi + ' · ' + cells.join(' › ');
  }

  function admTextsHtml(f, fo) {
    var T = admBucket('texts', f.id);
    var out = [];
    eachText(fo, function (path, o, pi) {
      var orig = o.x == null ? '' : String(o.x);
      if (!hasStatic(orig)) return;
      var cur = T[path] != null ? T[path] : '';
      var label = pathLabel(path, pi);
      var rows = Math.min(4, Math.max(2, Math.ceil(orig.length / 30)));
      var sq = ((cur || '') + ' ' + orig + ' ' + label).toLowerCase();
      out.push('<div class="sg-adm-trow" data-sq="' + esc(sq) + '" data-path="' + esc(path) + '">' +
        '<span class="sg-adm-tl" title="' + esc(path) + '">' + esc(label) + '</span>' +
        '<textarea data-ak="text" rows="' + rows + '" placeholder="' + esc(orig) + '" aria-label="문구 ' + esc(label) + '">' + esc(cur) + '</textarea>' +
        '<button type="button" class="mini sg-adm-undo" data-ak="undo" title="이 문구 되돌리기" aria-label="이 문구 되돌리기">↺</button>' +
      '</div>');
    });
    return out.join('');
  }

  function admRender() {
    var host = $('sgAdmBody'); if (!host || !DATA) return;
    admFormList();
    var fid = ADMS.form, f = FORMS[fid], fo = FORMS_ORIG[fid];
    if (!f || !fo) { host.innerHTML = ''; return; }
    Array.prototype.forEach.call(document.querySelectorAll('[data-satab]'), function (b) {
      b.classList.toggle('on', b.getAttribute('data-satab') === ADMS.tab);
    });
    var html = '<div class="sg-adm-tools"><input id="sgAdmFind" type="search" autocomplete="off" placeholder="' +
      (ADMS.tab === 'fields' ? '칸 이름으로 찾기' : '문구로 찾기') + '" aria-label="찾기" value="' + esc(ADMS.q) + '"></div>';
    html += ADMS.tab === 'fields' ? admFieldsHtml(f, fo) : admTextsHtml(f, fo);
    host.innerHTML = html;
    if (ADMS.q) admFilter(ADMS.q);
  }

  function admFilter(q) {
    q = String(q || '').trim().toLowerCase();
    var host = $('sgAdmBody'); if (!host) return;
    Array.prototype.forEach.call(host.querySelectorAll('[data-sq]'), function (row) {
      row.hidden = !!q && row.getAttribute('data-sq').indexOf(q) < 0;
    });
    Array.prototype.forEach.call(host.querySelectorAll('.sg-adm-sec'), function (sec) {
      var vis = 0;
      Array.prototype.forEach.call(sec.querySelectorAll('[data-sq]'), function (row) { if (!row.hidden) vis++; });
      sec.hidden = !!q && vis === 0;
    });
  }

  function admAfterEdit() {
    applyAdmin();
    if (S.form && S.screen === 'doc') { S.form = FORMS[S.form.id]; buildForm(); renderPages(); }
  }

  function admEditField(inp, ak) {
    var row = inp.closest ? inp.closest('.sg-adm-row') : null;
    if (!row || !ADMS.form) return;
    var k = row.getAttribute('data-k');
    var fo = FORMS_ORIG[ADMS.form], of = null;
    (fo.fields || []).forEach(function (fd) { if (fd.k === k) of = fd; });
    var kind = ak === 'label' ? 'labels' : 'defaults';
    var v = inp.value;
    if (v === '' || (ak === 'label' && of && v === of.label)) admSet(kind, ADMS.form, k, null);
    else admSet(kind, ADMS.form, k, v);
    admAfterEdit();
  }

  function admEditText(t) {
    var row = t.closest ? t.closest('.sg-adm-trow') : null;
    if (!row || !ADMS.form) return;
    var path = row.getAttribute('data-path');
    var fo = FORMS_ORIG[ADMS.form];
    var orig = '';
    eachText(fo, function (p, o) { if (p === path) orig = o.x == null ? '' : String(o.x); });
    var v = t.value;
    if (v === '' || v === orig) admSet('texts', ADMS.form, path, null);
    else admSet('texts', ADMS.form, path, v);
    admAfterEdit();
  }

  function admUndo(btn) {
    if (!ADMS.form) return;
    var row = btn.closest('.sg-adm-row');
    if (row) {
      var k = row.getAttribute('data-k');
      admSet('labels', ADMS.form, k, null);
      admSet('defaults', ADMS.form, k, null);
      Array.prototype.forEach.call(row.querySelectorAll('input[data-ak]'), function (i) { i.value = ''; });
      admAfterEdit();
      return;
    }
    var tr = btn.closest('.sg-adm-trow');
    if (tr) {
      var path = tr.getAttribute('data-path');
      admSet('texts', ADMS.form, path, null);
      var ta = tr.querySelector('textarea[data-ak="text"]'); if (ta) ta.value = '';
      admAfterEdit();
    }
  }

  function admResetForm() {
    if (!ADMS.form) return;
    admClearForm(ADMS.form);
    admAfterEdit();
    admRender();
    A.toast('이 서식의 고친 값을 원래대로 되돌렸습니다.');
  }

  function enterAdmin() {
    bind();
    loadForms().then(function () {
      admRender();
      if (hasKey()) { if (SY.pending) push(); else pull(); }
    }).catch(function () { A.toast('서식을 불러오지 못했습니다.'); });
  }

  /* ------------------------------------------------------------ 서버(드라이브) 저장
     기존 드라이브 연결(관리자 › 드라이브 연결의 40자 키, cert.v1.key)과 같은 Apps Script 를 쓰고
     action 은 seogi-get · seogi-save 두 가지다. 키가 없으면 지금처럼 이 기기 저장만 한다. */
  var SY = { busy: false, again: false, pending: false, state: 'idle', msg: '', at: 0, timer: null };

  function syncMetaGet() { try { return JSON.parse(localStorage.getItem(SYNC_KEY) || 'null') || {}; } catch (e) { return {}; } }
  function syncMetaSet(m) { try { localStorage.setItem(SYNC_KEY, JSON.stringify(m)); } catch (e) {} }
  function hasKey() { return !!(A.apiKey && A.apiKey()); }
  function pad2n(n) { return (n < 10 ? '0' : '') + n; }
  function clockOf(ts) { var d = new Date(ts || Date.now()); return pad2n(d.getHours()) + ':' + pad2n(d.getMinutes()); }

  function docPayload() {
    var d = ensureDoc();
    return { v: 1, vals: d.vals, clears: d.clears, admin: d.admin };
  }
  function mergeEntries(dst, src, clears) {
    if (!src || typeof src !== 'object') return;
    Object.keys(src).forEach(function (id) {
      var sm = src[id]; if (!sm || typeof sm !== 'object') return;
      var dm = dst[id] = dst[id] || {};
      var cl = Number((clears || {})[id]) || 0;
      Object.keys(sm).forEach(function (k) {
        var se = sm[k]; if (!se || typeof se !== 'object') return;
        var t = Number(se.t) || 0;
        if (t < cl) return;
        var cur = dm[k];
        if (!cur || t > (Number(cur.t) || 0)) dm[k] = { v: se.v == null ? null : String(se.v), t: t };
      });
    });
  }
  /* 서버 문서를 이 기기 문서에 합친다 — 항목마다 t가 큰 쪽이 이긴다. 바뀐 게 있으면 true */
  function mergeDoc(remote) {
    if (!remote || typeof remote !== 'object') return false;
    var d = ensureDoc(), before = JSON.stringify(d);
    var rc = remote.clears || {};
    Object.keys(rc).forEach(function (id) {
      var t = Number(rc[id]) || 0;
      if (t > (Number(d.clears[id]) || 0)) d.clears[id] = t;
    });
    Object.keys(d.vals).forEach(function (id) {
      var cl = Number(d.clears[id]) || 0, m = d.vals[id] || {};
      Object.keys(m).forEach(function (k) { if ((Number(m[k].t) || 0) < cl) delete m[k]; });
    });
    mergeEntries(d.vals, remote.vals, d.clears);
    var ra = remote.admin || {};
    ['labels', 'defaults', 'texts'].forEach(function (kind) {
      var rcl = (ra.clears || {})[kind] || {};
      Object.keys(rcl).forEach(function (id) {
        var t = Number(rcl[id]) || 0;
        if (t > (Number(d.admin.clears[kind][id]) || 0)) d.admin.clears[kind][id] = t;
      });
      Object.keys(d.admin[kind]).forEach(function (id) {
        var cl = Number(d.admin.clears[kind][id]) || 0, m = d.admin[kind][id] || {};
        Object.keys(m).forEach(function (k) { if ((Number(m[k].t) || 0) < cl) delete m[k]; });
      });
      mergeEntries(d.admin[kind], ra[kind], d.admin.clears[kind]);
    });
    if (JSON.stringify(d) !== before) { docSave(); return true; }
    return false;
  }
  function applyMerged() {
    applyAdmin();
    if (S.form) {
      S.form = FORMS[S.form.id] || S.form;
      var v = loadVals(S.form.id);
      if (JSON.stringify(v) !== JSON.stringify(S.vals)) {
        S.vals = v;
        if (S.screen === 'doc') { buildForm(); renderPages(); }
      }
    }
  }

  function renderSync() {
    var el = $('sgSync'); if (!el) return;
    var t = $('sgSyncT'), btn = $('sgSyncBtn');
    var cls = 'cloud-chip sg-sync', text = '', showBtn = false, btnText = '지금 동기화';
    if (!hasKey()) {
      text = '이 기기에만 저장됩니다 — 드라이브 연결 키를 넣으면 서기·관리자가 다른 기기에서도 같은 값을 씁니다 (관리자 › 드라이브 연결)';
    } else if (SY.state === 'busy') {
      cls += ' busy'; text = SY.msg || '드라이브와 맞추는 중…'; showBtn = true;
    } else if (SY.state === 'err' || SY.state === 'off' || SY.state === 'nosrv') {
      cls += ' warn'; text = SY.msg; showBtn = true; btnText = '다시 시도';
    } else if (SY.pending) {
      cls += ' warn'; text = '이 기기에 저장됨 · 드라이브 저장을 기다리는 중…'; showBtn = true; btnText = '다시 시도';
    } else {
      cls += ' ok'; text = '드라이브에 저장됨 — 서기·관리자가 같이 씁니다' + (SY.at ? ' · ' + clockOf(SY.at) : ''); showBtn = true;
    }
    el.className = cls; el.hidden = false;
    if (t) t.textContent = text;
    if (btn) { btn.hidden = !showBtn; btn.textContent = btnText; }
  }

  function failSync(e, msg) {
    SY.busy = false;
    var s = String((e && e.message) || e || '');
    if (/unauthor/i.test(s)) { SY.state = 'err'; SY.msg = '연결 키가 맞지 않습니다 · 관리자 › 드라이브 연결에서 확인'; }
    else if (/unknown action/i.test(s)) { SY.state = 'nosrv'; SY.msg = '서버 스크립트에 서기 저장(seogi-get·seogi-save)이 아직 없습니다 — 스크립트에 추가하고 다시 배포해야 합니다. 지금은 이 기기에만 저장됩니다'; }
    else if (typeof navigator !== 'undefined' && navigator.onLine === false) { SY.state = 'off'; SY.msg = '인터넷이 없어 이 기기에만 저장됩니다 (연결되면 자동으로 올립니다)'; }
    else { SY.state = 'err'; SY.msg = msg + ' (다시 시도)'; }
    renderSync();
  }

  function syncSoon() {
    var m = syncMetaGet(); m.pending = true; syncMetaSet(m);
    SY.pending = true;
    renderSync();
    if (!hasKey()) return;
    if (SY.timer) clearTimeout(SY.timer);
    SY.timer = setTimeout(function () { SY.timer = null; push(); }, 900);
  }

  function pull() {
    if (!hasKey()) { renderSync(); return; }
    if (SY.busy) { SY.again = true; return; }
    SY.busy = true; SY.state = 'busy'; SY.msg = '드라이브에서 불러오는 중…'; renderSync();
    A.apiPost({ action: 'seogi-get' }).then(function (r) {
      if (!r || !r.ok) throw new Error((r && r.error) || '불러오지 못했습니다');
      var ch = mergeDoc(r.data);
      var m = syncMetaGet(); m.at = r.ts || Date.now(); syncMetaSet(m); SY.at = m.at;
      SY.busy = false; SY.state = 'idle'; SY.msg = '';
      if (ch) applyMerged();
      if (SY.pending) { push(); return; }
      renderSync();
    }).catch(function (e) { failSync(e, '드라이브에서 불러오지 못했습니다'); });
  }

  function push() {
    if (!hasKey()) { renderSync(); return; }
    if (SY.busy) { SY.again = true; return; }
    SY.busy = true; SY.state = 'busy'; SY.msg = '드라이브에 저장하는 중…'; renderSync();
    var payload;
    try { payload = JSON.stringify(docPayload()); } catch (e) { payload = ''; }
    A.apiPost({ action: 'seogi-save', seogi: payload, ts: Date.now() }).then(function (r) {
      if (!r || !r.ok) throw new Error((r && r.error) || '저장하지 못했습니다');
      mergeDoc(r.data);
      var m = syncMetaGet(); m.pending = false; m.at = r.ts || Date.now(); syncMetaSet(m);
      SY.pending = false; SY.busy = false; SY.state = 'idle'; SY.msg = ''; SY.at = m.at;
      applyMerged();
      renderSync();
      if (SY.again) { SY.again = false; push(); }
    }).catch(function (e) {
      var m = syncMetaGet(); m.pending = true; syncMetaSet(m);
      SY.pending = true;
      failSync(e, '드라이브에 저장하지 못했습니다 · 이 기기에는 저장됨');
    });
  }

  function syncNow() {
    if (!hasKey()) { A.toast('드라이브 연결 키를 넣으면 다른 기기와 같은 값을 씁니다.'); return; }
    if (SY.pending) push(); else pull();
  }

  function syncInit() {
    var m = syncMetaGet(); SY.pending = !!m.pending; SY.at = Number(m.at || 0);
    if (!window.__sgSyncHooked) {
      window.__sgSyncHooked = true;
      window.addEventListener('online', function () {
        if (!hasKey()) { renderSync(); return; }
        if (SY.pending) push(); else pull();
      });
      window.addEventListener('offline', function () { renderSync(); });
    }
    renderSync();
    if (hasKey()) { if (SY.pending) push(); else pull(); }
  }

  window.CertSeogi = { enter: enter, openForm: openForm, admin: enterAdmin };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { bind(); });
  else bind();
})();
