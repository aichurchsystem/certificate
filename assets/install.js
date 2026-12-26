/* ==========================================================================
   노회서기 — 노트북·폰에 앱으로 설치(홈 화면·작업 표시줄에 추가)
   2026-11-30 박재용 목사님: "목양일지처럼 노회문서도 노트북으로 앱을 깔 수 있게 해 줘"
   · 이미 앱 창(standalone)으로 열렸으면 설치 버튼을 감춘다.
   · 일반 브라우저로 열었으면 표지와 상단바 양쪽에 설치 버튼을 늘 보여 준다.
   · 크롬이 설치 신호(beforeinstallprompt)를 주면 누르는 즉시 설치 창을 띄우고,
     신호가 없으면(이미 취소했거나 사파리·엣지 등) 노트북·안드로이드·아이폰 순서를
     한 화면에 담은 안내를 연다. 카톡·네이버 안 브라우저면 크롬으로 옮기는 길을 준다.
   ※ 저장된 기록(localStorage·IndexedDB: 인명부·발급 이력·설정)은 건드리지 않는다.
   ========================================================================== */
(function () {
  'use strict';

  /* ── 주소 ── */
  var HOME = 'https://aichurchsystem.github.io/certificate/';
  try { HOME = new URL('./', location.href).href; } catch (e) {}
  var HOST = HOME.replace(/^https?:\/\//, '').replace(/\/+$/, '');
  var INTENT = 'intent://' + HOST + '/#Intent;scheme=https;'
    + 'package=com.android.chrome;'
    + 'S.browser_fallback_url=' + encodeURIComponent(HOME) + ';end';

  var STYLE_ID = 'nhInstallStyle';
  var MODAL_ID = 'installModal';

  /* ── 환경 판별 ── */
  function ua() { return navigator.userAgent || ''; }
  function isIOS() {
    return /iphone|ipad|ipod/i.test(ua())
      || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  }
  function isAndroid() { return /android/i.test(ua()); }
  function standalone() {
    try { if (window.matchMedia && matchMedia('(display-mode: standalone)').matches) return true; } catch (e) {}
    if (window.navigator.standalone === true) return true;
    return false;
  }
  function inAppName() {
    var s = ua(), n = '';
    if (/KAKAOTALK/i.test(s)) n = '카카오톡';
    else if (/NAVER\(inapp|DaumApps/i.test(s)) n = '네이버';
    else if (/Instagram/i.test(s)) n = '인스타그램';
    else if (/FBAN|FBAV|FB_IAB/i.test(s)) n = '페이스북';
    else if (/Line\//i.test(s)) n = '라인';
    else if (/TikTok|musical_ly/i.test(s)) n = '틱톡';
    else if (/Snapchat|Pinterest|Discord|MicroMessenger/i.test(s)) n = '앱';
    else if (/;\s?wv\)|Version\/4\.0 Chrome\/[\d.]+ Mobile Safari/i.test(s)) n = '앱';
    return n;
  }

  /* ── 작은 도구 ── */
  function $(id) { return document.getElementById(id); }
  function toast(msg) {
    if (window.CertApp && window.CertApp.toast) { try { window.CertApp.toast(msg); return; } catch (e) {} }
    var t = $('toast'); if (!t) return;
    t.textContent = msg; t.hidden = false;
    clearTimeout(window.__nhToast); window.__nhToast = setTimeout(function () { t.hidden = true; }, 2800);
  }
  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      try { return navigator.clipboard.writeText(text); } catch (e) {}
    }
    return new Promise(function (res, rej) {
      try {
        var t = document.createElement('textarea');
        t.value = text; t.style.position = 'fixed'; t.style.top = '-1000px'; t.style.opacity = '0';
        document.body.appendChild(t); t.select();
        var ok = document.execCommand('copy'); t.remove();
        ok ? res() : rej(new Error('copy'));
      } catch (e) { rej(e); }
    });
  }

  /* ── 스타일 (이 파일 하나로 끝나게 여기서 넣는다) ── */
  function css() {
    if ($(STYLE_ID)) return;
    var s = document.createElement('style');
    s.id = STYLE_ID;
    s.textContent = [
      /* 상단바 설치 버튼 — 하늘빛 테두리로 눈에 띄게 */
      '.topbar #installBtn{border-color:rgba(159,212,239,.72);background:rgba(159,212,239,.16);',
      'color:#EAF6FF;display:inline-flex;align-items:center;gap:5px;font-weight:700}',
      '.topbar #installBtn[hidden]{display:none!important}',
      '.topbar #installBtn .ib-short{display:none}',
      '.topbar #installBtn .ib-sub{font-size:10.5px;font-weight:700;color:#B9DAEE;letter-spacing:0}',
      /* 좁은 폰에서는 단추를 줄여 상단 줄이 두 줄로 늘어나지 않게 한다 */
      '@media (max-width:640px){.topbar #installBtn .ib-sub{display:none}}',
      '@media (max-width:560px){.topbar #installBtn .ib-full{display:none}'
      + '.topbar #installBtn .ib-short{display:inline}.topbar .eyebrow{word-break:keep-all}}',
      /* 표지의 설치 버튼 — 두 발급 단추보다 한 단계 아래, 그래도 단추로 보이게 */
      '#cvInstall{display:inline-flex;align-items:center;justify-content:center;gap:8px;',
      'min-height:48px;margin:18px 0 0;padding:0 20px;border-radius:15px;',
      'border:1.5px solid rgba(159,212,239,.55);background:rgba(159,212,239,.12);',
      'color:#DCEFFB;font-family:inherit;font-size:16px;font-weight:800;letter-spacing:-.2px;',
      'box-shadow:inset 0 1px 0 rgba(255,255,255,.14);',
      '-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px)}',
      '#cvInstall[hidden]{display:none!important}',
      '#cvInstall:active{transform:translateY(1px);background:rgba(159,212,239,.2)}',
      '#cvInstall:focus-visible{outline:3px solid #9FD4EF;outline-offset:3px}',
      '#cvInstall .ib-ico{width:18px;height:18px;flex:0 0 18px;opacity:.95}',
      '#cvInstall .ib-sub{font-size:12.5px;font-weight:700;color:#9FC6DE;letter-spacing:0}',
      'body.nh-installed #cvInstall,body.nh-installed #installBtn{display:none!important}',
      '@media (max-height:700px){#cvInstall{min-height:44px;margin-top:12px;font-size:15px}}',
      /* 안내 시트 */
      '#' + MODAL_ID + ' .sheet{width:min(700px,100%)}',
      '@media (min-width:760px){',
      '#' + MODAL_ID + '{justify-content:center;align-items:center;padding:20px}',
      '#' + MODAL_ID + ' .sheet{border-radius:18px;max-height:86vh;padding-bottom:16px;box-shadow:0 22px 60px rgba(0,0,0,.4)}',
      '}',
      '.nh-lead{margin:0 0 12px;font-size:13.5px;line-height:1.62;color:#4b5262;word-break:keep-all}',
      '.nh-lead b{color:#0e2442}',
      '.nh-alert{margin:0 0 12px;padding:11px 12px;border-radius:12px;background:#fdecea;',
      'border:1.5px solid #e0a29b;color:#9c211a;font-size:13.5px;font-weight:700;line-height:1.5;word-break:keep-all}',
      '.nh-alert[hidden]{display:none!important}',
      '.nh-grid{display:grid;grid-template-columns:minmax(0,1fr);gap:9px}',
      '@media (min-width:640px){.nh-grid{grid-template-columns:repeat(3,minmax(0,1fr))}}',
      '.nh-card{border:1px solid #e3e0d7;border-radius:13px;background:#fbfaf6;padding:11px 12px 12px;min-width:0}',
      '.nh-card h4{margin:0 0 9px;display:flex;align-items:center;gap:7px;font-size:13.5px;font-weight:800;',
      'color:#0e2442;letter-spacing:-.2px;white-space:nowrap}',
      '.nh-card h4 small{font-size:10.5px;font-weight:700;color:#98a0b0;letter-spacing:0}',
      '.nh-ico{width:23px;height:23px;flex:0 0 23px;border-radius:7px;background:#e8eef7;',
      'display:inline-flex;align-items:center;justify-content:center;color:#0e2442}',
      '.nh-ico svg{width:14px;height:14px}',
      '.nh-card ol{margin:0;padding:0;list-style:none;counter-reset:nh;display:flex;flex-direction:column;gap:7px}',
      '.nh-card li{counter-increment:nh;position:relative;padding-left:19px;font-size:12.3px;',
      'line-height:1.55;color:#4b5262;word-break:keep-all}',
      '.nh-card li:before{content:counter(nh);position:absolute;left:0;top:1.5px;width:14px;height:14px;',
      'border-radius:50%;background:#0e2442;color:#fff;font-size:9.5px;font-weight:700;',
      'display:flex;align-items:center;justify-content:center}',
      '.nh-card li b{color:#18202f;font-weight:800}',
      '.nh-addr{display:flex;align-items:center;gap:9px;margin:13px 0 0;padding:9px 11px;',
      'border:1px dashed #ddd9cd;border-radius:11px;background:#f7f6f1}',
      '.nh-addr code{flex:1;min-width:0;font-family:inherit;font-size:11.5px;font-weight:600;',
      'color:#5c6474;word-break:break-all}',
      '.nh-acts{display:grid;grid-template-columns:1fr 1fr;gap:9px;margin-top:13px}',
      '.nh-acts .btn{padding:14px 6px;font-size:14.5px}',
      '.nh-acts .btn.one{grid-column:1 / -1}',
      '.nh-note{margin:11px 0 0;font-size:11.8px;line-height:1.55;color:#98a0b0;word-break:keep-all}',
      '.nh-note b{color:#5c6474}'
    ].join('');
    (document.head || document.documentElement).appendChild(s);
  }

  var ICON_NOTE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="4" width="19" height="13" rx="2"/><path d="M8 21h8M12 17v4"/></svg>';
  var ICON_PHONE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="6.5" y="2.5" width="11" height="19" rx="2.5"/><path d="M11 18.5h2"/></svg>';
  var ICON_IPHONE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="6.5" y="2.5" width="11" height="19" rx="2.5"/><path d="M12 16.5V8.5M9.2 11.3 12 8.5l2.8 2.8"/></svg>';

  /* ── 안내 시트 ── */
  function buildModal() {
    if ($(MODAL_ID)) return;
    var m = document.createElement('div');
    m.className = 'modal';
    m.id = MODAL_ID;
    m.hidden = true;
    m.innerHTML = ''
      + '<div class="sheet" role="dialog" aria-modal="true" aria-labelledby="nhTitle">'
      + '  <div class="sheet-head">'
      + '    <h3 id="nhTitle">노회서기 — 앱으로 설치</h3>'
      + '    <button type="button" class="mini" id="nhClose" aria-label="닫기">닫기</button>'
      + '  </div>'
      + '  <div class="sheet-body">'
      + '    <p class="nh-alert" id="nhAlert" hidden></p>'
      + '    <p class="nh-lead">한 번 깔아 두면 <b>주소창 없는 창</b>으로 열리고, 바탕화면·홈 화면·작업 표시줄에 <b>노회서기</b> 아이콘이 생깁니다. '
      + '      깔아도 이 기기에 저장된 명단·설정은 그대로입니다.</p>'
      + '    <div class="nh-grid">'
      + '      <article class="nh-card">'
      + '        <h4><span class="nh-ico">' + ICON_NOTE + '</span>노트북 <small>크롬·엣지</small></h4>'
      + '        <ol>'
      + '          <li>주소창 <b>오른쪽 끝</b>의 <b>설치 아이콘</b>(모니터에 ↓)을 누릅니다.</li>'
      + '          <li>아이콘이 없으면 <b>⋮ → 저장 및 공유 → 노회서기 설치</b>를 고릅니다.</li>'
      + '          <li><b>설치</b>를 누르면 작업 표시줄·바탕화면에 <b>노회서기</b> 아이콘이 생깁니다.</li>'
      + '        </ol>'
      + '      </article>'
      + '      <article class="nh-card">'
      + '        <h4><span class="nh-ico">' + ICON_PHONE + '</span>안드로이드 폰 <small>크롬</small></h4>'
      + '        <ol>'
      + '          <li>오른쪽 위 <b>⋮</b>를 누릅니다.</li>'
      + '          <li><b>앱 설치</b> 또는 <b>홈 화면에 추가</b>를 고릅니다.</li>'
      + '          <li><b>설치</b>를 누르면 홈 화면에 <b>노회서기</b> 아이콘이 생깁니다.</li>'
      + '        </ol>'
      + '      </article>'
      + '      <article class="nh-card">'
      + '        <h4><span class="nh-ico">' + ICON_IPHONE + '</span>아이폰·아이패드 <small>사파리</small></h4>'
      + '        <ol>'
      + '          <li>아래쪽 <b>공유</b>(□↑)를 누릅니다.</li>'
      + '          <li><b>홈 화면에 추가</b>를 고릅니다.</li>'
      + '          <li>오른쪽 위 <b>추가</b>를 누릅니다.</li>'
      + '        </ol>'
      + '      </article>'
      + '    </div>'
      + '    <div class="nh-addr"><code id="nhUrl">' + HOST + '</code>'
      + '      <button type="button" class="mini" id="nhCopy">주소 복사</button></div>'
      + '    <p class="nh-note" id="nhNote">카카오톡·네이버 같은 <b>앱 안에서 열었다면</b> 크롬으로 먼저 옮겨야 설치됩니다.</p>'
      + '  </div>'
      + '  <div class="nh-acts">'
      + '    <button type="button" class="btn" id="nhOpenChrome" hidden>크롬으로 열기</button>'
      + '    <button type="button" class="btn primary" id="nhClose2">확인</button>'
      + '  </div>'
      + '</div>';
    document.body.appendChild(m);

    $('nhClose').addEventListener('click', closeGuide);
    $('nhClose2').addEventListener('click', closeGuide);
    m.addEventListener('click', function (e) { if (e.target === m) closeGuide(); });
    $('nhCopy').addEventListener('click', function () {
      var b = $('nhCopy');
      copyText(HOME).then(function () {
        toast('주소를 복사했습니다. 크롬 주소창에 붙여 넣어 주세요.');
        b.textContent = '복사됨 ✓';
        setTimeout(function () { b.textContent = '주소 복사'; }, 2200);
      }).catch(function () {
        toast('복사가 막혔습니다. 주소를 길게 눌러 복사해 주세요.');
      });
    });
    $('nhOpenChrome').addEventListener('click', openChrome);
  }

  function openGuide(opts) {
    opts = opts || {};
    css(); buildModal();
    var name = opts.inApp || '';
    var alertEl = $('nhAlert');
    if (name) {
      alertEl.innerHTML = '지금은 <b>' + name + '</b> 안에서 열려 있어 앱으로 깔 수 없습니다. 크롬으로 옮겨 주세요.';
      alertEl.hidden = false;
    } else {
      alertEl.hidden = true;
    }
    var oc = $('nhOpenChrome');
    oc.hidden = !(name && (isAndroid() || isIOS()));
    $('nhClose2').className = 'btn primary' + (oc.hidden ? ' one' : '');
    $('nhNote').innerHTML = name
      ? '<b>' + name + '</b> 안에서는 설치가 막힙니다. <b>크롬으로 열기</b>를 눌러 주세요.'
      : '카카오톡·네이버 같은 <b>앱 안에서 열었다면</b> 크롬으로 먼저 옮겨야 설치됩니다.';
    $(MODAL_ID).hidden = false;
    document.documentElement.classList.add('lock');
    document.body.classList.add('lock');
    try { $('nhClose2').focus(); } catch (e) {}
  }
  function closeGuide() {
    var m = $(MODAL_ID); if (!m) return;
    m.hidden = true;
    document.documentElement.classList.remove('lock');
    document.body.classList.remove('lock');
  }

  /* 크롬으로 열기 — 안드로이드는 크롬 앱을 직접 부른다 */
  function openChrome() {
    if (isAndroid()) {
      try { location.href = INTENT; } catch (e) { try { window.open(HOME, '_blank'); } catch (e2) {} }
      setTimeout(function () {
        if (document.hidden || document.visibilityState === 'hidden') return;
        toast('크롬이 안 열리면 ⋮ → 다른 브라우저로 열기를 눌러 주세요.');
      }, 1600);
      return;
    }
    if (isIOS()) {
      try { location.href = 'googlechrome://' + HOST + '/'; } catch (e) {}
      setTimeout(function () { if (!document.hidden) toast('열리지 않으면 주소를 복사해 사파리 주소창에 붙여 넣어 주세요.'); }, 1300);
      return;
    }
    try { window.open(HOME, '_blank'); } catch (e) {}
  }

  /* ── 설치 ── */
  function deferred() { return window.__nhInstallPrompt || null; }
  function hideAll() {
    document.body.classList.add('nh-installed');
    var b = $('installBtn'); if (b) b.hidden = true;
    var c = $('cvInstall'); if (c) c.hidden = true;
  }
  function showAll() {
    document.body.classList.remove('nh-installed');
    var b = $('installBtn'); if (b) b.hidden = false;
    var c = $('cvInstall'); if (c) c.hidden = false;
  }

  function installClick() {
    if (standalone()) { toast('이미 앱 창으로 열려 있습니다.'); return; }
    var name = inAppName();
    if (name) { openGuide({ inApp: name }); return; }
    var e = deferred();
    if (e && typeof e.prompt === 'function') {
      var choice;
      try { e.prompt(); choice = e.userChoice; }
      catch (err) { window.__nhInstallPrompt = null; openGuide({}); return; }
      window.__nhInstallPrompt = null;
      if (choice && typeof choice.then === 'function') {
        choice.then(function (r) {
          if (r && r.outcome === 'accepted') {
            hideAll();
            toast('설치했습니다. 바탕화면·홈 화면의 노회서기 아이콘으로 열 수 있습니다.');
          } else {
            toast('설치를 취소했습니다. 언제든 다시 누르면 됩니다.');
          }
        }).catch(function () {});
      }
      return;
    }
    openGuide({});
  }

  function boot() {
    css();

    if (standalone()) {
      hideAll();
    } else {
      showAll();
    }

    var b = $('installBtn'); if (b) b.addEventListener('click', installClick);
    var c = $('cvInstall'); if (c) c.addEventListener('click', installClick);

    window.addEventListener('appinstalled', function () {
      hideAll();
      toast('설치했습니다. 바탕화면·홈 화면의 노회서기 아이콘으로 열 수 있습니다.');
    });

    /* 앱 창으로 열린 상태가 되면 단추를 감춘다 */
    try {
      var mq = matchMedia('(display-mode: standalone)');
      var onchg = function () { if (mq.matches) hideAll(); else if (!deferred()) showAll(); };
      if (mq.addEventListener) mq.addEventListener('change', onchg);
      else if (mq.addListener) mq.addListener(onchg);
    } catch (e) {}

    /* 안내 시트는 열어 둔 채로도 쓸 수 있게 ESC로 닫는다 */
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      var m = $(MODAL_ID);
      if (m && !m.hidden) { closeGuide(); e.stopPropagation(); }
    }, true);
  }

  /* app.js가 먼저 떠 있든 늦게 뜨든 설치 신호는 여기서 잡는다 */
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    window.__nhInstallPrompt = e;
    if (!standalone()) showAll();
  });

  window.NHInstall = {
    standalone: standalone, inAppName: inAppName, installClick: installClick,
    openGuide: openGuide, closeGuide: closeGuide, openChrome: openChrome
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
