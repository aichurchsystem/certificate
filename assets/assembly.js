/* 총회 공문 수신 — 총회에서 받은 공문을 회기별로 모아 두는 자리
   (대한예수교장로회(백석) 총회 · 서울강동노회)

   화면 세 단
     1) 회기 폴더     — 제48·49·50회기 … 회기마다 문서 몇 건·최근 접수일
     2) 폴더 안 목록  — 그 회기의 수신 문서 (접수일·보낸 곳·제목·문서번호·원본 파일명)
     3) 문서 상세     — 수신 문서 정보 + 받은 원본(그림·pdf·hwp 그대로) + 문서 내용 글

   받은 파일은 이 기기의 IndexedDB에 원본 그대로 보관한다(localStorage에는 넣지 않는다 —
   사진·pdf는 한 건에 수 MB라 글자 저장소로는 감당이 안 된다). 글자를 뽑을 수 있는 파일(txt)만
   본문에 넣고, 스캔 그림·pdf·hwp는 글자를 지어 넣지 않고 원본으로 보여 준다.
   공문(notice.js)·회의록(minutes.js) 저장소와 섞이지 않는다. */
(function () {
  'use strict';

  var A = window.CertApp;
  if (!A) return;
  var $ = function (id) { return document.getElementById(id); };
  var esc = A.esc;
  var trim = function (s) { return String(s == null ? '' : s).replace(/^\s+|\s+$/g, ''); };

  var KEY = 'cert.assembly.v1';          /* 문서 목록(localStorage) */
  var DB_NAME = 'cert-assembly';          /* 원본 파일(IndexedDB) */
  var STORE = 'files';
  var DEF_SESSION = 49;                   /* 2026년 = 제49회기 */
  var YEAR_BASE = 1977;                   /* 회기 = 연도 - 1977 (2026 → 49) */

  var M = null;
  var CUR_FOLDER = 0, CUR_ID = '';
  var JUST_SAVED = '';
  var URLS = {};                          /* 파일키 → blob URL */
  var PENDING = [];                       /* 올리기 시트에 올린 File 목록 */
  var UP_YEAR = 0;                        /* 시트에서 읽어 낸 연도 */
  var UPLOAD_CTX = null;                  /* {mode:'new'|'add'} */
  var VIEW_FILES = [];                    /* 크게 보기에서 지금 보는 파일들 */

  /* ------------------------------------------------------------------ 작은 도구 */
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function dparts(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
    return m ? { y: m[1], m: m[2], d: m[3] } : null;
  }
  function fmtDate(iso) {
    var p = dparts(iso);
    return p ? (p.y + '. ' + Number(p.m) + '. ' + Number(p.d) + '.') : '';
  }
  function fmtDateLong(iso) {
    var p = dparts(iso);
    return p ? (p.y + '년 ' + Number(p.m) + '월 ' + Number(p.d) + '일') : '';
  }
  function kb(n) {
    n = Number(n) || 0;
    if (n >= 1048576) return (n / 1048576).toFixed(1) + 'MB';
    if (n >= 1024) return Math.round(n / 1024) + 'KB';
    return n + 'B';
  }
  function toast(msg) { if (A.toast) A.toast(msg); }
  function newId() { return 'a-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }

  /* ------------------------------------------------------------------ 데이터 */
  function seedData() {
    var s = window.CertAssemblySeed;
    return s ? JSON.parse(JSON.stringify(s)) : { version: 1, folders: [{ no: 48 }, { no: 49 }, { no: 50 }], items: [] };
  }

  function load() {
    if (M) return M;
    var saved = null;
    try { saved = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) {}
    if (!saved || !Array.isArray(saved.items)) {
      M = seedData();
      M.folders = M.folders || [];
      M.removedFolders = [];
      migrate();
      save();
      return M;
    }
    M = saved;
    M.items = M.items || [];
    M.folders = M.folders || [];
    M.removedFolders = M.removedFolders || [];
    /* 기본 회기 폴더는 더한다 — 지운 폴더는 다시 살아나지 않는다 */
    seedData().folders.forEach(function (f) {
      if (M.removedFolders.indexOf(f.no) > -1) return;
      var hit = false;
      for (var i = 0; i < M.folders.length; i++) if (Number(M.folders[i].no) === Number(f.no)) { hit = true; break; }
      if (!hit) M.folders.push({ no: f.no, name: '제' + f.no + '회기' });
    });
    migrate();
    mergeSeed();          /* 이 기기에 이미 저장본이 있어도, 아직 없는 시드 문서는 곁들인다 */
    return M;
  }

  /* 앱에 함께 실려 오는 시드 문서(assets/assembly-seed.js)를 아직 없는 것만 더한다.
     - 같은 id 가 이미 있으면 사용자가 고쳤을 수 있으니 건드리지 않는다.
     - 사용자가 지운 문서(M.removedSeed)·파일(M.removedFiles)은 다시 살아나지 않는다. */
  function seedItems() {
    var s = seedData();
    return (s && s.items) || [];
  }
  function mergeSeed() {
    if (!M) return false;
    M.removedSeed = M.removedSeed || [];
    M.removedFiles = M.removedFiles || [];
    var added = false;
    seedItems().forEach(function (s) {
      if (!s || !s.id) return;
      if (M.removedSeed.indexOf(s.id) > -1) return;
      if (itemById(s.id)) return;
      var copy = JSON.parse(JSON.stringify(s));
      copy.files = (copy.files || []).filter(function (f) {
        return M.removedFiles.indexOf(String((f && (f.src || f.key)) || '')) < 0;
      });
      M.items.push(copy);
      added = true;
    });
    if (added) syncFolders();
    return added;
  }

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(M)); } catch (e) {}
    /* 목록은 늘 저장한다 — 원본 파일은 IndexedDB에 이미 들어가 있다 */
  }

  function migrate() {
    M.removedFolders = M.removedFolders || [];
    M.removedSeed = M.removedSeed || [];
    M.removedFiles = M.removedFiles || [];
    M.items.forEach(function (it) {
      if (!it.files) it.files = [];
      if (!it.session) it.session = DEF_SESSION;
      it.sessionName = it.sessionName || ('제' + it.session + '회기');
      if (!it.year) it.year = Number(String(it.received || '').slice(0, 4)) || 0;
      if (!it.received) it.received = String(A.todayISO ? A.todayISO() : '').slice(0, 10);
      if (!it.title) it.title = '총회 공문';
      if (it.bodyText == null) it.bodyText = '';
    });
    syncFolders();
  }

  function syncFolders() {
    var have = {};
    M.folders.forEach(function (f) { have[f.no] = 1; });
    M.items.forEach(function (it) {
      if (!have[it.session]) { have[it.session] = 1; M.folders.push({ no: it.session, name: '제' + it.session + '회기' }); }
    });
    M.folders = M.folders.filter(function (f) { return f && f.no != null; });
    M.folders.forEach(function (f) { f.name = f.name || ('제' + f.no + '회기'); });
    M.folders.sort(function (a, b) { return a.no - b.no; });
    save();
  }

  function folderOf(no) {
    for (var i = 0; i < M.folders.length; i++) if (Number(M.folders[i].no) === Number(no)) return M.folders[i];
    return { no: Number(no), name: '제' + no + '회기' };
  }
  function itemsOf(no) {
    return M.items.filter(function (it) { return Number(it.session) === Number(no); })
      .sort(function (a, b) {
        if (a.received !== b.received) return a.received < b.received ? 1 : -1;
        return String(a.createdAt || '') < String(b.createdAt || '') ? 1 : -1;
      });
  }
  function itemById(id) {
    for (var i = 0; i < M.items.length; i++) if (M.items[i].id === id) return M.items[i];
    return null;
  }

  /* ------------------------------------------------------------------ 원본 파일 보관(IndexedDB) */
  function idb() {
    return new Promise(function (res, rej) {
      if (!window.indexedDB) { rej(new Error('no-indexeddb')); return; }
      var r = indexedDB.open(DB_NAME, 1);
      r.onupgradeneeded = function () {
        var d = r.result;
        if (!d.objectStoreNames.contains(STORE)) d.createObjectStore(STORE, { keyPath: 'key' });
      };
      r.onsuccess = function () { res(r.result); };
      r.onerror = function () { rej(r.error || new Error('idb-open')); };
    });
  }
  function idbPut(rec) {
    return idb().then(function (d) {
      return new Promise(function (res, rej) {
        var t = d.transaction(STORE, 'readwrite');
        t.objectStore(STORE).put(rec);
        t.oncomplete = function () { res(rec); };
        t.onerror = function () { rej(t.error || new Error('idb-put')); };
        t.onabort = function () { rej(t.error || new Error('idb-abort')); };
      });
    });
  }
  function idbGet(key) {
    return idb().then(function (d) {
      return new Promise(function (res, rej) {
        var t = d.transaction(STORE, 'readonly');
        var q = t.objectStore(STORE).get(key);
        q.onsuccess = function () { res(q.result || null); };
        q.onerror = function () { rej(q.error); };
      });
    }).catch(function () { return null; });
  }
  function idbDel(key) {
    return idb().then(function (d) {
      return new Promise(function (res) {
        var t = d.transaction(STORE, 'readwrite');
        t.objectStore(STORE).delete(key);
        t.oncomplete = res; t.onerror = res; t.onabort = res;
      });
    }).catch(function () {});
  }

  function kindOf(f) {
    var n = String(f.name || '').toLowerCase();
    var t = String(f.type || '');
    if (/^image\//.test(t) || /\.(jpe?g|png|gif|webp|bmp)$/.test(n)) return 'image';
    if (/pdf$/.test(n) || t === 'application/pdf') return 'pdf';
    if (/\.(hwp|hwpx)$/.test(n)) return 'hwp';
    if (/\.(txt|md|csv)$/.test(n) || /^text\//.test(t)) return 'txt';
    return 'other';
  }

  /* 큰 그림은 화면에 띄우기 좋은 크기로 한 장 더 만든다(원본은 그대로 둔다) */
  function shrinkImage(file, maxSide) {
    return new Promise(function (res) {
      var img = new Image();
      var u = URL.createObjectURL(file);
      img.onload = function () {
        try {
          var w = img.naturalWidth, h = img.naturalHeight, k = Math.min(1, maxSide / Math.max(w, h));
          var cv = document.createElement('canvas');
          cv.width = Math.round(w * k); cv.height = Math.round(h * k);
          cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
          cv.toBlob(function (b) { URL.revokeObjectURL(u); res(b || null); }, 'image/jpeg', 0.82);
        } catch (e) { URL.revokeObjectURL(u); res(null); }
      };
      img.onerror = function () { URL.revokeObjectURL(u); res(null); };
      img.src = u;
    });
  }

  /* 파일 한 개를 기기에 보관한다.
     - 원본을 그대로 넣는다.
     - 기기 저장 공간이 모자라면(quota) 그림만 줄인 사본으로 한 번 더 시도하고, 그 사실을 알린다. */
  function putBlob(f, page) {
    /* 브라우저가 저장 공간을 비우지 않게 한 번 요청해 둔다 */
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) {}
    var key = 'f-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
    var kind = kindOf(f);
    var rec = { key: key, name: f.name, mime: f.type || '', size: f.size || 0, page: page || 1, blob: f, at: new Date().toISOString() };
    return idbPut(rec).then(function () {
      return { key: key, name: f.name, kind: kind, mime: f.type || '', size: f.size || 0, page: page || 1 };
    }).catch(function () {
      if (kind !== 'image') return null;
      return shrinkImage(f, 1800).then(function (small) {
        if (!small) return null;
        rec.blob = small; rec.size = small.size; rec.shrunk = true;
        return idbPut(rec).then(function () {
          return { key: key, name: f.name, kind: kind, mime: 'image/jpeg', size: small.size, page: page || 1, shrunk: true };
        });
      }).catch(function () { return null; });
    });
  }

  /* 파일 하나를 가리키는 이름 — 기기에 올린 파일은 key, 앱에 실려 온 파일은 src */
  function fidOf(f) { return f ? String(f.src || f.key || '') : ''; }
  function fileById(it, id) {
    var fs = (it && it.files) || [];
    for (var i = 0; i < fs.length; i++) if (fidOf(fs[i]) === String(id)) return fs[i];
    return null;
  }
  /* 그림·pdf 주소 — src 가 있으면 그 주소를 그대로 쓰고 IndexedDB 는 건드리지 않는다 */
  function urlOfFile(f) {
    if (!f) return Promise.resolve('');
    if (f.src) return Promise.resolve(String(f.src));
    return urlOf(f.key);
  }

  function urlOf(key) {
    if (URLS[key]) return Promise.resolve(URLS[key]);
    return idbGet(key).then(function (rec) {
      if (!rec || !rec.blob) return '';
      var u = URL.createObjectURL(rec.blob);
      URLS[key] = u;
      return u;
    }).catch(function () { return ''; });
  }
  function dropUrl(key) {
    if (URLS[key]) { try { URL.revokeObjectURL(URLS[key]); } catch (e) {} delete URLS[key]; }
  }

  /* ------------------------------------------------------------------ 본문 글 (회의록 본문과 같은 결) */
  var HEADS = ['문서 내용', '붙임', '내용', '참고', '수신', '제목'];
  function bodyRender(txt) {
    if (trim(txt) === '') return '';
    return String(txt).split('\n').map(function (ln) {
      var t = trim(ln);
      var cls = HEADS.indexOf(t) > -1 ? ' class="mn-bh"' : '';
      return '<div' + cls + '>' + (t ? esc(ln).replace(/\u3000/g, ' ') : '') + '</div>';
    }).join('');
  }
  function readEditable(el) {
    var h = String(el.innerHTML || '');
    h = h.replace(/<br\s*\/?>/gi, '\n');
    h = h.replace(/<(div|p|li|h[1-6])(\s[^>]*)?>/gi, '\n');
    h = h.replace(/<\/(div|p|li|h[1-6])>/gi, '');
    h = h.replace(/<[^>]*>/g, '');
    h = h.replace(/\u00a0/g, ' ');
    h = h.replace(/^\n+/, '');
    return h.replace(/\n+$/, '');
  }

  /* ------------------------------------------------------------------ 화면 1 · 회기 폴더 */
  function renderFolders() {
    load();
    var box = $('asFolders');
    if (!box) return;
    var total = M.items.length;
    if ($('asTotal')) $('asTotal').textContent = '수신 문서 ' + total + '건 · 회기 폴더 ' + M.folders.length + '개';
    if ($('asEmptyNote')) $('asEmptyNote').hidden = total > 0;

    if (!M.folders.length) {
      box.innerHTML = '<p class="mn-empty2">아직 회기 폴더가 없습니다. 위의 <b>회기 폴더 추가</b>로 회기를 만들어 주세요.</p>';
      return;
    }
    box.innerHTML = M.folders.map(function (f) {
      var its = itemsOf(f.no);
      var last = its.length ? its[0].received : '';
      return '<button type="button" class="mn-folder" data-folder="' + f.no + '">' +
        '<span class="mn-folder-tab"><b>' + f.no + '</b><i>회기</i></span>' +
        '<span class="mn-folder-body">' +
          '<b class="mn-folder-name">' + esc(f.name || ('제' + f.no + '회기')) + '</b>' +
          '<span class="mn-folder-meta">' +
            '<em class="mn-folder-cnt">' + (its.length ? ('문서 ' + its.length + '건') : '문서 없음') + '</em>' +
            (last ? '<span class="mn-dot">·</span><small>최근 ' + fmtDate(last) + '</small>' : '') +
          '</span>' +
          (its.length ? '<small class="mn-folder-last">' + esc(its[0].title) + '</small>' : '<small class="mn-folder-last">받은 공문을 올리면 여기에 쌓입니다</small>') +
        '</span>' +
        '<svg class="mn-folder-go" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h13M13 6.5 18.5 12 13 17.5"/></svg>' +
      '</button>';
    }).join('');
  }

  /* ------------------------------------------------------------------ 화면 2 · 폴더 안 */
  function renderFolder(no) {
    load();
    CUR_FOLDER = Number(no) || CUR_FOLDER;
    var f = folderOf(CUR_FOLDER);
    var its = itemsOf(CUR_FOLDER);
    if ($('asfTitle')) $('asfTitle').textContent = f.name || ('제' + CUR_FOLDER + '회기');
    if ($('asfSub')) {
      var last = its.length ? its[0].received : '';
      var years = {};
      its.forEach(function (it) { if (it.year) years[it.year] = 1; });
      var yl = Object.keys(years).sort();
      $('asfSub').textContent = '수신 문서 ' + its.length + '건' +
        (yl.length ? ' · ' + yl.join('·') + '년' : '') + (last ? ' · 최근 접수 ' + fmtDate(last) : '');
    }
    var box = $('asfList');
    if (!box) return;
    if (!its.length) {
      box.innerHTML = '<p class="mn-empty2">이 회기에는 아직 받은 공문이 없습니다.<br><b>「파일 올리기」</b>로 받은 파일(jpg·pdf·hwp)을 그대로 올려 주세요.</p>';
      return;
    }
    var rows = its.slice();
    if (JUST_SAVED) {
      for (var i = 0; i < rows.length; i++) {
        if (rows[i].id === JUST_SAVED) { var one = rows.splice(i, 1)[0]; rows.unshift(one); break; }
      }
    }
    box.innerHTML = rows.map(function (it) {
      var cls = 'mn-row' + (it.id === JUST_SAVED ? ' mn-row-new' : '');
      var fname = it.files && it.files.length ? it.files[0].name + (it.files.length > 1 ? (' 외 ' + (it.files.length - 1) + '장') : '') : '원본 없음';
      return '<button type="button" class="' + cls + '" data-id="' + esc(it.id) + '">' +
        '<span class="asm-date">' + esc(fmtDate(it.received)) + '</span>' +
        '<span class="mn-rowmain">' +
          '<b class="mn-rowtitle">' + esc(it.title) + '</b>' +
          '<span class="mn-rowmeta">' + esc(it.from || '보낸 곳 없음') +
            (it.docNo ? '<span class="mn-dot"> · </span>' + esc(it.docNo) : '') +
            (it.issued ? '<span class="mn-dot"> · </span>시행 ' + esc(fmtDate(it.issued)) : '') + '</span>' +
          '<span class="mn-rowsrc">' + esc(fname) + '</span>' +
        '</span>' +
        '<span class="mn-rowgo">›</span>' +
      '</button>';
    }).join('');
    JUST_SAVED = '';
  }

  /* ------------------------------------------------------------------ 화면 3 · 문서 상세 */
  function openDoc(id) {
    load();
    var it = itemById(id);
    if (!it) return;
    CUR_ID = id;
    CUR_FOLDER = Number(it.session);
    renderDoc(it);
    A.switchView('asm-doc');
  }

  function renderDoc(it) {
    if ($('asdFolderName')) $('asdFolderName').textContent = it.sessionName || ('제' + it.session + '회기');
    if ($('asdRecv')) $('asdRecv').value = it.received || '';
    if ($('asdIssued')) $('asdIssued').value = it.issued || '';
    if ($('asdYear')) $('asdYear').value = it.year || '';
    if ($('asdFrom')) $('asdFrom').value = it.from || '';
    if ($('asdTitle')) $('asdTitle').value = it.title || '';
    if ($('asdNo')) $('asdNo').value = it.docNo || '';

    var sel = $('asdSession');
    if (sel) {
      sel.innerHTML = M.folders.map(function (f) {
        return '<option value="' + f.no + '"' + (Number(f.no) === Number(it.session) ? ' selected' : '') + '>' +
          esc(f.name || ('제' + f.no + '회기')) + '</option>';
      }).join('');
    }

    renderFiles(it);

    var bbody = $('asdBody');
    if (bbody) {
      bbody.innerHTML = '<div class="mn-plain mn-bodytext" contenteditable="true" spellcheck="false" data-k="body"' +
        ' data-ph="받은 공문의 내용을 여기에 적거나, 파일에서 뽑은 글을 붙여 넣으세요.">' +
        bodyRender(it.bodyText) + '</div>';
    }
    if ($('asdBodyNote')) {
      var hasTxt = (it.files || []).some(function (f) { return f.kind === 'txt'; });
      $('asdBodyNote').textContent = trim(it.bodyText)
        ? '문서 내용입니다 · 눌러서 고치고 저장을 누르면 이 기기에 남습니다'
        : (hasTxt ? '올린 글 파일에서 뽑은 내용입니다 · 눌러서 고칠 수 있습니다'
          : '원본에서 글자를 뽑지 않았습니다 · 그림·원본으로 보고, 필요하면 여기에 옮겨 적으세요');
    }

    var host = $('asdForm');
    if (host) {
      if (it.form && window.CertMinutes && window.CertMinutes.renderTable) {
        host.innerHTML = window.CertMinutes.renderTable(it.form, 'at');
      } else {
        host.innerHTML = '';
      }
    }
    if ($('asdPaperCard')) $('asdPaperCard').hidden = !it.form;
  }

  /* 받은 원본 — 그림은 그 자리에서, pdf는 그 자리에서, hwp는 원본 열기 */
  function renderFiles(it) {
    var box = $('asdFiles');
    if (!box) return;
    var fs = (it.files || []).slice().sort(function (a, b) { return (a.page || 1) - (b.page || 1); });
    if (!fs.length) {
      box.innerHTML = '<p class="hint asm-nofile">아직 받은 원본 파일이 없습니다. <b>파일 더 넣기</b>로 받은 jpg·pdf·hwp를 그대로 올리면 여기에서 바로 볼 수 있습니다.</p>';
      return;
    }
    box.innerHTML = fs.map(function (f, i) {
      var id = fidOf(f);
      var meta = '<small>' + esc((f.kind || '').toUpperCase() || 'FILE') + ' · ' + kb(f.size) +
        (fs.length > 1 ? ' · ' + (f.page || i + 1) + '쪽' : '') +
        (f.shrunk ? ' · 줄인 사본' : '') + '</small>';
      var body;
      if (f.kind === 'image') {
        body = '<button type="button" class="asm-shot" data-i2="' + i + '"><img alt="' + esc(f.name) + '" data-img="' + esc(id) + '"></button>';
      } else if (f.kind === 'pdf') {
        body = '<div class="asm-other"><span class="asm-ico">PDF</span>' +
          '<div class="asm-othertxt"><b>PDF 원본을 그대로 보관했습니다</b>' +
          '<small>「원본 열기」를 누르면 이 기기에 있는 그 파일을 엽니다</small></div></div>' +
          '<div class="asm-pdf"><p class="asm-pdfcap">PDF 미리보기 · 보이지 않으면 「원본 열기」로 여세요</p>' +
            '<div class="asm-pdfbody"><div class="asm-pdfph" data-pdf="' + esc(id) + '">PDF를 불러오는 중…</div></div></div>';
      } else {
        body = '<div class="asm-other"><span class="asm-ico">' + (f.kind === 'hwp' ? 'HWP' : 'FILE') + '</span>' +
          '<div class="asm-othertxt"><b>' + (f.kind === 'hwp' ? '한글 문서 원본을 그대로 보관했습니다' : '원본 파일을 그대로 보관했습니다') + '</b>' +
          '<small>「원본 열기」를 누르면 이 기기에 있는 그 파일을 엽니다</small></div></div>';
      }
      return '<div class="asm-file">' +
        '<div class="asm-fcap"><b>' + esc(f.name) + '</b>' + meta + '</div>' +
        body +
        '<div class="asm-facts">' +
          '<button type="button" class="mini" data-open="' + esc(id) + '">원본 열기</button>' +
          '<button type="button" class="mini del" data-drop="' + esc(id) + '">빼기</button>' +
        '</div>' +
      '</div>';
    }).join('');

    /* 그림·pdf 실제로 채우기 */
    fs.forEach(function (f) {
      var id = fidOf(f);
      if (f.kind === 'image') {
        urlOfFile(f).then(function (u) {
          if (!u) return;
          var img = box.querySelector('img[data-img="' + id + '"]');
          if (img) img.src = u;
        });
      } else if (f.kind === 'pdf') {
        urlOfFile(f).then(function (u) {
          if (!u) return;
          var ph = box.querySelector('[data-pdf="' + id + '"]');
          if (!ph) return;
          var fr = document.createElement('iframe');
          fr.className = 'asm-pdframe'; fr.src = u; fr.title = f.name;
          ph.parentNode.replaceChild(fr, ph);
        });
      }
    });
    box.setAttribute('data-len', fs.length);
    VIEW_FILES = fs;
  }

  function saveDoc() {
    var it = itemById(CUR_ID);
    if (!it) return;
    var recv = $('asdRecv') ? $('asdRecv').value : '';
    if (!recv) { toast('접수일을 넣어 주세요.'); return; }
    if (!trim($('asdTitle').value)) { toast('제목을 넣어 주세요.'); return; }

    it.session = Number($('asdSession').value) || it.session;
    it.sessionName = folderOf(it.session).name;
    it.received = recv;
    it.issued = $('asdIssued') ? $('asdIssued').value : '';
    it.year = Number($('asdYear').value) || Number(recv.slice(0, 4)) || 0;
    it.from = trim($('asdFrom').value);
    it.title = trim($('asdTitle').value);
    it.docNo = trim($('asdNo').value);

    var bbody = $('asdBody');
    if (bbody) {
      var bel = bbody.querySelector('[data-k="body"]');
      if (bel) it.bodyText = readEditable(bel);
    }
    if (it.form && window.CertMinutes && window.CertMinutes.collectTable && $('asdForm')) {
      window.CertMinutes.collectTable($('asdForm'), it.form, 'at');
    }

    it.updatedAt = new Date().toISOString();
    syncFolders();
    save();
    JUST_SAVED = it.id;
    CUR_FOLDER = Number(it.session);
    toast('저장했습니다.');
    A.switchView('asm-folder');
  }

  function delDoc() {
    var it = itemById(CUR_ID);
    if (!it) return;
    var n = (it.files || []).length;
    if (!window.confirm('이 수신 문서를 지울까요?\n' + (it.docNo ? it.docNo + ' · ' : '') + it.title +
      '\n(올린 원본 파일 ' + n + '개도 이 기기에서 함께 지워집니다)')) return;
    (it.files || []).forEach(function (f) {
      if (f.src) { if (M.removedFiles.indexOf(String(f.src)) < 0) M.removedFiles.push(String(f.src)); return; }
      idbDel(f.key); dropUrl(f.key);
    });
    /* 앱에 실려 온 시드 문서는 지운 사실을 남겨 두어야 다음에 되살아나지 않는다 */
    var fromSeed = it.seed || seedItems().some(function (s) { return s && s.id === it.id; });
    if (fromSeed && M.removedSeed.indexOf(it.id) < 0) M.removedSeed.push(it.id);
    M.items = M.items.filter(function (x) { return x.id !== it.id; });
    save(); syncFolders();
    toast('지웠습니다.');
    A.switchView('asm-folder');
  }

  /* ------------------------------------------------------------------ 회기 폴더 */
  function addFolder() {
    load();
    var v = window.prompt('새 회기 폴더의 회기 번호를 넣으세요.\n예) 51  →  제51회기',
      String(M.folders.length ? M.folders[M.folders.length - 1].no + 1 : 51));
    if (v == null) return;
    var n = parseInt(String(v).replace(/[^0-9]/g, ''), 10);
    if (!n) { toast('회기 번호를 숫자로 넣어 주세요.'); return; }
    if (M.folders.some(function (f) { return Number(f.no) === n; })) { toast('제' + n + '회기 폴더가 이미 있습니다.'); return; }
    M.folders.push({ no: n, name: '제' + n + '회기' });
    var idx = M.removedFolders.indexOf(n);
    if (idx > -1) M.removedFolders.splice(idx, 1);
    syncFolders(); save(); renderFolders();
    toast('제' + n + '회기 폴더를 만들었습니다.');
  }

  function delFolder() {
    load();
    var its = itemsOf(CUR_FOLDER);
    if (its.length) { toast('문서가 ' + its.length + '건 있어 폴더를 지울 수 없습니다. 문서를 먼저 옮기거나 지워 주세요.'); return; }
    if (!window.confirm(('제' + CUR_FOLDER + '회기') + ' 폴더를 지울까요?\n비어 있는 폴더입니다.')) return;
    M.folders = M.folders.filter(function (f) { return Number(f.no) !== Number(CUR_FOLDER); });
    if (M.removedFolders.indexOf(Number(CUR_FOLDER)) < 0) M.removedFolders.push(Number(CUR_FOLDER));
    save();
    toast('폴더를 지웠습니다.');
    renderFolders();
    A.switchView('asm');
  }

  /* ------------------------------------------------------------------ 새 문서 */
  function newDoc(sessionNo) {
    load();
    var no = Number(sessionNo || CUR_FOLDER || DEF_SESSION);
    var today = A.todayISO();
    var it = {
      id: newId(), session: no, sessionName: folderOf(no).name,
      year: Number(String(today).slice(0, 4)) || 0,
      received: today, issued: '', from: '', title: folderOf(no).name + ' 총회 공문', docNo: '',
      files: [], bodyText: '', form: null, createdAt: new Date().toISOString()
    };
    M.items.push(it);
    syncFolders(); save();
    CUR_FOLDER = no;
    openDoc(it.id);
    toast('새 문서를 열었습니다. 회기·접수일을 확인하고 저장을 누르세요.');
  }

  /* ------------------------------------------------------------------ 파일 올리기 */
  function pickFiles(mode) {
    UPLOAD_CTX = { mode: mode || 'new' };
    var inp = mode === 'add' ? $('asdFile') : $('asFile');
    if (!inp) return;
    inp.value = '';
    inp.click();
  }

  function onFiles(e) {
    var arr = Array.prototype.slice.call((e.target.files) || []);
    if (!arr.length) return;
    /* 쪽 순서 — 파일명의 숫자를 사람이 보는 순서대로(1, 2, 10) */
    arr.sort(function (a, b) { return String(a.name).localeCompare(String(b.name), 'ko', { numeric: true }); });
    if (UPLOAD_CTX && UPLOAD_CTX.mode === 'add') { addPages(arr); return; }
    /* 연도 — 파일명에서 먼저 읽고, 없으면 글 파일(txt) 속 날짜에서 읽는다 */
    var y = yearIn(arr[0].name);
    var tf = arr.filter(function (f) { return kindOf(f) === 'txt'; })[0];
    if (!y && tf) {
      tf.text().then(function (t) { openUploadSheet(arr, y || yearIn(t)); }).catch(function () { openUploadSheet(arr, y); });
      return;
    }
    openUploadSheet(arr, y);
  }

  function nameTitle(name) {
    var t = String(name || '').replace(/\.[^.]+$/, '');
    /* 쪽 번호는 구분자 뒤에 붙은 것만 뗀다 — 이름 속 숫자(268806)는 건드리지 않는다 */
    t = t.replace(/[(_\-\s]+(?:p|page|쪽)?\s*\d{1,3}\)?$/i, '');
    t = t.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
    return t || '총회 공문';
  }
  function yearIn(name) {
    var m = /(19|20)\d{2}/.exec(String(name || ''));
    return m ? Number(m[0]) : 0;
  }

  function openUploadSheet(files, yearFound) {
    load();
    PENDING = files;
    var y = Number(yearFound || 0) || yearIn(files[0].name);
    UP_YEAR = y;
    var recv = String(A.todayISO()).slice(0, 10);
    /* 회기 — 연도를 읽었으면 그 해의 회기, 못 읽었으면 지금 열어 둔 회기 */
    var guess = y ? (y - YEAR_BASE) : (CUR_FOLDER || DEF_SESSION);
    if (guess < 1) guess = DEF_SESSION;

    if ($('asUpFiles')) {
      $('asUpFiles').innerHTML = files.map(function (f, i) {
        var k = kindOf(f);
        return '<div class="asm-uprow"><span class="asm-ico">' +
          (k === 'image' ? 'IMG' : k === 'pdf' ? 'PDF' : k === 'hwp' ? 'HWP' : k === 'txt' ? 'TXT' : 'FILE') +
          '</span><div><b>' + esc(f.name) + '</b><small>' + kb(f.size) + (files.length > 1 ? ' · ' + (i + 1) + '쪽' : '') + '</small></div></div>';
      }).join('');
    }
    var sel = $('asUpSession');
    if (sel) {
      /* 기본 폴더 + (읽어 낸 회기가 아직 없으면) 그 회기 — 고르면 그 회기 폴더가 새로 생긴다 */
      var nos = M.folders.map(function (f) { return Number(f.no); });
      if (nos.indexOf(Number(guess)) < 0) nos.push(Number(guess));
      nos.sort(function (a, b) { return a - b; });
      sel.innerHTML = nos.map(function (n) {
        return '<option value="' + n + '"' + (n === Number(guess) ? ' selected' : '') + '>제' + n + '회기' +
          (M.folders.some(function (f) { return Number(f.no) === n; }) ? '' : ' (새 폴더)') + '</option>';
      }).join('');
    }
    if ($('asUpRecv')) $('asUpRecv').value = recv;
    if ($('asUpFrom')) $('asUpFrom').value = '';
    if ($('asUpTitle')) $('asUpTitle').value = nameTitle(files[0].name);
    if ($('asUpYearHint')) {
      var hasFolder = M.folders.some(function (f) { return Number(f.no) === Number(guess); });
      $('asUpYearHint').innerHTML = y
        ? ('파일명이나 문서 안에서 <b>' + y + '년</b>을 읽었습니다 · ' + y + '년은 <b>제' + (y - YEAR_BASE) + '회기</b>입니다.' +
           (hasFolder ? ' 다르면 위에서 고르세요.' : ' 제' + (y - YEAR_BASE) + '회기 폴더를 새로 만들어 넣습니다.'))
        : ('파일명이나 문서 안에서 연도를 읽지 못했습니다 · 회기는 위에서 고른 폴더, 연도는 <b>접수일의 해</b>로 넣습니다. 접수일을 고쳐 주세요.');
    }
    var go = $('asUpGo');
    if (go) { go.disabled = false; go.textContent = '이대로 넣기'; }
    $('asUploadModal').hidden = false;
  }

  function closeUploadSheet() {
    $('asUploadModal').hidden = true;
    PENDING = [];
  }

  function commitUpload() {
    if (!PENDING.length) return;
    var files = PENDING.slice();
    var session = Number($('asUpSession').value) || DEF_SESSION;
    var recv = ($('asUpRecv').value || String(A.todayISO()).slice(0, 10));
    var year = UP_YEAR || Number(recv.slice(0, 4)) || 0;
    var from = trim($('asUpFrom').value);
    var title = trim($('asUpTitle').value) || nameTitle(files[0].name);
    var go = $('asUpGo');
    if (go) { go.disabled = true; go.textContent = '넣는 중…'; }

    var recs = [], texts = [], shrunk = false;
    var chain = Promise.resolve();
    files.forEach(function (f, i) {
      chain = chain.then(function () {
        return putBlob(f, i + 1).then(function (r) {
          if (!r) return;
          if (r.shrunk) shrunk = true;
          recs.push(r);
          if (r.kind === 'txt') {
            return f.text().then(function (t) { if (trim(t)) texts.push(t); }).catch(function () {});
          }
        });
      });
    });
    chain.then(function () {
      if (!recs.length) {
        toast('파일을 이 기기에 보관하지 못했습니다. 저장 공간을 확인한 뒤 다시 시도해 주세요.');
        if (go) { go.disabled = false; go.textContent = '이대로 넣기'; }
        return;
      }
      var it = {
        id: newId(), session: session, sessionName: folderOf(session).name, year: year,
        received: recv, issued: '', from: from, title: title, docNo: '',
        files: recs, bodyText: texts.join('\n\n'), form: null, createdAt: new Date().toISOString()
      };
      M.items.push(it);
      syncFolders(); save();
      JUST_SAVED = it.id; CUR_FOLDER = session;
      closeUploadSheet();
      openDoc(it.id);
      toast(shrunk
        ? '올렸습니다. 기기 저장 공간이 모자라 큰 그림은 줄인 사본으로 보관했습니다.'
        : ('올렸습니다. 원본 그대로 보관했습니다.' + (recs.length > 1 ? ' (' + recs.length + '쪽을 한 문서로 묶었습니다)' : '')));
    });
  }

  function addPages(files) {
    var it = itemById(CUR_ID);
    if (!it) return;
    var base = (it.files || []).reduce(function (m, f) { return Math.max(m, f.page || 0); }, 0);
    var recs = [], texts = [], shrunk = false;
    var chain = Promise.resolve();
    files.forEach(function (f, i) {
      chain = chain.then(function () {
        return putBlob(f, base + i + 1).then(function (r) {
          if (!r) return;
          if (r.shrunk) shrunk = true;
          recs.push(r);
          if (r.kind === 'txt') return f.text().then(function (t) { if (trim(t)) texts.push(t); }).catch(function () {});
        });
      });
    });
    chain.then(function () {
      if (!recs.length) { toast('파일을 보관하지 못했습니다.'); return; }
      it.files = (it.files || []).concat(recs);
      if (texts.length) it.bodyText = trim(it.bodyText) ? (it.bodyText + '\n\n' + texts.join('\n\n')) : texts.join('\n\n');
      it.updatedAt = new Date().toISOString();
      save();
      renderDoc(it);
      toast(shrunk ? '파일을 더 넣었습니다. 큰 그림은 줄인 사본으로 보관했습니다.'
        : ('파일 ' + recs.length + '개를 더 넣었습니다. 저장을 눌러 확정하세요.'));
    });
  }

  /* ------------------------------------------------------------------ 그림 크게 보기 */
  function openViewer(id) {
    var fs = VIEW_FILES.map(function (f) { return f; });
    var f = null;
    for (var i = 0; i < fs.length; i++) if (fidOf(fs[i]) === String(id)) { f = fs[i]; break; }
    if (!f) return;
    if (f.kind !== 'image') { openRaw(id); return; }
    urlOfFile(f).then(function (u) {
      if (!u) return;
      $('asViewerImg').src = u;
      $('asViewerImg').classList.remove('zoom');
      $('asViewerName').textContent = f.name;
      $('asViewerIdx').textContent = (f.page || '') + (fs.length > 1 ? ' / ' + fs.length + '쪽' : '');
      $('asViewerOpen').href = u;
      $('asViewer').hidden = false;
    });
  }
  function openRaw(id) {
    var f = fileById(itemById(CUR_ID), id);
    (f ? urlOfFile(f) : urlOf(id)).then(function (u) {
      if (!u) { toast('파일을 찾지 못했습니다.'); return; }
      var w = window.open(u, '_blank');
      if (!w) {
        var a = document.createElement('a');
        a.href = u; a.download = ''; a.target = '_blank';
        document.body.appendChild(a); a.click(); a.remove();
      }
    });
  }

  /* ------------------------------------------------------------------ 연결 */
  function bind() {
    if (!$('view-asm')) return;

    if ($('asFolders')) {
      $('asFolders').addEventListener('click', function (e) {
        var b = e.target.closest ? e.target.closest('[data-folder]') : null;
        if (!b) return;
        CUR_FOLDER = Number(b.getAttribute('data-folder'));
        renderFolder(CUR_FOLDER);
        A.switchView('asm-folder');
      });
    }
    if ($('asfList')) {
      $('asfList').addEventListener('click', function (e) {
        var b = e.target.closest ? e.target.closest('[data-id]') : null;
        if (!b) return;
        openDoc(b.getAttribute('data-id'));
      });
    }

    if ($('asBackCover')) $('asBackCover').addEventListener('click', function () { A.switchView('cover'); });
    if ($('asfBack')) $('asfBack').addEventListener('click', function () { renderFolders(); A.switchView('asm'); });
    if ($('asdBack')) $('asdBack').addEventListener('click', function () { A.switchView('asm-folder'); });

    if ($('asAddFolder')) $('asAddFolder').addEventListener('click', addFolder);
    if ($('asfDelFolder')) $('asfDelFolder').addEventListener('click', delFolder);
    if ($('asUpload')) $('asUpload').addEventListener('click', function () { pickFiles('new'); });
    if ($('asfUpload')) $('asfUpload').addEventListener('click', function () { pickFiles('new'); });
    if ($('asNew')) $('asNew').addEventListener('click', function () { newDoc(CUR_FOLDER); });
    if ($('asfNew')) $('asfNew').addEventListener('click', function () { newDoc(CUR_FOLDER); });
    if ($('asdAddFile')) $('asdAddFile').addEventListener('click', function () { pickFiles('add'); });
    if ($('asFile')) $('asFile').addEventListener('change', onFiles);
    if ($('asdFile')) $('asdFile').addEventListener('change', onFiles);

    if ($('asUpClose')) $('asUpClose').addEventListener('click', closeUploadSheet);
    if ($('asUpCancel')) $('asUpCancel').addEventListener('click', closeUploadSheet);
    if ($('asUpGo')) $('asUpGo').addEventListener('click', commitUpload);

    if ($('asdSave')) $('asdSave').addEventListener('click', saveDoc);
    if ($('asdDel')) $('asdDel').addEventListener('click', delDoc);

    /* 받은 원본 — 그림 크게 보기·원본 열기·빼기 */
    if ($('asdFiles')) {
      $('asdFiles').addEventListener('click', function (e) {
        var t = e.target;
        var shot = t.closest ? t.closest('[data-i2]') : null;
        if (shot) { openViewer(fidOf(VIEW_FILES[Number(shot.getAttribute('data-i2'))])); return; }
        var op = t.closest ? t.closest('[data-open]') : null;
        if (op) { openRaw(op.getAttribute('data-open')); return; }
        var dr = t.closest ? t.closest('[data-drop]') : null;
        if (dr) { dropFile(dr.getAttribute('data-drop')); return; }
      });
    }

    if ($('asViewerClose')) $('asViewerClose').addEventListener('click', function () {
      $('asViewer').hidden = true; $('asViewerImg').src = '';
    });
    if ($('asViewerStage')) $('asViewerStage').addEventListener('click', function () {
      $('asViewerImg').classList.toggle('zoom');
    });
  }

  function dropFile(id) {
    var it = itemById(CUR_ID);
    if (!it) return;
    var f = fileById(it, id);
    if (!f) return;
    if (!window.confirm('이 원본 파일을 이 문서에서 뺄까요?\n' + f.name + '\n(이 기기에 보관한 사본도 함께 지워집니다)')) return;
    it.files = (it.files || []).filter(function (x) { return fidOf(x) !== String(id); });
    if (f.src) {
      /* 앱에 실려 온 파일 — 다시 곁들여지지 않도록 뺀 사실을 남긴다 */
      if (M.removedFiles.indexOf(String(f.src)) < 0) M.removedFiles.push(String(f.src));
    } else {
      idbDel(f.key); dropUrl(f.key);
    }
    save();
    renderDoc(it);
    toast('파일을 뺐습니다.');
  }

  /* ------------------------------------------------------------------ 들어가기 */
  function enter(view) {
    load();
    if (view === 'asm') renderFolders();
    else if (view === 'asm-folder') {
      if (!CUR_FOLDER && M.folders.length) CUR_FOLDER = M.folders[M.folders.length - 1].no;
      renderFolder(CUR_FOLDER);
    } else if (view === 'asm-doc') {
      var it = itemById(CUR_ID);
      if (it) renderDoc(it);
    }
  }

  window.CertAssembly = {
    enter: enter,
    openDoc: openDoc,
    list: function () { load(); return M; },
    totalCount: function () { load(); return M.items.length; },
    folderCount: function (no) { load(); return itemsOf(no).length; }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();
})();
