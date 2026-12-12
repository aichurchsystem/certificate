/* ==========================================================================
   임원 회의 — 회기별 임원회의 회의록 대장 (대한예수교장로회(백석) 서울강동노회)

   화면 세 단
     1) 회기 폴더     — 제87회기·제88회기 … 회기별 폴더 카드 (건수·최근 일시)
     2) 폴더 안 목록  — 그 회기의 회의록 (연번·일시·제목·원본 파일명)
     3) 회의록 상세   — 문서번호·시행일자·제목 수정 + 원본 HWP 표를 그대로 옮긴 지면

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
  var DEF_BASE = '서울강동 제';

  var M = null;                 /* {folders:[{no,name}], items:[]} */
  var CUR_FOLDER = 0;           /* 지금 열어 둔 회기 번호 */
  var CUR_ID = '';              /* 지금 열어 둔 회의록 id */
  var JUST_SAVED = '';          /* 방금 저장한 회의록 — 목록 맨 위에 세운다 */
  var PENDING_SEQ = null;       /* 연번 고친 결과 미리보기 */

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
    var p = dparts(it.date) || { y: '0000', m: '00', d: '00' };
    return DEF_BASE + it.session + '/' + p.y.slice(2) + '/' + p.m + '/' + p.d;
  }
  function docNoOf(it) { return String(it.noBase || autoBase(it)) + '-' + it.seq + '호'; }

  function migrate() {
    M.removed = M.removed || [];
    M.items.forEach(function (it) {
      if (!it.session) {
        var m = /(\d+)/.exec(String(it.sessionName || it.round || ''));
        it.session = m ? parseInt(m[1], 10) : 0;
      }
      it.sessionName = it.sessionName || ('제' + it.session + '회기');
      if (it.seq == null || !it.seq) it.seq = parseSeq(it.docNo) || 1;
      if (!it.noBase) it.noBase = baseOf(it.docNo) || autoBase(it);
      it.docNo = docNoOf(it);
      if (!it.title) it.title = it.sessionName + ' 임원회의';
      if (it.pin == null) it.pin = false;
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
        var text = String(cell.t == null ? '' : cell.t);
        var classes = ['mn-c'];
        if ((cell.cs || 1) >= cols) classes.push('mn-full');
        if (isLabel(text) || ((cell.rs || 1) > 1 && !trim(text).match(/^[\d,]+$/))) classes.push('mn-lb');
        if (isNum(text)) classes.push('mn-num');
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
      if (el) c.t = el.innerHTML.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, '');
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
  }

  function renderDoc(it) {
    if ($('mdFolderName')) $('mdFolderName').textContent = it.sessionName || ('제' + it.session + '회기');
    if ($('mdTitle')) $('mdTitle').value = it.title || '';
    if ($('mdDate')) $('mdDate').value = it.date || '';
    if ($('mdNo')) $('mdNo').value = it.docNo || '';
    if ($('mdPin')) $('mdPin').checked = !!it.pin;
    if ($('mdPlace')) $('mdPlace').value = it.place || '';
    if ($('mdSrc')) $('mdSrc').textContent = it.sourceFile || '원본 파일 없음';
    if ($('mdRound')) $('mdRound').value = it.round || '';

    var sel = $('mdSession');
    if (sel) {
      sel.innerHTML = M.folders.map(function (f) {
        return '<option value="' + f.no + '"' + (Number(f.no) === Number(it.session) ? ' selected' : '') + '>' +
          esc(f.name || ('제' + f.no + '회기')) + '</option>';
      }).join('');
    }

    /* 회의 내용 — 회의록을 글로 옮긴 본문. 그 자리에서 고친다(저장은 아래 저장 단추). */
    var bbody = $('mdBody');
    if (bbody) {
      bbody.innerHTML = '<div class="mn-plain mn-bodytext" contenteditable="true" spellcheck="false" data-k="body"' +
        ' data-ph="회의 내용을 여기에 적으세요. 저장을 누르면 이 기기에 남습니다.">' +
        bodyRender(it.bodyText) + '</div>';
    }
    if ($('mdBodyNote')) $('mdBodyNote').textContent = bodyNoteOf(it);

    /* 회의록 지면 — 원본 표가 있는 건만 세운다. 글 본문과 함께 본다. */
    var host = $('mdForm');
    if (host) {
      if (it.form) {
        host.innerHTML = tableHtml(it.form, 't');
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
  }

  function bodyNoteOf(it) {
    var src = String(it.sourceFile || '').toLowerCase();
    if (it.form && trim(it.bodyText)) return '회의록을 글로 옮긴 본문입니다 · 눌러서 고치고 저장을 누르면 이 기기에 남습니다';
    if (it.form) return '이 회의록은 아직 글로 옮기지 않았습니다 · 눌러서 적을 수 있습니다';
    if (/\.(pptx?|key)$/.test(src)) return '발표자료에서 뽑은 글입니다 · 눌러서 고칠 수 있습니다';
    if (/\.(jpe?g|png|gif|webp|bmp)$/.test(src)) return '그림으로 받은 원본의 안내 글입니다 · 눌러서 고칠 수 있습니다';
    return '문서 내용을 여기에 적거나 붙여 넣으세요 · 저장을 누르면 이 기기에 남습니다';
  }

  /* 본문 그리기 — 줄마다 <div>. 절 이름(예배·공지사항…)은 굵게 세워 문서처럼 읽히게. */
  function bodyRender(txt) {
    var lines = String(txt == null ? '' : txt).split('\n');
    if (trim(txt) === '') return '';
    var heads = ['예배', '참석자', '공지사항', '회의안건', '결정사항', '고시심의 대상', '정치심의 대상'];
    return lines.map(function (ln) {
      var t = trim(ln);
      var cls = heads.indexOf(t) > -1 ? ' class="mn-bh"' : '';
      return '<div' + cls + '>' + (t ? esc(ln).replace(/\u3000/g, ' ') : '') + '</div>';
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
    h = h.replace(/\u00a0/g, ' ');
    h = h.replace(/^\n+/, '');
    return h.replace(/\n+$/, '');
  }

  function saveDoc() {    var it = itemById(CUR_ID);
    if (!it) return;
    var sel = $('mdSession');
    var oldSession = Number(it.session), oldDate = it.date, oldNo = it.docNo;
    var newSession = sel ? Number(sel.value) : oldSession;
    var noText = trim($('mdNo') ? $('mdNo').value : '');
    var date = $('mdDate') ? $('mdDate').value : it.date;
    var pin = $('mdPin') ? $('mdPin').checked : !!it.pin;

    if (!date) { toast('시행일자를 넣어 주세요.'); return; }
    if (!trim($('mdTitle').value)) { toast('제목을 넣어 주세요.'); return; }

    it.title = trim($('mdTitle').value);
    it.place = trim($('mdPlace') ? $('mdPlace').value : '');
    it.date = date;
    it.session = newSession;
    it.sessionName = folderOf(newSession).name;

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

    /* 지면에서 고친 글자를 자료로 */
    var host = $('mdForm');
    if (host && it.form) collectCellTexts(host, it.form, 't');

    /* 연번이 바뀌었으면 같은 날짜 묶음의 뒤 연번을 밀거나 당긴다 */
    var changes = [];
    if (seq !== it.seq) changes = applySeq(it, seq);
    else it.seq = seq;

    it.docNo = docNoOf(it);
    it.updatedAt = new Date().toISOString();
    syncFolders();
    save();

    JUST_SAVED = it.id;
    CUR_FOLDER = Number(it.session);
    toast(changes.length
      ? ('저장했습니다. 이어지는 회의록 ' + changes.length + '건의 연번도 함께 맞췄습니다.')
      : '저장했습니다.');
    A.switchView('minutes-folder');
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
  function newDoc(sessionNo) {
    load();
    var no = Number(sessionNo || CUR_FOLDER || (M.folders[0] && M.folders[0].no) || 88);
    var today = A.todayISO();
    var it = {
      id: newId(), session: no, sessionName: folderOf(no).name,
      round: '', date: today, time: '', place: '', title: folderOf(no).name + ' 임원회의',
      sourceFile: '', seq: 1, pin: false, form: null, bodyText: '', createdAt: new Date().toISOString()
    };
    it.noBase = autoBase(it);
    /* 같은 날짜 묶음의 다음 연번 */
    var g = M.items.filter(function (x) { return x.date === it.date && Number(x.session) === no; });
    var max = 0;
    g.forEach(function (x) { if (x.seq > max) max = x.seq; });
    it.seq = max + 1;
    it.docNo = docNoOf(it);
    M.items.push(it);
    syncFolders();
    save();
    CUR_FOLDER = no;
    openDoc(it.id, { focus: true });
    toast('새 회의록을 열었습니다. 회기와 시행일자를 고치고 저장을 누르면 그 회기 폴더에 들어갑니다.');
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
      M.items.push(it);
      syncFolders();
      save();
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
    renderFolders();
    toast('제' + n + '회기 폴더를 만들었습니다.');
  }

  function delDoc() {
    var it = itemById(CUR_ID);
    if (!it) return;
    if (!window.confirm('이 회의록을 목록에서 지울까요?\n' + it.docNo + ' · ' + it.title + '\n(드라이브의 원본 파일은 그대로 남습니다)')) return;
    M.items = M.items.filter(function (x) { return x.id !== it.id; });
    M.removed = M.removed || [];
    if (M.removed.indexOf(it.id) < 0) M.removed.push(it.id);
    save();
    syncFolders();
    toast('목록에서 지웠습니다.');
    A.switchView('minutes-folder');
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
  }

  window.CertMinutes = {
    enter: enter,
    openDoc: openDoc,
    newDoc: newDoc,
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
