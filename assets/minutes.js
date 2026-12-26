/* ==========================================================================
   임원 회의 — 회기별 임원회의 회의록 대장 (대한예수교장로회(백석) 서울강동노회)

   화면 세 단
     1) 회기 폴더     — 제87회기·제88회기 … 회기별 폴더 카드 (건수·최근 일시)
     2) 폴더 안 목록  — 그 회기의 회의록 (연번·일시·제목·원본 파일명)
     3) 회의록 상세   — 목사님이 주신 HWP 표 그대로 + 내보내기(A4, JPG·PDF)

   회의록 본문은 요약하지 않는다. rhwp export-tables 가 낸 격자(행·열·병합)를 그대로
   HTML 표로 세우고, 표 안 글자는 목사님이 그 자리에서 고칠 수 있다(contenteditable).
   저장은 이 기기(localStorage)에 먼저 남긴다. 공문(notice.js) 데이터와는 섞이지 않는다.
   ========================================================================== */
(function () {
  'use strict';

  var A = window.CertApp;
  if (!A) return;
  var $ = function (id) { return document.getElementById(id); };
  var esc = A.esc;

  var KEY = 'cert.minutes.v1';
  var SYNC_KEY = 'cert.minutes.sync.v1';   /* { pending:bool, last:ms } — 기기 저장 */
  var DEF_BASE = '서울강동 제';

  /* 임원 8인 — 직책 순서를 고정한다(체크리스트도 이 순서로 세운다) */
  var ROLES = ['노회장', '부노회장', '서기', '부서기', '회의록서기', '부회의록서기', '회계', '부회계'];
  var ROLE_NAMES = {
    '노회장': '이용동 목사', '부노회장': '이진철 목사',
    '서기': '박재용 목사', '부서기': '김영도 목사',
    '회의록서기': '정호정 목사', '부회의록서기': '임효진 목사',
    '회계': '이민진 목사', '부회계': '설동국 목사'
  };

  var M = null;                 /* {folders:[{no,name}], items:[]} */
  var CUR_FOLDER = 0;           /* 지금 열어 둔 회기 번호 */
  var CUR_ID = '';              /* 지금 열어 둔 회의록 id */
  var JUST_SAVED = '';          /* 방금 저장한 회의록 — 목록 맨 위에 세운다 */
  var PENDING_SEQ = null;       /* 연번 고친 결과 미리보기 */

  /* 드라이브 동기화 상태 */
  var SYNC = { state: 'idle', msg: '', pending: false, last: 0 };
  var SYNC_BUSY = false;
  var SYNC_AGAIN = false;
  var DOC_DIRTY = false;        /* 상세 화면에서 아직 저장하지 않은 편집이 있는가 */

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
  function trim(s) { return String(s == null ? '' : s).replace(/^\s+|\s+$/g, ''); }

  /* 칸 안 편집(innerHTML)에서 글자를 거둘 때 브라우저가 남기는 부호(&nbsp;·&amp;…)를
     본래 글자(빈칸·&)로 되돌린다 — 안 되돌리면 내보내기에 &amp;nbsp; 가 그대로 찍힌다. */
  function decEnt(s) {
    s = String(s == null ? '' : s);
    for (var i = 0; i < 6; i++) {
      var n = s.replace(/&nbsp;/gi, ' ')
        .replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
        .replace(/&quot;/gi, '"').replace(/&#0*39;|&apos;/gi, "'")
        .replace(/&#x([0-9a-f]+);/gi, function (m, h) { return String.fromCharCode(parseInt(h, 16)); })
        .replace(/&#(\d+);/g, function (m, d) { return String.fromCharCode(+d); })
        .replace(/&amp;/gi, '&');
      if (n === s) break;
      s = n;
    }
    return s.replace(/\u00a0/g, ' ');
  }

  function toast(msg) { if (A.toast) A.toast(msg); }

  /* ------------------------------------------------------------------ 데이터 */
  function seedData() {
    var s = window.CertMinutesSeed;
    return s ? JSON.parse(JSON.stringify(s)) : { version: 1, folders: [], items: [] };
  }

  function load() {
    if (M) return M;
    var saved = null;
    try { saved = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) {}
    if (!saved || !Array.isArray(saved.items)) {
      M = seedData();
      M.folders = M.folders || [];
      migrate();
      save();
      return M;
    }
    M = saved;
    M.folders = M.folders || [];
    M.removed = M.removed || [];
    /* 새로 넣은 기본 등록본은 더한다 — 이미 있는 회의록(고친 것)은 그대로 둔다.
       목사님이 지운 기본 등록본은 다시 살아나지 않는다. */
    seedData().items.forEach(function (s) {
      if (M.removed.indexOf(s.id) > -1) return;
      var hit = false;
      for (var i = 0; i < M.items.length; i++) if (M.items[i].id === s.id) { hit = true; break; }
      if (!hit) M.items.push(s);
    });
    /* 기본 등록본에 본문(bodyText)이 채워졌으면, 이 기기에 이미 있던 회의록에도 같은 본문을 한 번 넣는다.
       목사님이 고쳐 둔 본문은 건드리지 않고, 한 번 넣은 뒤에는 다시 채우지 않는다. */
    var seedBody = {};
    seedData().items.forEach(function (s) { if (trim(s.bodyText)) seedBody[s.id] = s.bodyText; });
    M.items.forEach(function (it) {
      if (it.seedBody) return;
      if (trim(it.bodyText)) { it.seedBody = true; return; }
      if (seedBody[it.id]) { it.bodyText = seedBody[it.id]; it.seedBody = true; }
    });
    migrate();
    return M;
  }

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(M)); } catch (e) {}
  }

  /* ------------------------------------------------------------------ 드라이브 동기화
     회의록 전체(M)는 구글 드라이브 '회의록/minutes.json'에 둔다(Apps Script minutes-get / minutes-save).
     기기(localStorage)가 먼저이고, 저장할 때마다 드라이브로 올린다. 합칠 때는 updatedAt이 더 새
     회의록이 이기고, 지운 표시(M.tomb)가 있는 회의록은 되살리지 않는다. 연결 키는 app.js 의
     관리자 › 연결·설정에 들어 가 있는 'cert.v1.key' 를 그대로 쓴다. */
  function nowMs() { return new Date().getTime(); }
  function tsOf(it) {
    if (!it) return 0;
    var v = it.updatedAt || it.createdAt || '';
    if (typeof v === 'number') return v;
    var t = Date.parse(String(v));
    return isNaN(t) ? 0 : t;
  }
  function syncMeta() {
    try { return JSON.parse(localStorage.getItem(SYNC_KEY) || '{}') || {}; } catch (e) { return {}; }
  }
  function setSyncMeta(o) {
    try { localStorage.setItem(SYNC_KEY, JSON.stringify(o || {})); } catch (e) {}
  }
  function hasKey() { return !!(A.apiKey && A.apiKey()); }

  function normData(d) {
    var o = d || {};
    return {
      folders: Array.isArray(o.folders) ? o.folders : [],
      items: Array.isArray(o.items) ? o.items : [],
      removed: Array.isArray(o.removed) ? o.removed.slice() : [],
      tomb: (o.tomb && typeof o.tomb === 'object') ? o.tomb : {}
    };
  }

  /* 서버 자료를 이 기기 자료에 합친다. 돌려주는 값: { changed, localWins }
     changed — 이 기기 자료가 바뀜 · localWins — 이 기기에만 더 새 회의록(또는 지운 표시)이 있음 */
  function mergeRemote(remote) {
    var r = normData(remote);
    if (!M) load();
    var changed = false, localWins = false;
    var tomb = {};
    Object.keys(M.tomb || {}).forEach(function (k) { tomb[k] = M.tomb[k]; });
    Object.keys(r.tomb).forEach(function (k) {
      if (tomb[k] == null) { tomb[k] = Number(r.tomb[k]) || 0; changed = true; }
      else if (Number(r.tomb[k]) > Number(tomb[k])) tomb[k] = Number(r.tomb[k]);
    });
    r.removed.forEach(function (id) { if (tomb[id] == null) { tomb[id] = 0; changed = true; } });

    var seen = {};
    r.items.forEach(function (rit) {
      if (rit && rit.id) seen[rit.id] = 1;
    });
    /* 이 기기에만 있는 회의록 · 지운 표시는 서버로 올릴 것이 있다 */
    M.items.forEach(function (it) {
      if (!seen[it.id] && tomb[it.id] == null) localWins = true;
    });
    Object.keys(M.tomb || {}).forEach(function (k) { if (r.tomb[k] == null) localWins = true; });

    /* 서버에서 지워진 것은 이 기기에서도 지운다 */
    var kept = [];
    M.items.forEach(function (it) {
      if (tomb[it.id] != null) { changed = true; return; }
      kept.push(it);
    });
    M.items = kept;

    /* 서버 회의록과 맞추기 — 더 새 쪽이 이긴다 */
    r.items.forEach(function (rit) {
      if (!rit || !rit.id || tomb[rit.id] != null) return;
      var cur = itemById(rit.id);
      if (!cur) { M.items.push(rit); changed = true; return; }
      if (tsOf(rit) > tsOf(cur)) {
        for (var i = 0; i < M.items.length; i++) if (M.items[i].id === rit.id) { M.items[i] = rit; break; }
        changed = true;
      } else if (tsOf(cur) > tsOf(rit)) {
        localWins = true;
      }
    });

    /* 폴더 합치기 */
    var fHave = {};
    M.folders.forEach(function (f) { fHave[Number(f.no)] = f; });
    r.folders.forEach(function (rf) {
      if (!rf || rf.no == null) return;
      var hit = fHave[Number(rf.no)];
      if (!hit) {
        M.folders.push({ no: Number(rf.no), name: rf.name || ('제' + rf.no + '회기') });
        fHave[Number(rf.no)] = M.folders[M.folders.length - 1]; changed = true;
      } else if (rf.name && rf.name !== hit.name) { hit.name = rf.name; changed = true; }
    });
    Object.keys(fHave).forEach(function (k) { if (!r.folders.some(function (rf) { return rf && Number(rf.no) === Number(k); })) localWins = true; });

    M.tomb = tomb;
    M.removed = Object.keys(tomb);
    syncFolders();
    if (changed) { migrate(); save(); }
    return { changed: changed, localWins: localWins };
  }

  function hhmm(ms) {
    var d = new Date(Number(ms) || 0);
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return p(d.getHours()) + ':' + p(d.getMinutes());
  }

  function statusInfo() {
    if (SYNC.state === 'busy') return { k: 'busy', t: SYNC.msg || '드라이브 동기화 중…' };
    if (SYNC.state === 'err') return { k: 'err', t: SYNC.msg || '동기화하지 못했습니다' };
    if (!hasKey()) return { k: 'nokey', t: '이 기기에만 저장됨 · 연결 키를 넣으면 기기 간 동기화됩니다' };
    if (SYNC.state === 'off' || (typeof navigator !== 'undefined' && navigator.onLine === false)) return { k: 'off', t: '오프라인 · 이 기기에만 저장됨' };
    if (SYNC.pending) return { k: 'wait', t: '동기화 대기 — 인터넷이 되면 다시 보냅니다' };
    if (SYNC.last) return { k: 'ok', t: '드라이브 동기화됨 · ' + hhmm(SYNC.last) };
    return { k: 'idle', t: '드라이브와 아직 맞추지 않았습니다 · 지금 동기화를 눌러 주세요' };
  }

  function renderSync() {
    var info = statusInfo();
    var list = document.querySelectorAll('[data-sync]');
    for (var i = 0; i < list.length; i++) {
      list[i].className = 'mn-sync-state ' + info.k;
      list[i].innerHTML = '<i class="mn-sync-dot"></i><b>' + esc(info.t) + '</b>';
    }
    var kb = document.querySelectorAll('[data-keybox]');
    for (var k = 0; k < kb.length; k++) kb[k].hidden = hasKey();
    var btns = document.querySelectorAll('[data-syncnow]');
    for (var j = 0; j < btns.length; j++) {
      btns[j].hidden = !hasKey();
      btns[j].disabled = !!SYNC_BUSY;
      btns[j].textContent = (info.k === 'wait' || info.k === 'err' || info.k === 'off') ? '다시 시도' : '지금 동기화';
    }
  }

  function currentView() {
    if ($('view-minutes-doc') && !$('view-minutes-doc').hidden) return 'minutes-doc';
    if ($('view-minutes-folder') && !$('view-minutes-folder').hidden) return 'minutes-folder';
    if ($('view-minutes') && !$('view-minutes').hidden) return 'minutes';
    return '';
  }

  function refreshCurrentView() {
    var v = currentView();
    if (v === 'minutes') renderFolders();
    else if (v === 'minutes-folder') renderFolder(CUR_FOLDER);
    else if (v === 'minutes-doc') {
      var it = itemById(CUR_ID);
      if (!it) { A.switchView('minutes-folder'); renderFolder(CUR_FOLDER); return; }
      if (!DOC_DIRTY) renderDoc(it);
    }
  }

  function syncDone() {
    SYNC_BUSY = false;
    renderSync();
    if (SYNC_AGAIN) { SYNC_AGAIN = false; if (SYNC.pending) push(); else pull(); }
  }

  /* 드라이브에서 최신 회의록을 받아 이 기기와 합친다 */
  function pull() {
    if (!hasKey()) { SYNC.state = 'idle'; renderSync(); return; }
    if (SYNC_BUSY) { SYNC_AGAIN = true; return; }
    SYNC_BUSY = true;
    SYNC.state = 'busy'; SYNC.msg = '드라이브에서 불러오는 중…';
    renderSync();
    A.apiPost({ action: 'minutes-get' }).then(function (r) {
      if (!r || !r.ok) throw new Error((r && r.error) || '불러오지 못했습니다');
      var res = mergeRemote(r.data);
      var meta = syncMeta();
      meta.last = nowMs();
      setSyncMeta(meta);
      SYNC.last = meta.last;
      SYNC.state = 'idle'; SYNC.msg = '';
      if (res.changed) refreshCurrentView();
      if (res.localWins && !SYNC.pending) { SYNC.pending = true; meta.pending = true; setSyncMeta(meta); }
      if (SYNC.pending) { syncDone(); push(); return; }
      syncDone();
    }).catch(function (e) {
      var m = String((e && e.message) || e || '');
      if (/unauthor/i.test(m)) { SYNC.state = 'err'; SYNC.msg = '연결 키가 맞지 않습니다 · 관리자 → 연결·설정에서 확인'; }
      else if (typeof navigator !== 'undefined' && navigator.onLine === false) { SYNC.state = 'off'; SYNC.msg = ''; }
      else { SYNC.state = 'err'; SYNC.msg = '드라이브에서 불러오지 못했습니다 · 다시 시도해 주세요'; }
      syncDone();
    });
  }

  /* 이 기기 회의록을 드라이브로 올린다(서버가 합친 결과를 다시 받아 온다) */
  function push() {
    if (!hasKey()) { renderSync(); return; }
    if (SYNC_BUSY) { SYNC_AGAIN = true; return; }
    SYNC_BUSY = true;
    SYNC.state = 'busy'; SYNC.msg = '드라이브에 저장하는 중…';
    renderSync();
    var payload;
    try { payload = JSON.stringify(M); } catch (e) { payload = ''; }
    A.apiPost({ action: 'minutes-save', minutes: payload, ts: nowMs() }).then(function (r) {
      if (!r || !r.ok) throw new Error((r && r.error) || '저장하지 못했습니다');
      var res = mergeRemote(r.data);
      var meta = syncMeta();
      meta.pending = false;
      meta.last = nowMs();
      setSyncMeta(meta);
      SYNC.pending = false;
      SYNC.last = meta.last;
      SYNC.state = 'idle'; SYNC.msg = '';
      if (res.changed) refreshCurrentView();
      if (r.rejected && r.rejected.length) toast('다른 기기에서 더 최근에 저장한 회의록 ' + r.rejected.length + '건이 있어 그 내용으로 맞췄습니다.');
      syncDone();
    }).catch(function (e) {
      var m = String((e && e.message) || e || '');
      var meta = syncMeta(); meta.pending = true; setSyncMeta(meta);
      SYNC.pending = true;
      if (/unauthor/i.test(m)) { SYNC.state = 'err'; SYNC.msg = '연결 키가 맞지 않습니다 · 관리자 → 연결·설정에서 확인'; }
      else if (typeof navigator !== 'undefined' && navigator.onLine === false) { SYNC.state = 'off'; SYNC.msg = ''; }
      else { SYNC.state = 'err'; SYNC.msg = '드라이브에 저장하지 못했습니다 · 이 기기에는 저장됨 (다시 시도)'; }
      syncDone();
    });
  }

  /* 기기 저장 뒤 — 드라이브로 올릴 차례라고 표시하고 바로 보낸다 */
  function markLocalChange() {
    var meta = syncMeta(); meta.pending = true; setSyncMeta(meta);
    SYNC.pending = true;
    if (hasKey()) push(); else renderSync();
  }

  function syncBoot() {
    var meta = syncMeta();
    SYNC.pending = !!meta.pending;
    SYNC.last = Number(meta.last || 0);
    if (!window.__mnSyncHooked) {
      window.__mnSyncHooked = true;
      window.addEventListener('online', function () {
        if (!hasKey()) { renderSync(); return; }
        if (SYNC.pending) push(); else pull();
      });
      window.addEventListener('offline', function () { renderSync(); });
    }
    renderSync();
  }

  function syncNow() {
    if (!hasKey()) { toast('연결 키를 넣으면 기기 간 동기화됩니다.'); return; }
    if (SYNC.pending) push(); else pull();
  }

  /* 회의록 화면에서 바로 연결 키를 넣었을 때 — 키를 확인하고 곧바로 드라이브에서 회의록을 당겨온다.
     키가 틀리면 기기에 남기지 않고 지운다. */
  function connectWithKey(k) {
    k = trim(k).replace(/\s+/g, '');
    if (k.length < 20) { toast('연결 키가 너무 짧습니다. 40자짜리 키를 그대로 붙여 넣어 주세요.'); return; }
    if (SYNC_BUSY) { toast('잠시 뒤 다시 시도해 주세요.'); return; }
    A.setApiKey(k);
    SYNC_BUSY = true;
    SYNC.state = 'busy'; SYNC.msg = '연결 키를 확인하는 중…';
    renderSync();
    A.apiPost({ action: 'minutes-get' }).then(function (r) {
      if (!r || !r.ok) throw new Error((r && r.error) || '불러오지 못했습니다');
      var res = mergeRemote(r.data);
      var meta = syncMeta(); meta.last = nowMs(); setSyncMeta(meta); SYNC.last = meta.last;
      SYNC.state = 'idle'; SYNC.msg = '';
      if (res.localWins && !SYNC.pending) { SYNC.pending = true; meta.pending = true; setSyncMeta(meta); }
      toast('드라이브에 연결했습니다. 다른 기기의 회의록을 불러옵니다.');
      syncDone();
      if (SYNC.pending) push();
      refreshCurrentView();
    }).catch(function (e) {
      var m = String((e && e.message) || e || '');
      if (/unauthor/i.test(m)) {
        try { A.setApiKey(''); } catch (e2) {}
        SYNC.state = 'err'; SYNC.msg = '연결 키가 맞지 않습니다 · 다시 확인해 주세요';
      } else if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        SYNC.state = 'off'; SYNC.msg = '';
      } else {
        SYNC.state = 'err'; SYNC.msg = '드라이브에 연결하지 못했습니다 · 인터넷을 확인해 주세요';
      }
      syncDone();
    });
  }

  /* 관리자 › 연결·설정에서 키를 바꿨을 때 — 회의록 화면도 바로 맞춘다 */
  function keyChanged() {
    if (!hasKey()) { SYNC.state = 'idle'; SYNC.msg = ''; renderSync(); return; }
    if (SYNC.pending) push(); else pull();
  }

  function parseSeq(no) {
    var m = /-(\d+)\s*호?\s*$/.exec(String(no || ''));
    return m ? parseInt(m[1], 10) : 0;
  }
  function baseOf(no) {
    var s = String(no || '');
    var m = /^(.*?)-\d+\s*호?\s*$/.exec(s);
    return m ? m[1] : '';
  }
  function autoBase(it) {
    var p = dparts(it.date) || dparts(A.todayISO()) || { y: '0000', m: '00', d: '00' };
    var no = it.session || 0;
    return DEF_BASE + no + '/' + p.y.slice(2) + '/' + p.m + '/' + p.d;
  }
  function docNoOf(it) {
    var base = trim(it.noBase) || autoBase(it);
    var seq = it.seq > 0 ? it.seq : 1;
    return base + '-' + seq + '호';
  }
  /* 문서번호는 언제나 "서울강동 제88/26/10/20-1호" 꼴로 — 비어 있거나 "-1호"만 남으면
     회기·일자·연번으로 다시 세운다(2026-12-13 목사님: 번호가 안 적힌 채 저장되면 안 된다). */
  function ensureDocNo(it) {
    if (!(it.seq > 0)) it.seq = parseSeq(it.docNo) || 1;
    var base = trim(it.noBase);
    if (!base || !/제\s*\d+\s*\//.test(base)) base = autoBase(it);
    it.noBase = base;
    it.docNo = base + '-' + it.seq + '호';
    return it.docNo;
  }

  /* 제목은 "제88회기 임원회 1차" — 회기 + 임원회 + 차수(1차) */
  function roundNo(round) {
    var m = /(\d+)\s*차/.exec(String(round || ''));
    return m ? (m[1] + '차') : '';
  }
  function autoTitle(sessionName, round) {
    var r = roundNo(round);
    return trim(sessionName) + ' 임원회' + (r ? ' ' + r : '');
  }

  /* 발표자료에서 들어온 항목은 그대로 둔다(2026-12-13 목사님: "발표자료는 괜찮고").
     다만 원본에서 쓰던 프레젠테이션 낱말은 '발표자료'로 바꿔 데이터·화면 어디에도 남기지 않는다. */
  var PPT_WORD = '\uC2AC\uB77C\uC774\uB4DC';
  function cleanWord(it) {
    if (typeof it.bodyText === 'string' && it.bodyText.indexOf(PPT_WORD) > -1) {
      it.bodyText = it.bodyText.split(PPT_WORD).join('발표자료');
    }
    if (it.form) (function walk(tb) {
      (tb.cells || []).forEach(function (c) {
        if (typeof c.t === 'string' && c.t.indexOf(PPT_WORD) > -1) c.t = c.t.split(PPT_WORD).join('발표자료');
        if (c.n) c.n.forEach(walk);
      });
    })(it.form);
  }

  /* 본문 참석자 줄에서 처음 상태를 읽는다 — "부서기 개인사정"이면 그 직책은 체크를 푼다 */
  function attendFromBody(body) {
    var txt = String(body || '');
    return ROLES.map(function (r) {
      var re = new RegExp('(^|[^가-힣])' + r + '\\s*(?:개인사정|불참)');
      return { role: r, name: ROLE_NAMES[r], on: !re.test(txt) };
    });
  }

  function normAttend(it) {
    var base = attendFromBody(it.bodyText);
    if (!Array.isArray(it.attend) || !it.attend.length) { it.attend = base; return; }
    it.attend = ROLES.map(function (r, i) {
      var a = it.attend[i] || {};
      return {
        role: r,
        name: trim(a.name) || (base[i] ? base[i].name : ''),
        on: a.on === undefined ? (base[i] ? base[i].on : true) : !!a.on
      };
    });
  }

  function migrate() {
    M.removed = M.removed || [];
    M.tomb = M.tomb || {};
    M.removed.forEach(function (id) { if (M.tomb[id] == null) M.tomb[id] = 0; });
    M.items.forEach(cleanWord);
    M.items.forEach(function (it) {
      if (!it.session) {
        var m = /(\d+)/.exec(String(it.sessionName || it.round || ''));
        it.session = m ? parseInt(m[1], 10) : 0;
      }
      it.sessionName = it.sessionName || ('제' + it.session + '회기');
      if (it.seq == null || !it.seq) it.seq = parseSeq(it.docNo) || 1;
      if (!it.noBase) it.noBase = baseOf(it.docNo) || autoBase(it);
      it.docNo = docNoOf(it);
      /* 제목은 "제88회기 임원회 1차" 꼴로 — 예전에 자동으로 적힌 제목만 새 형식으로 바꾸고,
         목사님이 직접 적은 제목은 그대로 둔다. */
      if (!it.title) it.title = autoTitle(it.sessionName, it.round);
      else if (/^(제\s*\d+\s*회기)\s*임원회(의)?(\s*\d+\s*차)?\s*$/.test(trim(it.title))) {
        var mm = /^(제\s*\d+\s*회기)/.exec(trim(it.title));
        it.title = autoTitle(mm ? mm[1] : it.sessionName, it.round);
      }
      if (it.pin == null) it.pin = false;
      /* 새로 더한 칸 — 옛 자료에 없으면 빈 값으로 읽힌다 */
      if (it.round == null) it.round = '';
      if (it.lead == null) it.lead = '';
      if (it.prayer == null) it.prayer = '';
      if (it.verse == null) it.verse = '';
      if (it.sermon == null) it.sermon = '';
      if (!Array.isArray(it.photos)) it.photos = [];
      if (it.attNote == null) it.attNote = '';
      /* 회의 내용 세 칸 — 옛 회의록은 한글 표(공지사항·회의안건·결정사항 오른쪽 칸)에서 한 번 가져온다 */
      ensureContent(it);
      it.titleAuto = (trim(it.title) === autoTitle(it.sessionName, it.round));
      normAttend(it);
      ensureDocNo(it);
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

  function itemsOf(no) {
    return M.items.filter(function (it) { return Number(it.session) === Number(no); })
      .sort(function (a, b) {
        if (a.date !== b.date) return a.date < b.date ? 1 : -1;
        return a.seq - b.seq;
      });
  }
  function folderOf(no) {
    for (var i = 0; i < M.folders.length; i++) if (Number(M.folders[i].no) === Number(no)) return M.folders[i];
    return { no: Number(no), name: '제' + no + '회기' };
  }
  function itemById(id) {
    for (var i = 0; i < M.items.length; i++) if (M.items[i].id === id) return M.items[i];
    return null;
  }

  /* 같은 날짜 묶음 — 연번은 이 묶음 안에서 1부터 이어진다 */
  function groupOf(it) {
    return M.items.filter(function (x) {
      return x.date === it.date && Number(x.session) === Number(it.session);
    }).sort(function (a, b) {
      if (a.seq !== b.seq) return a.seq - b.seq;
      return String(a.id) < String(b.id) ? -1 : 1;
    });
  }

  /* 연번 바꾸기 — 바꾼 건의 번호를 그대로 두고 뒤따르는 건을 1씩 밀거나 당긴다.
     「이 번호 고정」한 건은 자기 번호를 지키고 그 앞뒤가 그 번호를 피해 이어진다. */
  function applySeq(it, newSeq) {
    var g = groupOf(it);
    var i = g.indexOf(it);
    if (i < 0) return [];
    var before = {};
    g.forEach(function (x) { before[x.id] = x.seq; });

    it.seq = newSeq;
    var cur = newSeq, j;
    for (j = i + 1; j < g.length; j++) {
      var x = g[j];
      if (x.pin) { cur = x.seq; }
      else { cur = cur + 1; x.seq = cur; }
    }
    var back = newSeq - 1;
    for (j = i - 1; j >= 0; j--) {
      var y = g[j];
      if (y.pin) { back = y.seq - 1; }
      else { y.seq = back; back = back - 1; }
    }
    /* 1보다 작아지면 묶음 전체를 1부터 시작하게 올린다 */
    var min = 999999;
    g.forEach(function (x) { if (x.seq < min) min = x.seq; });
    if (min < 1) { var off = 1 - min; g.forEach(function (x) { x.seq = x.seq + off; }); }
    /* 고정 번호와 겹치면 겹친 쪽을 위로 밀어 빈틈을 없앤다 */
    g.sort(function (a, b) { return a.seq - b.seq; });
    var used = {};
    g.forEach(function (x) {
      while (used[x.seq]) x.seq = x.seq + 1;
      used[x.seq] = 1;
    });

    g.forEach(function (x) { x.docNo = docNoOf(x); });
    var changes = [];
    g.forEach(function (x) {
      if (before[x.id] !== x.seq) changes.push({ id: x.id, title: x.title, from: before[x.id], to: x.seq });
    });
    return changes;
  }

  /* ------------------------------------------------------------------ 표 그리기
     rhwp export-tables 격자 → HTML 표. 행·열·병합을 그대로 살린다. */
  function isLabel(t) {
    var s = trim(String(t).replace(/\s+/g, ''));
    return ['일시', '장소', '노회회기', '예배인도', '기도', '성경', '설교', '참석자',
      '공지사항', '회의안건', '결정사항', '서기서명', '노회장서명', '구분', '항목', '금액'].indexOf(s) > -1;
  }
  function isNum(t) { return /^[\d,]+$/.test(trim(t)); }

  function grid(tb) {
    var rows = tb.rows || 0, cols = tb.cols || 0, i, j;
    var map = [];
    for (i = 0; i < rows; i++) { map.push([]); for (j = 0; j < cols; j++) map[i].push(null); }
    tb.cells.forEach(function (c) {
      var r = c.r, cc = c.c;
      if (r < rows && cc < cols) map[r][cc] = c;
      for (i = 0; i < (c.rs || 1); i++) {
        for (j = 0; j < (c.cs || 1); j++) {
          if (r + i < rows && cc + j < cols && !(i === 0 && j === 0)) map[r + i][cc + j] = 'covered';
        }
      }
    });
    return map;
  }

  function tableHtml(tb, path, cls) {
    var map = grid(tb);
    var cols = tb.cols || 1;
    var out = ['<div class="mn-tw"><table class="mn-tbl ' + (cls || '') + '">'];
    tb.cells.forEach(function (c, idx) { c._k = path + '.' + idx; });
    var byKey = {};
    tb.cells.forEach(function (c) { byKey[c.r + ':' + c.c] = c; });
    for (var r = 0; r < (tb.rows || 0); r++) {
      out.push('<tr>');
      for (var j = 0; j < cols; j++) {
        var cell = byKey[r + ':' + j];
        if (!cell) {
          if (map[r][j] === null) out.push('<td class="mn-empty"></td>');
          continue;
        }
        var k = cell._k;
        var text = decEnt(cell.t == null ? '' : cell.t);
        var classes = ['mn-c'];
        if ((cell.cs || 1) >= cols) classes.push('mn-full');
        if (isLabel(text) || ((cell.rs || 1) > 1 && !trim(text).match(/^[\d,]+$/))) classes.push('mn-lb');
        if (isNum(text)) classes.push('mn-num');
        /* 짧은 한 줄 칸(이름·직책·날짜·장소)은 줄을 바꾸지 않는다 — 한글 원본처럼 한 줄에 선다 */
        if (trim(text) && text.indexOf('\n') < 0 && text.length <= 16) classes.push('mn-nw');
        if (!trim(text) && !(cell.n && cell.n.length)) classes.push('mn-blank');
        out.push('<td class="' + classes.join(' ') + '"' +
          ((cell.rs || 1) > 1 ? ' rowspan="' + cell.rs + '"' : '') +
          ((cell.cs || 1) > 1 ? ' colspan="' + cell.cs + '"' : '') + '>');
        if (trim(text) || !(cell.n && cell.n.length)) {
          out.push('<div class="mn-cellin" contenteditable="true" spellcheck="false" data-k="' + k + '">' +
            esc(text).replace(/\n/g, '<br>') + '</div>');
        }
        if (cell.n && cell.n.length) {
          cell.n.forEach(function (nt, ni) { out.push(tableHtml(nt, k + '/n' + ni)); });
        }
        out.push('</td>');
      }
      out.push('</tr>');
    }
    out.push('</table></div>');
    return out.join('');
  }

  /* 지면에서 고친 글자를 자료에 되돌려 넣는다 */
  function collectCellTexts(root, tb, path) {
    tb.cells.forEach(function (c, idx) {
      var k = path + '.' + idx;
      var el = root.querySelector('[data-k="' + k + '"]');
      if (el) c.t = decEnt(String(el.innerHTML || '')
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<(div|p|li|h[1-6])(\s[^>]*)?>/gi, '\n')
        .replace(/<\/(div|p|li|h[1-6])>/gi, '')
        .replace(/<[^>]*>/g, '')).replace(/\n+$/, '');
      if (c.n && c.n.length) c.n.forEach(function (nt, ni) { collectCellTexts(root, nt, k + '/n' + ni); });
      delete c._k;
    });
  }

  function plainOf(it) {
    var bits = [];
    if (trim(it.bodyText)) bits.push(trim(it.bodyText));
    if (it.form) {
      (function walk(tb) {
        tb.cells.forEach(function (c) {
          if (trim(c.t) && bits.join(' ').indexOf(trim(c.t)) < 0) bits.push(trim(c.t));
          if (c.n) c.n.forEach(walk);
        });
      })(it.form);
    }
    return bits.join(' ');
  }

  /* ------------------------------------------------------------------ 화면 1 · 회기 폴더 */
  function renderFolders() {
    load();
    var box = $('mnFolders');
    if (!box) return;
    var total = M.items.length;
    if ($('mnTotal')) $('mnTotal').textContent = '회의록 ' + total + '건 · 회기 폴더 ' + M.folders.length + '개';

    if (!M.folders.length) {
      box.innerHTML = '<p class="mn-empty2">아직 회기 폴더가 없습니다. 위의 <b>새 회기 폴더</b>로 회기를 만들고 회의록을 넣어 주세요.</p>';
      return;
    }
    box.innerHTML = M.folders.map(function (f) {
      var its = itemsOf(f.no);
      var last = its.length ? its[0].date : '';
      return '<button type="button" class="mn-folder" data-folder="' + f.no + '">' +
        '<span class="mn-folder-tab"><b>' + f.no + '</b><i>회기</i></span>' +
        '<span class="mn-folder-body">' +
          '<b class="mn-folder-name">' + esc(f.name || ('제' + f.no + '회기')) + '</b>' +
          '<span class="mn-folder-meta">' +
            '<em class="mn-folder-cnt">회의록 ' + its.length + '건</em>' +
            (last ? '<span class="mn-dot">·</span><small>최근 ' + fmtDate(last) + '</small>' : '<small>비어 있음</small>') +
          '</span>' +
          (its.length ? '<small class="mn-folder-last">' + esc(its[0].title) + '</small>' : '') +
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
    if ($('mfTitle')) $('mfTitle').textContent = f.name || ('제' + CUR_FOLDER + '회기');
    if ($('mfSub')) {
      var last = its.length ? its[0].date : '';
      $('mfSub').textContent = '회의록 ' + its.length + '건' + (last ? ' · 최근 ' + fmtDate(last) : '');
    }
    var box = $('mfList');
    if (!box) return;
    if (!its.length) {
      box.innerHTML = '<p class="mn-empty2">이 회기에 등록된 회의록이 없습니다. <b>새 회의록</b>이나 <b>파일 올리기</b>로 넣어 주세요.</p>';
      return;
    }
    var rows = its.slice();
    if (JUST_SAVED) {
      var idx = -1;
      for (var i = 0; i < rows.length; i++) if (rows[i].id === JUST_SAVED) { idx = i; break; }
      if (idx > 0) { var one = rows.splice(idx, 1)[0]; rows.unshift(one); }
    }
    box.innerHTML = rows.map(function (it) {
      var cls = 'mn-row' + (it.id === JUST_SAVED ? ' mn-row-new' : '');
      return '<button type="button" class="' + cls + '" data-id="' + esc(it.id) + '">' +
        '<span class="mn-seq">-' + it.seq + '</span>' +
        '<span class="mn-rowmain">' +
          '<b class="mn-rowtitle">' + esc(it.title) + '</b>' +
          '<span class="mn-rowmeta">' + esc(fmtDateLong(it.date)) + (it.time ? ' ' + esc(it.time) : '') +
            (it.place ? ' · ' + esc(it.place) : '') +
            (it.pin ? '<i class="mn-pin">고정</i>' : '') + '</span>' +
          '<span class="mn-rowsrc"><i class="mn-docno">' + esc(it.docNo) + '</i>' +
            '<span class="mn-dot">·</span>' + esc(it.sourceFile || '원본 없음') + '</span>' +
        '</span>' +
        '<span class="mn-rowgo">›</span>' +
      '</button>';
    }).join('');
    JUST_SAVED = '';
  }

  /* ------------------------------------------------------------------ 화면 3 · 상세 */
  function newId() { return 'm-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }

  function openDoc(id, opts) {
    load();
    var it = itemById(id);
    if (!it) return;
    CUR_ID = id;
    CUR_FOLDER = Number(it.session);
    renderDoc(it);
    A.switchView('minutes-doc');
    if (opts && opts.focus) {
      setTimeout(function () { var e = $('mdTitle'); if (e) e.focus(); }, 120);
    }
    if (hasKey() && !SYNC_BUSY) pull();
  }

  function renderDoc(it) {
    var fm = metaFromForm(it.form);
    if ($('mdFolderName')) $('mdFolderName').textContent = it.sessionName || ('제' + it.session + '회기');
    if ($('mdTitle')) $('mdTitle').value = it.title || '';
    if ($('mdDate')) $('mdDate').value = it.date || '';
    if ($('mdNo')) $('mdNo').value = it.docNo || '';
    if ($('mdPin')) $('mdPin').checked = !!it.pin;
    if ($('mdSrc')) $('mdSrc').textContent = it.sourceFile || '원본 파일 없음';
    if ($('mdRound')) $('mdRound').value = it.round || fm.round || '';
    LAST_AUTO = autoTitle(it.sessionName, it.round);
    /* 위 칸이 비어 있으면 표에 적혀 있는 값으로 보여 준다(표가 곧 원본) */
    if ($('mdPlace')) $('mdPlace').value = it.place || fm.place || '';
    if ($('mdLead')) $('mdLead').value = it.lead || fm.lead || '';
    if ($('mdPrayer')) $('mdPrayer').value = it.prayer || fm.prayer || '';
    if ($('mdVerse')) $('mdVerse').value = it.verse || fm.verse || '';
    if ($('mdSermon')) $('mdSermon').value = it.sermon || fm.sermon || '';

    /* 회의 내용 세 칸 — 옛 회의록은 한글 표에서 한 번 채워 보여 준다 */
    ensureContent(it);
    if ($('mdNotice')) $('mdNotice').value = it.notice || '';
    if ($('mdAgenda')) $('mdAgenda').value = it.agenda || '';
    if ($('mdDecision')) $('mdDecision').value = it.decision || '';
    if ($('mdContent')) $('mdContent').hidden = !it.form;
    if ($('mdAttachBox')) $('mdAttachBox').hidden = !it.form;

    var sel = $('mdSession');
    if (sel) {
      sel.innerHTML = M.folders.map(function (f) {
        return '<option value="' + f.no + '"' + (Number(f.no) === Number(it.session) ? ' selected' : '') + '>' +
          esc(f.name || ('제' + f.no + '회기')) + '</option>';
      }).join('');
    }

    /* 참석자 — 고정 8인 체크리스트 */
    renderAttend(it);
    renderAttach(it);

    /* 회의 내용 — 표로 받지 않은 문서(그림·글)만 쓴다. 표가 있으면 표 안에서 고친다. */
    var bbody = $('mdBody');
    if (bbody) {
      bbody.innerHTML = '<div class="mn-plain mn-bodytext" contenteditable="true" spellcheck="false" data-k="body"' +
        ' data-ph="회의 내용을 여기에 적으세요. 저장을 누르면 이 기기에 남습니다.">' +
        bodyRender(it.bodyText) + '</div>';
    }
    if ($('mdBodyCard')) $('mdBodyCard').hidden = !!it.form;

    /* 회의록 본문 — 새 디자인 표(읽기 전용). 수정은 위 입력칸에서 하고 표에 바로 반영된다. */
    var host = $('mdForm');
    if (host) {
      if (it.form) {
        host.innerHTML = docTableHtml(headValues(it));
        host.classList.remove('mn-plainhost');
      } else {
        host.innerHTML = '';
        host.classList.add('mn-plainhost');
      }
    }
    if ($('mdPaperCard')) $('mdPaperCard').hidden = !it.form;
    var dl = $('mdDrive');
    if (dl) {
      if (it.srcId) {
        dl.href = 'https://drive.google.com/file/d/' + it.srcId + '/view';
        dl.hidden = false;
      } else dl.hidden = true;
    }
    if ($('mdNote')) $('mdNote').hidden = true;
    DOC_DIRTY = false;
  }

  /* 참석자 체크리스트 그리기 */
  function renderAttend(it) {
    var box = $('mdAttend');
    if (!box) return;
    var fm = metaFromForm(it.form);
    var list = Array.isArray(it.attend) && it.attend.length
      ? it.attend
      : (fm.attend && fm.attend.some(function (a) { return a.name || !a.on; }) ? fm.attend : attendFromBody(it.bodyText));
    box.innerHTML = ROLES.map(function (r, i) {
      var a = list[i] || { role: r, name: '', on: true };
      var nm = trim(a.name) || (fm.attend && fm.attend[i] ? fm.attend[i].name : '') || '';
      return '<label class="mn-att">' +
        '<input type="checkbox" class="mn-att-cb" data-i="' + i + '"' + (a.on ? ' checked' : '') + '>' +
        '<span class="mn-att-role">' + esc(r) + '</span>' +
        '<input type="text" class="mn-att-name" data-i="' + i + '" value="' + esc(nm) + '" placeholder="이름">' +
        '</label>';
    }).join('');
  }

  /* 총회 공문 첨부 — 한 장만 붙인다(새로 넣으면 앞의 것을 바꿈). 예전에 넣어 둔 사진은 그대로 보인다. */
  function renderAttach(it) {
    var box = $('mdAttachRow');
    if (box) {
      var list = Array.isArray(it.photos) ? it.photos : [];
      box.innerHTML = list.map(function (src, i) {
        return '<figure class="mn-thumb"><img src="' + src + '" alt="">' +
          '<button type="button" class="mn-thumb-x" data-i="' + i + '" aria-label="빼기">×</button></figure>';
      }).join('') + '<button type="button" class="mn-thumb-add" id="mdAttachAdd">' +
        (list.length ? '사진 바꾸기' : '사진 넣기') + '</button>';
    }
  }

  /* 넣은 사진은 지면에 담기게 줄여서 이 기기에만 둔다 */
  function shrinkPhoto(file, cb) {
    var r = new FileReader();
    r.onload = function () {
      var img = new Image();
      img.onload = function () {
        var max = 1500, w = img.naturalWidth || 1200, h = img.naturalHeight || 900;
        var k = Math.min(1, max / Math.max(w, h));
        var cv = document.createElement('canvas');
        cv.width = Math.max(1, Math.round(w * k));
        cv.height = Math.max(1, Math.round(h * k));
        var g = cv.getContext('2d');
        g.fillStyle = '#fff';
        g.fillRect(0, 0, cv.width, cv.height);
        g.drawImage(img, 0, 0, cv.width, cv.height);
        cb(cv.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = function () { cb(''); };
      img.src = String(r.result || '');
    };
    r.onerror = function () { cb(''); };
    r.readAsDataURL(file);
  }

  function onAttach(e) {
    var it = itemById(CUR_ID);
    if (!it) return;
    var files = Array.prototype.slice.call((e.target.files) || []);
    if (!files.length) return;
    shrinkPhoto(files[0], function (data) {
      if (!data) { toast('사진을 읽지 못했습니다. 잠시 뒤 다시 시도해 주세요.'); return; }
      it.photos = [data];
      renderAttach(it);
      toast('총회 공문 사진을 넣었습니다. 저장을 누르면 이 기기에 남습니다.');
    });
  }

  /* 지금 화면에 적힌 값 — 저장하지 않아도 지면 머리와 내보내기에 바로 쓴다 */
  function headValues(it) {
    var sel = $('mdSession');
    var no = sel && sel.value ? Number(sel.value) : Number(it.session);
    return {
      title: trim($('mdTitle') ? $('mdTitle').value : '') || it.title || '',
      docNo: trim($('mdNo') ? $('mdNo').value : '') || it.docNo || '',
      sessionName: folderOf(no).name || ('제' + no + '회기'),
      round: trim($('mdRound') ? $('mdRound').value : '') || it.round || '',
      date: ($('mdDate') ? $('mdDate').value : '') || it.date || '',
      place: trim($('mdPlace') ? $('mdPlace').value : ''),
      lead: trim($('mdLead') ? $('mdLead').value : ''),
      prayer: trim($('mdPrayer') ? $('mdPrayer').value : ''),
      verse: trim($('mdVerse') ? $('mdVerse').value : ''),
      sermon: trim($('mdSermon') ? $('mdSermon').value : ''),
      attend: readAttend(),
      time: trim(it && it.time ? it.time : ''),
      notice: $('mdNotice') ? $('mdNotice').value : ((it && it.notice) || ''),
      agenda: $('mdAgenda') ? $('mdAgenda').value : ((it && it.agenda) || ''),
      decision: $('mdDecision') ? $('mdDecision').value : ((it && it.decision) || '')
    };
  }

  function readAttend() {
    var out = ROLES.map(function (r) { return { role: r, name: '', on: false }; });
    var box = $('mdAttend');
    if (!box) return out;
    Array.prototype.forEach.call(box.querySelectorAll('.mn-att'), function (row, i) {
      if (i >= ROLES.length) return;
      var cb = row.querySelector('.mn-att-cb'), nm = row.querySelector('.mn-att-name');
      out[i] = { role: ROLES[i], name: trim(nm ? nm.value : ''), on: !!(cb && cb.checked) };
    });
    return out;
  }

  /* ---------------- 표 안에서 읽고 쓰기
     목사님이 주신 한글 표가 곧 회의록 양식이다. 위쪽 칸(일자·장소·회기·기도·말씀·설교·참석자)에
     적은 값은 표의 같은 자리에 그대로 들어가고, 표의 글자를 눌러 고친 것은 그 자리에서 살아 있다. */
  function ex(t) { return trim(String(t == null ? '' : t)).replace(/\s+/g, ''); }

  function cellByLabel(tb, label) {
    var key = ex(label), cells = (tb && tb.cells) || [], i;
    for (i = 0; i < cells.length; i++) if (ex(cells[i].t) === key) return cells[i];
    return null;
  }
  function cellRight(tb, cell) {
    if (!cell || !tb) return null;
    var end = cell.c + (cell.cs || 1), best = null;
    (tb.cells || []).forEach(function (c) {
      if (c.r !== cell.r || c.c < end) return;
      if (!best || c.c < best.c) best = c;
    });
    return best;
  }
  function cellLeft(tb, cell) {
    if (!cell || !tb) return null;
    var best = null;
    (tb.cells || []).forEach(function (c) {
      if (c.r !== cell.r || c.c + (c.cs || 1) > cell.c) return;
      if (!best || c.c > best.c) best = c;
    });
    return best;
  }

  /* 회의 내용 세 칸(공지사항·회의안건·결정사항) — 라벨 칸 글자가 "공지사항\nannouncement" 처럼
     영문이 붙어 있어도 찾도록 앞부분만 맞춰 본다. 값은 라벨 오른쪽 칸의 글자. */
  var CONTENT_LABELS = [['notice', '공지사항'], ['agenda', '회의안건'], ['decision', '결정사항']];
  function formContent(tb) {
    var out = { notice: '', agenda: '', decision: '' };
    if (!tb) return out;
    CONTENT_LABELS.forEach(function (pair) {
      var label = null;
      (tb.cells || []).forEach(function (c) {
        if (label) return;
        var t = ex(c.t);
        if (t === pair[1] || t.indexOf(pair[1]) === 0) label = c;
      });
      var val = label ? cellRight(tb, label) : null;
      if (val) out[pair[0]] = decEnt(val.t == null ? '' : String(val.t));
    });
    return out;
  }

  /* 세 칸이 아직 없을 때(null)만 한글 표에서 한 번 채운다.
     목사님이 저장한 값('' 포함)은 다시 덮어쓰지 않는다. */
  function ensureContent(it) {
    if (!it) return;
    if (it.notice != null && it.agenda != null && it.decision != null) return;
    var seeded = formContent(it.form);
    if (it.notice == null) it.notice = seeded.notice;
    if (it.agenda == null) it.agenda = seeded.agenda;
    if (it.decision == null) it.decision = seeded.decision;
  }

  var WEEK = ['일', '월', '화', '수', '목', '금', '토'];
  function weekdayOf(iso) {
    var p = dparts(iso);
    if (!p) return '';
    return WEEK[new Date(+p.y, +p.m - 1, +p.d).getDay()];
  }

  /* 표에서 지금 적혀 있는 값 — 위 칸이 비어 있으면 이 값으로 보여 준다 */
  function metaFromForm(tb) {
    var out = {};
    if (!tb) return out;
    var pick = function (label) {
      var n = cellRight(tb, cellByLabel(tb, label));
      return n ? trim(String(n.t == null ? '' : n.t)) : '';
    };
    out.place = pick('장소');
    out.round = pick('노회회기');
    out.lead = pick('예배인도');
    out.prayer = pick('기도');
    out.verse = pick('성경');
    out.sermon = pick('설교');
    out.attend = ROLES.map(function (r) {
      var n = cellRight(tb, cellByLabel(tb, r));
      var raw = n ? trim(String(n.t == null ? '' : n.t)) : '';
      var off = /개인사정|불참/.test(raw);
      return { role: r, name: off ? '' : raw, on: !off && !!raw };
    });
    return out;
  }

  /* 위 칸의 값을 표의 같은 자리에 넣는다 — 목사님이 보시는 그 표대로 나가게 */
  function applyHeadToForm(it, v) {
    var tb = it && it.form;
    if (!tb || !v) return;
    var p = dparts(v.date);
    var lab = cellByLabel(tb, '일시');
    if (lab && p) {
      var row = lab.r, yLab = null, mLab = null, wCell = null;
      (tb.cells || []).forEach(function (c) {
        if (c.r !== row) return;
        var t = ex(c.t);
        if (t === '년') yLab = c;
        if (t === '월') mLab = c;
        if (/^일\(/.test(t)) wCell = c;
      });
      if (yLab) {
        var yc = cellLeft(tb, yLab), mc = cellRight(tb, yLab);
        if (yc) yc.t = p.y;
        if (mc) mc.t = pad2(Number(p.m));
      }
      if (mLab) {
        var dc = cellRight(tb, mLab);
        if (dc) dc.t = pad2(Number(p.d));
      }
      if (wCell) wCell.t = '일(' + weekdayOf(v.date) + ')';
      if (!yLab && !mLab) {
        var plain = cellRight(tb, lab);
        if (plain) plain.t = fmtDateLong(v.date) + '(' + weekdayOf(v.date) + ')';
      }
    }
    var set = function (label, val) {
      if (!trim(val)) return;
      var n = cellRight(tb, cellByLabel(tb, label));
      if (n) n.t = trim(val);
    };
    set('장소', v.place);
    set('노회회기', v.round);
    set('예배인도', v.lead);
    set('기도', v.prayer);
    set('성경', v.verse);
    set('설교', v.sermon);
    (v.attend || []).forEach(function (a) {
      var n = cellRight(tb, cellByLabel(tb, a.role));
      if (!n) return;
      var nm = trim(a.name);
      n.t = a.on ? (nm || ROLE_NAMES[a.role] || '') : '개인사정';
    });
  }

  /* 위 입력칸의 값을 표에 그대로 옮긴다 — 칸을 고치면 새 디자인 표도 바로 따라온다 */
  function syncTable() {
    var it = itemById(CUR_ID);
    if (!it) return;
    var v = headValues(it);
    if (it.form) applyHeadToForm(it, v);
    var host = $('mdForm');
    if (host && it.form) host.innerHTML = docTableHtml(v);
  }

  /* 회기·차수를 고치면 제목도 "제88회기 임원회 1차" 꼴로 따라온다.
     목사님이 직접 적은 제목은 건드리지 않는다. */
  var LAST_AUTO = '';
  function syncTitle() {
    var t = $('mdTitle');
    if (!t) return;
    var sel = $('mdSession');
    var it = itemById(CUR_ID) || {};
    var no = sel && sel.value ? Number(sel.value) : Number(it.session);
    var auto = autoTitle(folderOf(no).name, $('mdRound') ? $('mdRound').value : '');
    var cur = trim(t.value);
    if (!cur || cur === LAST_AUTO) t.value = auto;
    LAST_AUTO = auto;
  }

  /* 본문 그리기 — 줄마다 <div>. 절 이름(예배·공지사항…)은 굵게 세워 문서처럼 읽히게. */
  function bodyRender(txt) {
    var lines = String(txt == null ? '' : txt).split('\n');
    if (trim(txt) === '') return '';
    var heads = ['예배', '참석자', '공지사항', '회의안건', '결정사항', '고시심의 대상', '정치심의 대상'];
    return lines.map(function (ln) {
      var t = trim(ln);
      var cls = heads.indexOf(t) > -1 ? ' class="mn-bh"' : '';
      return '<div' + cls + '>' + (t ? esc(decEnt(ln)).replace(/\u3000/g, ' ') : '') + '</div>';
    }).join('');
  }

  /* 편집한 칸의 글을 자료로 되돌린다 — 줄바꿈(<br>·<div>)을 살려서 */
  function readEditable(el) {
    var h = String(el.innerHTML || '');
    h = h.replace(/<br\s*\/?>/gi, '\n');
    /* 블록(<div>·<p>·<li>)은 시작 자리에 줄바꿈을 둔다 — 엔터로 나눈 줄이 붙어 버리지 않게 */
    h = h.replace(/<(div|p|li|h[1-6])(\s[^>]*)?>/gi, '\n');
    h = h.replace(/<\/(div|p|li|h[1-6])>/gi, '');
    h = h.replace(/<[^>]*>/g, '');
    h = decEnt(h);
    h = h.replace(/^\n+/, '');
    return h.replace(/\n+$/, '');
  }

  /* 저장 전 상태를 따로 남겨 둔다 — 잘못 덮어썼을 때 한 번 되돌릴 수 있게.
     앱이 쓰는 본 키(cert.minutes.v1)는 그대로 두고, 보관용 키에만 적는다. */
  var KEY_BAK = 'cert.minutes.bak.v1';
  function backupBeforeSave() {
    try {
      var prv = localStorage.getItem(KEY);
      if (!prv) return;
      localStorage.setItem(KEY_BAK, JSON.stringify({ at: new Date().toISOString(), data: JSON.parse(prv) }));
    } catch (e) {}
  }

  function saveDoc() {
    var it = itemById(CUR_ID);
    if (!it) return;
    var sel = $('mdSession');
    var oldSession = Number(it.session), oldDate = it.date, oldNo = it.docNo;
    var oldAutoTitle = autoTitle(it.sessionName, it.round);
    var newSession = sel ? Number(sel.value) : oldSession;
    var noText = trim($('mdNo') ? $('mdNo').value : '');
    var date = $('mdDate') ? $('mdDate').value : it.date;
    var pin = $('mdPin') ? $('mdPin').checked : !!it.pin;
    var titleIn = trim($('mdTitle') ? $('mdTitle').value : '');

    if (!date) { toast('일자를 넣어 주세요.'); return; }

    it.place = trim($('mdPlace') ? $('mdPlace').value : '');
    it.date = date;
    it.session = newSession;
    it.sessionName = folderOf(newSession).name;
    it.round = trim($('mdRound') ? $('mdRound').value : '');
    it.lead = trim($('mdLead') ? $('mdLead').value : '');
    it.prayer = trim($('mdPrayer') ? $('mdPrayer').value : '');
    it.verse = trim($('mdVerse') ? $('mdVerse').value : '');
    it.sermon = trim($('mdSermon') ? $('mdSermon').value : '');
    it.attend = readAttend();
    it.notice = $('mdNotice') ? $('mdNotice').value : (it.notice || '');
    it.agenda = $('mdAgenda') ? $('mdAgenda').value : (it.agenda || '');
    it.decision = $('mdDecision') ? $('mdDecision').value : (it.decision || '');

    /* 제목 — "제88회기 임원회 1차". 목사님이 직접 적은 제목은 그대로 두고,
       비어 있거나 예전 자동값이면 회기·차수에 맞춰 새로 적는다. */
    var newAutoTitle = autoTitle(it.sessionName, it.round);
    if (!titleIn || it.titleAuto || titleIn === oldAutoTitle) {
      it.title = newAutoTitle;
      it.titleAuto = true;
    } else {
      it.title = titleIn;
      it.titleAuto = false;
    }

    var seq = parseSeq(noText);
    if (!seq) seq = it.seq || 1;
    /* 문서번호를 손대지 않았으면 회기·날짜가 바뀜에 따라 앞자리도 새로 만든다 */
    var base;
    if (!noText || noText === oldNo) base = autoBase(it);
    else base = baseOf(noText) || autoBase(it);
    it.noBase = base;
    it.pin = pin;

    /* 다른 회기 폴더로 옮길 때 그 회기의 같은 날짜에 번호가 겹치면 뒤로 보낸다 */
    if ((oldSession !== newSession || oldDate !== date) && !(parseSeq(noText) && noText !== oldNo)) {
      var clash = false, mx = 0;
      M.items.forEach(function (x) {
        if (x === it) return;
        if (x.date === it.date && Number(x.session) === Number(it.session)) {
          if (x.seq === seq) clash = true;
          if (x.seq > mx) mx = x.seq;
        }
      });
      if (clash) seq = mx + 1;
    }

    /* 회의 내용 글에서 고친 것을 자료로 */
    var bbody = $('mdBody');
    if (bbody) {
      var bel = bbody.querySelector('[data-k="body"]');
      if (bel) it.bodyText = readEditable(bel);
    }

    /* 위 칸에 적은 값도 한글 원본 표(보존본)의 같은 자리에 앉힌다 — 화면·내보내기는 새 디자인 표가 쓴다 */
    if (it.form) {
      applyHeadToForm(it, {
        date: it.date, place: it.place, round: it.round, lead: it.lead,
        prayer: it.prayer, verse: it.verse, sermon: it.sermon, attend: it.attend
      });
    }

    /* 연번이 바뀌었으면 같은 날짜 묶음의 뒤 연번을 밀거나 당긴다 */
    var changes = [];
    if (seq !== it.seq) changes = applySeq(it, seq);
    else it.seq = seq;

    ensureDocNo(it);
    it.updatedAt = new Date().toISOString();
    backupBeforeSave();
    syncFolders();
    save();
    markLocalChange();

    JUST_SAVED = it.id;
    CUR_FOLDER = Number(it.session);
    /* 저장한 자리에서 번호가 바로 보이게 — 상세 화면을 새로 그리고 여기에 머문다 */
    renderDoc(it);
    if ($('mdNo')) $('mdNo').value = it.docNo;
    A.switchView('minutes-doc');
    toast((changes.length
      ? ('저장했습니다. 이어진 회의록 ' + changes.length + '건의 연번도 함께 맞췄습니다.')
      : '저장했습니다.') + ' · ' + it.docNo);
  }

  /* 연번 미리보기 — 저장 전에 무엇이 바뀌는지 보여 준다 */
  function previewSeq() {
    var it = itemById(CUR_ID);
    if (!it) return;
    var noText = trim($('mdNo').value);
    var seq = parseSeq(noText);
    if (!seq) { toast('문서번호 끝에 -1호 처럼 연번을 적어 주세요.'); return; }
    var snapshot = JSON.parse(JSON.stringify(M.items));
    var changes = applySeq(it, seq);
    /* 미리보기만 하고 원래 값으로 되돌린다 */
    M.items.forEach(function (x) {
      var keep = null;
      snapshot.forEach(function (s) { if (s.id === x.id) keep = s; });
      if (keep) { x.seq = keep.seq; x.docNo = keep.docNo; }
    });
    var box = $('mdSeqList');
    if (!changes.length) {
      box.innerHTML = '<p class="mn-empty2">연번이 바뀌는 회의록이 없습니다.</p>';
    } else {
      box.innerHTML = '<table class="mn-seqtbl"><tbody>' + changes.map(function (c) {
        return '<tr><td class="mn-seqfrom">-' + c.from + '</td><td class="mn-seqarrow">→</td>' +
          '<td class="mn-seqto">-' + c.to + '</td><td class="mn-seqtitle">' + esc(c.title) + '</td></tr>';
      }).join('') + '</tbody></table>';
    }
    $('mdSeqModal').hidden = false;
  }

  /* ------------------------------------------------------------------ 새 회의록 · 파일 올리기 */
  /* 새 회의록은 목사님이 주신 한글 표를 빈 양식으로 시작한다 — 회의 내용만 비운다 */
  function templateForm() {
    var src = null, i;
    for (i = 0; i < M.items.length; i++) if (M.items[i].id === 'm-268806' && M.items[i].form) { src = M.items[i].form; break; }
    if (!src) {
      var s = window.CertMinutesSeed;
      if (s && s.items) s.items.forEach(function (x) { if (!src && x.id === 'm-268806' && x.form) src = x.form; });
    }
    if (!src) return null;
    var tb = JSON.parse(JSON.stringify(src));
    tb.cells.forEach(function (c) {
      var t = ex(c.t);
      if (/^(공지사항|회의안건|결정사항)/.test(t)) {
        var n1 = cellRight(tb, c);
        if (n1) n1.t = '';
        return;
      }
      if (['장소', '노회회기', '기도', '성경', '설교'].indexOf(t) > -1) {
        var n2 = cellRight(tb, c);
        if (n2) n2.t = '';
      }
      if (t === '년') {
        var y = cellLeft(tb, c), m = cellRight(tb, c);
        if (y) y.t = '';
        if (m) m.t = '';
      }
      if (t === '월') {
        var d = cellRight(tb, c);
        if (d) d.t = '';
      }
      if (/^일\(/.test(t)) c.t = '일(  )';
    });
    return tb;
  }

  function newDoc(sessionNo) {
    load();
    var no = Number(sessionNo || CUR_FOLDER || (M.folders[0] && M.folders[0].no) || 88);
    var today = A.todayISO();
    var it = {
      id: newId(), session: no, sessionName: folderOf(no).name,
      round: '', date: today, time: '', place: '', title: autoTitle(folderOf(no).name, ''),
      lead: '', prayer: '', verse: '', sermon: '', photos: [], attNote: '',
      notice: '', agenda: '', decision: '',
      attend: ROLES.map(function (r) { return { role: r, name: ROLE_NAMES[r], on: true }; }),
      sourceFile: '', seq: 1, pin: false, form: templateForm(), bodyText: '', createdAt: new Date().toISOString()
    };
    it.updatedAt = it.createdAt;
    it.noBase = autoBase(it);
    /* 같은 날짜 묶음의 다음 연번 */
    var g = M.items.filter(function (x) { return x.date === it.date && Number(x.session) === no; });
    var max = 0;
    g.forEach(function (x) { if (x.seq > max) max = x.seq; });
    it.seq = max + 1;
    it.docNo = docNoOf(it);
    if (it.form) applyHeadToForm(it, { date: it.date, place: '', round: '', lead: '', prayer: '', verse: '', sermon: '', attend: it.attend });
    M.items.push(it);
    syncFolders();
    save();
    markLocalChange();
    CUR_FOLDER = no;
    openDoc(it.id, { focus: true });
    toast('새 회의록을 열었습니다. 회기와 일자를 고치고 저장을 누르면 그 회기 폴더에 들어갑니다.');
  }

  function pickFile() {
    var inp = $('mnFile');
    if (inp) { inp.value = ''; inp.click(); }
  }

  function onFile(e) {
    var f = e.target.files && e.target.files[0];
    if (!f) return;
    load();
    var no = Number(CUR_FOLDER || (M.folders[0] && M.folders[0].no) || 88);
    var today = A.todayISO();
    var it = {
      id: newId(), session: no, sessionName: folderOf(no).name, round: '',
      date: today, time: '', place: '',
      title: String(f.name).replace(/\.[^.]+$/, ''),
      prayer: '', verse: '', sermon: '',
      notice: '', agenda: '', decision: '',
      attend: ROLES.map(function (r) { return { role: r, name: ROLE_NAMES[r], on: true }; }),
      sourceFile: f.name, seq: 1, pin: false, form: null, bodyText: '',
      createdAt: new Date().toISOString()
    };
    it.noBase = autoBase(it);
    var g = M.items.filter(function (x) { return x.date === it.date && Number(x.session) === no; });
    var max = 0;
    g.forEach(function (x) { if (x.seq > max) max = x.seq; });
    it.seq = max + 1;
    it.docNo = docNoOf(it);

    var ext = (String(f.name).split('.').pop() || '').toLowerCase();
    var done = function (text) {
      if (text) it.bodyText = text;
      it.updatedAt = it.createdAt;
      M.items.push(it);
      syncFolders();
      save();
      markLocalChange();
      CUR_FOLDER = no;
      openDoc(it.id);
      toast('파일을 회의록으로 열었습니다. 회기·시행일자를 확인하고 저장을 누르세요.');
    };
    if (ext === 'txt' || ext === 'md' || ext === 'csv') {
      var r = new FileReader();
      r.onload = function () { done(String(r.result || '')); };
      r.onerror = function () { done(''); };
      r.readAsText(f);
    } else {
      done('');
    }
  }

  function addFolder() {
    load();
    var v = window.prompt('새 회기 폴더의 회기 번호를 넣으세요.\n예) 109  →  제109회기', String((M.folders.length ? M.folders[M.folders.length - 1].no + 1 : 88)));
    if (v == null) return;
    var n = parseInt(String(v).replace(/[^0-9]/g, ''), 10);
    if (!n) { toast('회기 번호를 숫자로 넣어 주세요.'); return; }
    if (M.folders.some(function (f) { return Number(f.no) === n; })) {
      toast('제' + n + '회기 폴더가 이미 있습니다.');
      return;
    }
    M.folders.push({ no: n, name: '제' + n + '회기' });
    syncFolders();
    save();
    markLocalChange();
    renderFolders();
    toast('제' + n + '회기 폴더를 만들었습니다.');
  }

  function delDoc() {
    var it = itemById(CUR_ID);
    if (!it) return;
    if (!window.confirm('이 회의록을 목록에서 지울까요?\n' + it.docNo + ' · ' + it.title + '\n(드라이브의 원본 파일은 그대로 남습니다)')) return;
    M.items = M.items.filter(function (x) { return x.id !== it.id; });
    M.removed = M.removed || [];
    M.tomb = M.tomb || {};
    if (M.removed.indexOf(it.id) < 0) M.removed.push(it.id);
    M.tomb[it.id] = nowMs();
    save();
    syncFolders();
    markLocalChange();
    toast('목록에서 지웠습니다.');
    A.switchView('minutes-folder');
  }

  /* ------------------------------------------------------------------ 내보내기
     목사님이 주신 한글 표를 그대로 A4 세로 지면으로 세운다. 여백·글자 크기·칸 너비를
     원본(210×297mm, 여백 15mm, 10pt, 줄 160%)에 맞추고, 쪽마다 같은 서식을 쓴다.
     내용이 한 쪽을 넘으면 다음 쪽으로 넘어가며 표의 머리행을 다시 세운다. */
  var A4_OUT_W = 1654, A4_OUT_H = 2339;            /* 200dpi A4 */
  var OUT_CANVASES = [], OUT_BASE = '';

  function pageHeadHtml(v) {
    return '<div class="mn-a4-head"><span>대한예수교장로회총회(백석)</span><span><b>' +
      esc(trim(v.sessionName) || '') + '</b> / 서울강동노회</span></div>';
  }
  function pageFootInner(n, total) {
    return (total > 1 ? '<span class="mn-a4-pg">' + n + '쪽</span>' : '<span></span>') +
      '<span class="mn-a4-org"><span>대한예수교장로회 백석총회 서울강동노회</span>' +
      '<span>Baekseok General Assembly of the Presbyterian Church of Korea Seoul Gangdong Presbytery</span></span>';
  }

  /* 총회 공문 첨부 — 표 아래 같은 괘선의 칸 하나. 사진은 원래 비율로 칸 안에 앉힌다. */
  function attachBoxHtml(it, hMm) {
    var ph = (it && Array.isArray(it.photos)) ? it.photos : [];
    var body;
    if (ph.length) {
      body = '<div class="mn-att-photos">' + ph.map(function (s) {
        return '<span class="mn-att-photo" data-src="' + s + '" style="background-image:url(' + s + ')"></span>';
      }).join('') + '</div>';
    } else {
      body = '<div class="mn-att-empty">총회 공문을 붙이는 자리</div>';
    }
    return '<div class="mn-attbox" style="height:' + hMm + 'mm">' +
      '<div class="mn-attbox-lab">총회 공문 첨부</div>' +
      '<div class="mn-attbox-cell">' + body + '</div></div>';
  }

  /* ---------------------------------------------------------------- 새 디자인 회의록 표
     시안(흰 바탕·남색 밴드·미색 라벨·8칸)을 화면과 A4 지면이 같은 마크업으로 쓴다.
     화면은 .mn-docpaper .mn-dt, 지면은 .mn-a4 .mn-dt 규칙이 각각의 크기를 정한다. */
  var DT_DASH = '—';

  function dtColsHtml() {
    var out = '<colgroup>';
    for (var i = 0; i < 8; i++) out += '<col style="width:12.5%">';
    return out + '</colgroup>';
  }

  function dtCellHtml(txt) {
    var t = trim(txt);
    return '<td class="v' + (t ? '' : ' dim') + '">' + (t ? esc(t) : DT_DASH) + '</td>';
  }

  function dtAttHtml(attend) {
    var list = (Array.isArray(attend) && attend.length) ? attend : ROLES.map(function (r) {
      return { role: r, name: ROLE_NAMES[r] || '', on: true };
    });
    var out = '<table class="mn-dt-att">';
    for (var r = 0; r < 2; r++) {
      out += '<tr>';
      for (var c = 0; c < 4; c++) {
        var i = r * 4 + c, role = ROLES[i];
        var a = list[i] || { role: role, name: '', on: true };
        var nm = trim(a.name);
        var on = a.on !== false;
        var txt = on ? (nm || ROLE_NAMES[role] || '') : '개인사정';
        out += '<th>' + esc(role) + '</th><td class="nm' + (on ? '' : ' off') + '">' + esc(txt) + '</td>';
      }
      out += '</tr>';
    }
    return out + '</table>';
  }

  function dtBandRow() {
    return '<tr><td class="mn-dt-band" colspan="8">회 의<small>MEETING</small></td></tr>';
  }

  /* ① 일시·장소·노회회기 ② 「예 배」 밴드 ③ 예배인도·기도·성경·설교 ④ 참석자 ⑤ 「회 의」 밴드 */
  function dtTopRowsHtml(v) {
    var wd = weekdayOf(v.date);
    var dateTxt = trim(v.date) ? (fmtDateLong(v.date) + (wd ? ' (' + wd + ')' : '') +
      (trim(v.time) ? '\u00a0\u00a0' + trim(v.time) : '')) : '';
    return '<tr>' +
        '<th class="mn-dt-lb">일시</th>' +
        '<td class="v' + (dateTxt ? '' : ' dim') + '" colspan="3">' + (dateTxt ? esc(dateTxt) : DT_DASH) + '</td>' +
        '<th class="mn-dt-lb">장소</th>' + dtCellHtml(v.place) +
        '<th class="mn-dt-lb">노회회기</th>' + dtCellHtml(v.round) +
      '</tr>' +
      '<tr><td class="mn-dt-band" colspan="8">예 배<small>WORSHIP</small></td></tr>' +
      '<tr>' +
        '<th class="mn-dt-lb">예배인도</th>' + dtCellHtml(v.lead) +
        '<th class="mn-dt-lb">기도</th>' + dtCellHtml(v.prayer) +
        '<th class="mn-dt-lb">성경</th>' + dtCellHtml(v.verse) +
        '<th class="mn-dt-lb">설교</th>' + dtCellHtml(v.sermon) +
      '</tr>' +
      '<tr><th class="mn-dt-lb">참석자</th><td class="attcell" colspan="7">' + dtAttHtml(v.attend) + '</td></tr>' +
      dtBandRow();
  }

  /* 회의 내용 본문 — 한 줄이 한 문단(<p>). 빈 줄은 빈 문단으로 높이를 지킨다. */
  function dtParasHtml(paras) {
    if (!paras || !paras.length) return '<p class="mn-dt-gap">&nbsp;</p>';
    return paras.map(function (ln) {
      return ln === '' ? '<p class="mn-dt-gap">&nbsp;</p>' : '<p>' + esc(ln) + '</p>';
    }).join('');
  }

  function dtRowHtml(label, paras, opts) {
    opts = opts || {};
    return '<tr class="mn-dt-row">' +
      '<th class="mn-dt-lb">' + esc(label) + (opts.cont ? '<span class="mn-dt-cont">계속</span>' : '') + '</th>' +
      '<td class="mn-dt-txt" colspan="7"><div class="mn-dt-body' + (opts.tall ? ' tall' : '') + '">' +
      dtParasHtml(paras) + '</div></td></tr>';
  }

  function splitParas(txt) {
    var s = String(txt == null ? '' : txt).replace(/\r\n?/g, '\n');
    if (!s.replace(/\s+/g, '')) return [];
    return s.split('\n');
  }

  /* 화면의 회의록 표 (머리줄 + 표) — 읽기 전용, 수정은 위 입력칸에서 */
  function docTableHtml(v) {
    return '<div class="mn-dochead"><span>대한예수교장로회총회(백석)</span><span><b>' +
        esc(trim(v.sessionName) || '') + '</b> / 서울강동노회</span></div>' +
      '<div class="mn-dtwrap"><table class="mn-dt">' + dtColsHtml() + '<tbody>' +
        dtTopRowsHtml(v) +
        dtRowHtml('공지사항', splitParas(v.notice), {}) +
        dtRowHtml('회의안건', splitParas(v.agenda), {}) +
        dtRowHtml('결정사항', splitParas(v.decision), { tall: true }) +
      '</tbody></table></div>';
  }

  function makePage(v, inner) {
    var el = document.createElement('div');
    el.className = 'mn-a4';
    el.innerHTML = pageHeadHtml(v) + '<div class="mn-a4-doc">' + inner + '</div>' +
      '<div class="mn-a4-foot">' + pageFootInner(1, 1) + '</div>';
    return el;
  }

  /* 새 디자인 지면 — 문단 단위로 쪽을 나누고, 한 문단이 한 쪽을 넘으면 그 문단만 이어 짓는다.
     쪽이 넘어가면 「회 의」 밴드를 다시 세우고, 이어지는 칸 라벨에는 「계속」을 붙인다. */
  function buildMinutesPages(host, it, v) {
    var secs = [
      { label: '공지사항', text: v.notice, tall: false },
      { label: '회의안건', text: v.agenda, tall: false },
      { label: '결정사항', text: v.decision, tall: true }
    ];
    var doc = null, tbody = null, contentRows = 0;

    function newPage(first) {
      var el = makePage(v, '<table class="mn-dt">' + dtColsHtml() + '<tbody>' +
        (first ? dtTopRowsHtml(v) : dtBandRow()) + '</tbody></table>');
      host.appendChild(el);
      doc = el.querySelector('.mn-a4-doc');
      tbody = doc.querySelector('table.mn-dt > tbody');
      contentRows = 0;
    }
    function isOver() { return doc.scrollHeight > doc.clientHeight + 1; }
    /* 잠깐 붙여 보고 들어가는지 잰다 — 자리에는 남기지 않는다 */
    function measure(html) {
      tbody.insertAdjacentHTML('beforeend', html);
      var ok = !isOver();
      tbody.removeChild(tbody.lastElementChild);
      return ok;
    }
    function push(html) { tbody.insertAdjacentHTML('beforeend', html); contentRows += 1; }

    function fitCount(sec, rest, cont) {
      if (measure(dtRowHtml(sec.label, rest, { tall: sec.tall, cont: cont }))) return rest.length;
      var lo = 0, hi = rest.length - 1;
      while (lo < hi) {
        var mid = Math.ceil((lo + hi) / 2);
        if (measure(dtRowHtml(sec.label, rest.slice(0, mid), { tall: sec.tall, cont: cont }))) lo = mid;
        else hi = mid - 1;
      }
      return lo;
    }

    newPage(true);

    secs.forEach(function (sec) {
      var paras = splitParas(sec.text);
      if (!paras.length) {
        var emptyRow = dtRowHtml(sec.label, [], { tall: sec.tall });
        if (!measure(emptyRow)) newPage(false);
        push(emptyRow);
        return;
      }
      var i = 0, cont = false;
      while (i < paras.length) {
        var rest = paras.slice(i);
        var fit = fitCount(sec, rest, cont);
        if (fit >= rest.length) {
          push(dtRowHtml(sec.label, rest, { tall: sec.tall, cont: cont }));
          i = paras.length;
          break;
        }
        if (fit > 0) {
          push(dtRowHtml(sec.label, rest.slice(0, fit), { tall: sec.tall, cont: cont }));
          i += fit;
          cont = true;
          newPage(false);
          continue;
        }
        /* 이 쪽에는 한 줄도 안 들어간다 — 쪽이 비었으면 한 문단이 한 쪽을 넘는 경우 */
        if (contentRows > 0) { newPage(false); continue; }

        var text = paras[i];
        var lo = 1, hi = text.length;
        while (lo < hi) {
          var mid = Math.ceil((lo + hi) / 2);
          if (measure(dtRowHtml(sec.label, [text.slice(0, mid)], { tall: sec.tall, cont: cont }))) lo = mid;
          else hi = mid - 1;
        }
        var cut = Math.max(1, lo);
        var sp = text.lastIndexOf(' ', cut - 1);
        if (sp >= 1 && sp >= Math.floor(cut * 0.5)) cut = sp + 1;
        push(dtRowHtml(sec.label, [text.slice(0, cut)], { tall: sec.tall, cont: cont }));
        paras[i] = text.slice(cut);
        cont = true;
        newPage(false);
      }
    });

    /* 총회 공문 첨부 — 마지막 쪽 남는 자리에 앉힌다. 자리가 모자라면 다음 쪽으로 */
    var last = host.lastElementChild;
    var ldoc = last.querySelector('.mn-a4-doc');
    var ltbl = ldoc.querySelector('table.mn-dt');
    var top = ldoc.getBoundingClientRect().top;
    var usedPx = (ltbl ? ltbl.getBoundingClientRect().bottom : top) - top;
    var remainMm = (ldoc.clientHeight - usedPx) / 3.7795;
    var ph = (it.photos || []);
    var has = ph.length > 0;
    var want = has ? 45 : 18;
    var need = has ? 20 : 14;
    if (remainMm - 1.5 >= need) {
      ldoc.insertAdjacentHTML('beforeend', attachBoxHtml(it, Math.min(want, remainMm - 1.5)));
    } else if (has) {
      /* 공문 사진이 있으면 다음 쪽에라도 넣는다 */
      host.appendChild(makePage(v, attachBoxHtml(it, want)));
    }
    return host.children.length;
  }

  /* 쪽 나누기 — 한글 표(it.form)가 있는 회의록은 새 디자인 지면으로, 없는 문서는 글로 지면에 세운다 */
  function buildPages(it, v) {
    var host = $('mdSheet');
    if (!host) return 0;
    host.innerHTML = '';
    var total = it.form
      ? buildMinutesPages(host, it, v)
      : (host.appendChild(makePage(v, '<div class="mn-a4-body">' + bodyRender(it.bodyText) + '</div>')), host.children.length);

    /* 쪽마다 넘침을 막는다 — 문단 쪽 나눔으로 이미 맞췄고, 그래도 넘치면 그 쪽 글자만 줄인다 */
    Array.prototype.forEach.call(host.children, function (pg, i) {
      var d = pg.querySelector('.mn-a4-doc');
      var fs = 10;
      pg.style.fontSize = fs + 'pt';
      var over = function () {
        var t = d.querySelector('table.mn-dt') || d.querySelector('table.mn-tbl');
        return d.scrollHeight > d.clientHeight + 1 ||
          (t && t.getBoundingClientRect().width > d.clientWidth + 1);
      };
      while (over() && fs > 4) {
        fs = Math.round((fs - 0.2) * 10) / 10;
        pg.style.fontSize = fs + 'pt';
      }
      pg.querySelector('.mn-a4-foot').innerHTML = pageFootInner(i + 1, total);
    });
    return total;
  }

  function normCanvas(src) {
    var cv = document.createElement('canvas');
    cv.width = A4_OUT_W; cv.height = A4_OUT_H;
    var g = cv.getContext('2d');
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, cv.width, cv.height);
    g.drawImage(src, 0, 0, A4_OUT_W, A4_OUT_H);
    return cv;
  }

  /* 사진을 원래 비율 그대로 칸 안에 앉힌다 — 캔버스에 뜨기 전에 크기를 확정한다 */
  function prepareAttImages() {
    var pages = Array.prototype.slice.call($('mdSheet').children);
    return pages.reduce(function (p, pg) {
      return p.then(function () {
        var imgs = Array.prototype.slice.call(pg.querySelectorAll('.mn-att-photo'));
        if (!imgs.length) return null;
        return Promise.all(imgs.map(function (b) {
          return new Promise(function (res) {
            var im = new Image();
            im.onload = function () { res({ b: b, w: im.naturalWidth, h: im.naturalHeight }); };
            im.onerror = function () { res({ b: b, w: 4, h: 3 }); };
            im.src = b.getAttribute('data-src') || '';
          });
        })).then(function (sizes) {
          var cell = pg.querySelector('.mn-attbox-cell');
          if (!cell) return;
          var cap = cell.querySelector('.mn-att-cap');
          var pad = 2 * 1.2 * 3.7795;
          var availW = cell.clientWidth - pad;
          var availH = cell.clientHeight - pad - (cap ? cap.getBoundingClientRect().height + 4 : 0);
          var n = imgs.length, gap = 2 * 3.7795;
          var oneW = (availW - gap * (n - 1)) / n;
          sizes.forEach(function (s) {
            var k = Math.min(oneW / s.w, availH / s.h);
            s.b.style.width = Math.max(1, Math.round(s.w * k)) + 'px';
            s.b.style.height = Math.max(1, Math.round(s.h * k)) + 'px';
          });
        });
      });
    }, Promise.resolve());
  }

  function capturePages() {
    if (typeof window.html2canvas !== 'function') return Promise.reject(new Error('이미지 도구를 불러오지 못했습니다.'));
    var nodes = Array.prototype.slice.call($('mdSheet').children);
    var list = [];
    return nodes.reduce(function (p, node) {
      return p.then(function () {
        var r = node.getBoundingClientRect();
        return window.html2canvas(node, {
          scale: 2.4, backgroundColor: '#ffffff', useCORS: true, logging: false,
          width: Math.round(r.width), height: Math.round(r.height),
          windowWidth: Math.round(r.width) + 40, windowHeight: Math.round(r.height) + 40
        }).then(function (src) { list.push(normCanvas(src)); });
      });
    }, Promise.resolve()).then(function () { return list; });
  }

  /* 파일 이름 — 제88회기_임원회-1차_2026-10-20_회의록 */
  function exportBase(v) {
    var r = roundNo(v.round);
    var base = [trim(v.sessionName), '임원회' + (r ? '-' + r : ''), trim(v.date), '회의록']
      .filter(Boolean).join('_');
    return (base || '회의록').replace(/[\\/:*?"<>|]/g, '-');
  }

  function openPreview(v, canvases) {
    OUT_CANVASES = canvases;
    OUT_BASE = exportBase(v);
    var stage = $('mdPrevStage');
    if (stage) {
      stage.innerHTML = canvases.map(function (cv) {
        var url = '';
        try { url = cv.toDataURL('image/jpeg', 0.9); } catch (e) { return ''; }
        return '<img alt="" src="' + url + '">';
      }).join('');
      stage.scrollTop = 0;
    }
    if ($('mdPrevTitle')) $('mdPrevTitle').textContent = trim(v.title) || '회의록';
    if ($('mdPrevModal')) $('mdPrevModal').hidden = false;
  }

  function doExport() {
    var it = itemById(CUR_ID);
    if (!it) return;
    syncTable();
    var v = headValues(it);
    var btn = $('mdExport');
    if (btn) btn.disabled = true;
    if ($('mdPrevModal')) $('mdPrevModal').hidden = false;
    if ($('mdPrevStage')) $('mdPrevStage').innerHTML = '<p class="mn-prevwait">회의록을 만드는 중…</p>';
    if ($('mdPrevTitle')) $('mdPrevTitle').textContent = trim(v.title) || '회의록';
    /* 글꼴이 다 앉은 뒤에 쪽을 나눈다 — 글꼴이 바뀌면 줄 높이도 달라져 쪽 나눔이 어긋난다 */
    var fonts = (document.fonts && document.fonts.ready) ? document.fonts.ready : Promise.resolve();
    fonts.then(function () {
      return new Promise(function (res) { setTimeout(res, 60); });
    }).then(function () {
      var total = buildPages(it, v);
      if (!total) { toast('회의록을 만들지 못했습니다. 잠시 뒤 다시 눌러 주세요.'); throw new Error('empty'); }
      if ($('mdPrevStage')) $('mdPrevStage').innerHTML = '<p class="mn-prevwait">' + total + '쪽으로 만드는 중…</p>';
      return total;
    }).then(prepareAttImages).then(capturePages).then(function (list) {
      if (btn) btn.disabled = false;
      if (!list.length) throw new Error('empty');
      openPreview(v, list);
    }).catch(function (e) {
      console.error(e);
      if (btn) btn.disabled = false;
      if ($('mdPrevStage')) $('mdPrevStage').innerHTML = '<p class="mn-prevwait">회의록을 만들지 못했습니다. 잠시 뒤 다시 눌러 주세요.</p>';
    });
  }

  function closePreview() {
    if ($('mdPrevModal')) $('mdPrevModal').hidden = true;
  }

  function sendJpg() {
    if (!OUT_CANVASES.length) { toast('먼저 미리보기를 만들어 주세요.'); return; }
    var n = OUT_CANVASES.length;
    var i = 0;
    var step = function () {
      if (i >= n) return;
      var k = i;
      OUT_CANVASES[k].toBlob(function (blob) {
        if (!blob || blob.size < 8000) { toast('JPG를 만들지 못했습니다. 잠시 뒤 다시 눌러 주세요.'); return; }
        var name = OUT_BASE + (n > 1 ? '_' + (k + 1) + '쪽' : '') + '.jpg';
        if (n === 1) {
          closePreview();
          A.openSheet({
            title: 'JPG로 보내기',
            msg: 'A4 한 장 JPG로 만들었습니다.',
            blob: blob, url: URL.createObjectURL(blob), name: name, preview: true, kind: 'jpg',
            warn: A.inAppBrowser && A.inAppBrowser() ? '앱 안의 브라우저에서 열려 있어 파일 내려받기가 막힐 수 있습니다. 오른쪽 위 ⋮ → ‘다른 브라우저로 열기’로 크롬에서 열면 확실합니다.' : '',
            hint: '<b>저장</b>을 누르면 휴대폰의 <b>다운로드</b> 폴더에 들어갑니다. 아무 일도 없으면 <b>위 그림을 눌러 크게 띄운 뒤 손가락으로 길게 눌러</b> ‘이미지 저장’을 고르세요.'
          });
          return;
        }
        A.downloadBlob(blob, name);
        i += 1;
        setTimeout(step, 700);
      }, 'image/jpeg', 0.95);
    };
    if (n > 1) {
      closePreview();
      toast(n + '쪽 JPG를 쪽마다 따로 저장합니다. 다운로드 폴더를 확인해 주세요.');
    }
    step();
  }

  function sendPdf() {
    if (!OUT_CANVASES.length) { toast('먼저 미리보기를 만들어 주세요.'); return; }
    var pages = OUT_CANVASES.map(function (cv) {
      return { jpeg: A.dataUrlBytes(cv.toDataURL('image/jpeg', 0.95)), w: cv.width, h: cv.height };
    });
    var bytes = A.buildPdfPages(pages);
    var blob = new Blob([bytes], { type: 'application/pdf' });
    if (!blob.size) { toast('PDF를 만들지 못했습니다. 잠시 뒤 다시 눌러 주세요.'); return; }
    closePreview();
    A.openSheet({
      title: 'PDF로 보내기',
      msg: 'A4 ' + pages.length + '쪽 PDF 파일을 만들었습니다.',
      blob: blob, url: URL.createObjectURL(blob), name: OUT_BASE + '.pdf', file: true, kind: 'pdf',
      fileNote: 'A4 ' + pages.length + '쪽 · ' + Math.round(blob.size / 1024) + 'KB',
      warn: A.inAppBrowser && A.inAppBrowser() ? '앱 안의 브라우저에서 열려 있어 파일 내려받기가 막힐 수 있습니다. 오른쪽 위 ⋮ → ‘다른 브라우저로 열기’로 크롬에서 열면 확실합니다.' : '',
      hint: '<b>저장</b>을 누르면 휴대폰의 <b>다운로드</b> 폴더에 들어갑니다. 안 되면 <b>새 창에서 열기</b>로 크롬 PDF 화면을 띄운 뒤 <b>오른쪽 위 내려받기</b>를 누르세요.'
    });
  }

  /* 회의 내용 세 칸의 엔터 자동 번호 — "1. 내용"에서 엔터 → "2. ", 들여 쓴 "1) 내용" → "2) "
     번호 없는 빈 줄이나 번호를 지워 빈 줄이 된 곳에서는 기본대로 줄만 바꾼다.
     커서가 줄 중간이면 그 줄을 둘로 나누고 뒷줄에 다음 번호를 붙인다. */
  function contentAutoNumber(e) {
    if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return;
    if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    var el = this;
    var v = el.value;
    var s = el.selectionStart, t = el.selectionEnd;
    if (s == null || t == null) return;
    var lineStart = v.lastIndexOf('\n', s - 1) + 1;
    var before = v.slice(lineStart, s);
    var m = /^([ \t]*)(\d+)([.)])([ \t]?)/.exec(before);
    if (!m) return;
    var next = (parseInt(m[2], 10) + 1) + m[3] + (m[4] || ' ');
    var ins = '\n' + m[1] + next;
    e.preventDefault();
    el.setSelectionRange(s, t);
    var ok = false;
    try { ok = document.execCommand('insertText', false, ins); } catch (err) { ok = false; }
    if (!ok) {
      el.value = v.slice(0, s) + ins + v.slice(t);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }
    var pos = s + ins.length;
    el.setSelectionRange(pos, pos);
  }

  /* ------------------------------------------------------------------ 연결 */
  function bind() {
    if (!$('view-minutes')) return;

    if ($('mnFolders')) {
      $('mnFolders').addEventListener('click', function (e) {
        var b = e.target.closest ? e.target.closest('[data-folder]') : null;
        if (!b) return;
        CUR_FOLDER = Number(b.getAttribute('data-folder'));
        renderFolder(CUR_FOLDER);
        A.switchView('minutes-folder');
      });
    }
    if ($('mfTitle')) { /* 폴더 안 목록 */ }
    if ($('mfList')) {
      $('mfList').addEventListener('click', function (e) {
        var b = e.target.closest ? e.target.closest('[data-id]') : null;
        if (!b) return;
        openDoc(b.getAttribute('data-id'));
      });
    }

    if ($('mnBackBr')) $('mnBackBr').addEventListener('click', function () { A.switchView('ntbranch'); });
    if ($('mfBack')) $('mfBack').addEventListener('click', function () { renderFolders(); A.switchView('minutes'); });
    if ($('mdBack')) $('mdBack').addEventListener('click', function () { A.switchView('minutes-folder'); });

    if ($('mnNew')) $('mnNew').addEventListener('click', function () { newDoc(CUR_FOLDER); });
    if ($('mnUpload')) $('mnUpload').addEventListener('click', pickFile);
    if ($('mnAddFolder')) $('mnAddFolder').addEventListener('click', addFolder);
    if ($('mnFile')) $('mnFile').addEventListener('change', onFile);
    if ($('mfNew')) $('mfNew').addEventListener('click', function () { newDoc(CUR_FOLDER); });
    if ($('mfUpload')) $('mfUpload').addEventListener('click', pickFile);

    if ($('mdSave')) $('mdSave').addEventListener('click', saveDoc);
    if ($('mdExport')) $('mdExport').addEventListener('click', doExport);
    if ($('mdPrevClose')) $('mdPrevClose').addEventListener('click', closePreview);
    if ($('mdPrevJpg')) $('mdPrevJpg').addEventListener('click', sendJpg);
    if ($('mdPrevPdf')) $('mdPrevPdf').addEventListener('click', sendPdf);
    /* 위 칸에 적은 값이 표의 같은 자리에 따라 들어간다(저장 전에도) */
    var syncSoon = (function () {
      var t = 0;
      return function () {
        if (t) clearTimeout(t);
        t = setTimeout(function () { t = 0; syncTable(); }, 220);
      };
    })();
    ['mdTitle', 'mdNo', 'mdDate', 'mdPlace', 'mdLead', 'mdPrayer', 'mdVerse', 'mdSermon'].forEach(function (id) {
      var e = $(id);
      if (!e) return;
      e.addEventListener('input', syncSoon);
      e.addEventListener('change', function () { syncTable(); });
    });
    ['mdSession', 'mdRound'].forEach(function (id) {
      var e = $(id);
      if (!e) return;
      e.addEventListener('input', syncTitle);
      e.addEventListener('change', function () { syncTitle(); syncTable(); });
    });
    if ($('mdAttend')) {
      $('mdAttend').addEventListener('input', syncSoon);
      $('mdAttend').addEventListener('change', function () { syncTable(); });
    }
    /* 회의 내용 세 칸 — 고치면 표에 바로 반영되고, 엔터를 치면 번호가 이어진다 */
    ['mdNotice', 'mdAgenda', 'mdDecision'].forEach(function (id) {
      var e = $(id);
      if (!e) return;
      e.addEventListener('keydown', contentAutoNumber);
      e.addEventListener('input', syncSoon);
      e.addEventListener('change', function () { syncTable(); });
    });
    if ($('mdAttachRow')) {
      $('mdAttachRow').addEventListener('click', function (e) {
        var x = e.target.closest ? e.target.closest('.mn-thumb-x') : null;
        if (x) {
          var it = itemById(CUR_ID);
          if (!it) return;
          it.photos.splice(Number(x.getAttribute('data-i')), 1);
          renderAttach(it);
          return;
        }
        if (e.target && e.target.id === 'mdAttachAdd') {
          var inp = $('mdAttachFile');
          if (inp) { inp.value = ''; inp.click(); }
        }
      });
    }
    if ($('mdAttachFile')) $('mdAttachFile').addEventListener('change', onAttach);
    if ($('mdAttNote')) $('mdAttNote').addEventListener('input', function () {
      var it = itemById(CUR_ID);
      if (it) it.attNote = this.value;
    });
    if ($('mdDel')) $('mdDel').addEventListener('click', delDoc);
    if ($('mdPreview')) $('mdPreview').addEventListener('click', previewSeq);
    if ($('mdSeqClose')) $('mdSeqClose').addEventListener('click', function () { $('mdSeqModal').hidden = true; });
    if ($('mdSeqApply')) $('mdSeqApply').addEventListener('click', function () {
      $('mdSeqModal').hidden = true;
      saveDoc();
    });

    /* 문서번호 칸을 고치면 연번 미리보기를 권한다 */
    if ($('mdNo')) $('mdNo').addEventListener('change', function () {
      var it = itemById(CUR_ID);
      if (!it) return;
      if (parseSeq($('mdNo').value) && parseSeq($('mdNo').value) !== it.seq) {
        if ($('mdNote')) { $('mdNote').hidden = false; }
      }
    });

    /* 동기화 — 수동 버튼, 연결 키 입력, 상세 화면의 편집 감시 */
    var syBtns = document.querySelectorAll('[data-syncnow]');
    for (var si = 0; si < syBtns.length; si++) syBtns[si].addEventListener('click', syncNow);
    var keyBtns = document.querySelectorAll('[data-keygo]');
    for (var ki = 0; ki < keyBtns.length; ki++) {
      (function (btn) {
        var box = btn.closest ? btn.closest('[data-keybox]') : null;
        var inp = box ? box.querySelector('[data-keyinput]') : null;
        btn.addEventListener('click', function () { if (inp) connectWithKey(inp.value); });
        if (inp) inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); connectWithKey(inp.value); } });
      })(keyBtns[ki]);
    }
    if ($('mdFormCard')) {
      $('mdFormCard').addEventListener('input', function () { DOC_DIRTY = true; });
      $('mdFormCard').addEventListener('change', function () { DOC_DIRTY = true; });
    }
    if ($('mdAttachRow')) $('mdAttachRow').addEventListener('click', function () { DOC_DIRTY = true; });
    if ($('mdBody')) $('mdBody').addEventListener('input', function () { DOC_DIRTY = true; });
    syncBoot();
  }

  /* ------------------------------------------------------------------ 들어가기 */
  function enter(view) {
    load();
    if (view === 'minutes') renderFolders();
    else if (view === 'minutes-folder') {
      if (!CUR_FOLDER && M.folders.length) CUR_FOLDER = M.folders[M.folders.length - 1].no;
      renderFolder(CUR_FOLDER);
    } else if (view === 'minutes-doc') {
      var it = itemById(CUR_ID);
      if (it) renderDoc(it);
    }
    syncBoot();
    if (hasKey()) { if (SYNC.pending) push(); else pull(); }
  }

  window.CertMinutes = {
    enter: enter,
    openDoc: openDoc,
    newDoc: newDoc,
    keyChanged: keyChanged,
    /* 표 그리기·되담기 — 총회 공문 수신 화면도 같은 표를 쓴다 */
    renderTable: function (tb, path) { return tableHtml(tb, path || 't'); },
    collectTable: function (root, tb, path) { collectCellTexts(root, tb, path || 't'); },
    list: function () { load(); return M; },
    folderCount: function (no) { load(); return itemsOf(no).length; },
    totalCount: function () { load(); return M.items.length; }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();
})();
