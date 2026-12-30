/* 노회서기 앱 전용 서비스 워커
   이 사이트(https://aichurchsystem.github.io/certificate/) 범위만 담당한다.
   운동일지 앱(/Church/)과는 다른 사이트이므로 그쪽 캐시·화면은 건드리지 않는다.
   네트워크가 있으면 새 파일을 먼저 받아 두고, 없으면 받아 둔 사본으로 연다. */

const CACHE = 'certificate-standalone-v154';
const SHELL = [
  './',
  './index.html',
  './verify.html',
  './assets/app.css?v=119',
  './assets/ord.css?v=90',
  './assets/app.js?v=145',
  './assets/install.js?v=108',
  './assets/roman.js?v=89',
  './assets/notice.js?v=119',
  './assets/minutes.js?v=111',
  './assets/minutes-seed.js?v=108',
  './assets/assembly.js?v=112',
  './assets/assembly-seed.js?v=112',
  './assets/seogi.css?v=120',
  './assets/seogi.js?v=118',
  './assets/seogi/forms.json',
  './assets/seogi/blank.json',
  './assets/seogi/watermark.png',
  './assets/seogi/tpl/01-01.hwpx',
  './assets/seogi/tpl/01-02.hwpx',
  './assets/seogi/tpl/01-03.hwpx',
  './assets/seogi/tpl/01-04.hwpx',
  './assets/seogi/tpl/01-06.hwpx',
  './assets/seogi/tpl/01-07.hwpx',
  './assets/seogi/tpl/01-08.hwpx',
  './assets/seogi/tpl/01-09.hwpx',
  './assets/seogi/tpl/07-01.hwpx',
  './assets/seogi/tpl/07-02.hwpx',
  './assets/seogi/tpl/07-03.hwpx',
  './assets/seogi/tpl/07-04.hwpx',
  './assets/seogi/tpl/03-01.hwpx',
  './assets/seogi/tpl/03-02.hwpx',
  './assets/seogi/tpl/03-03.hwpx',
  './assets/seogi/tpl/03-04.hwpx',
  './assets/seogi/tpl/03-05.hwpx',
  './assets/seogi/tpl/03-06.hwpx',
  './assets/seogi/tpl/03-07.hwpx',
  './assets/seogi/tpl/03-08.hwpx',
  './assets/seogi/tpl/03-09.hwpx',
  './assets/seogi/tpl/03-10.hwpx',
  './assets/seogi/tpl/03-11.hwpx',
  './assets/seogi/tpl/03-12.hwpx',
  './assets/seogi/tpl/03-13.hwpx',
  './assets/seogi/tpl/03-14.hwpx',
  './assets/seogi/tpl/01-03-01.hwpx',
  './assets/seogi/tpl/01-05.hwpx',
  './assets/seogi/tpl/01-10.hwpx',
  './assets/seogi/tpl/02-01.hwpx',
  './assets/seogi/tpl/02-02.hwpx',
  './assets/seogi/tpl/02-03.hwpx',
  './assets/seogi/tpl/02-04.hwpx',
  './assets/seogi/tpl/02-05.hwpx',
  './assets/seogi/tpl/02-06.hwpx',
  './assets/seogi/tpl/02-07.hwpx',
  './assets/seogi/tpl/02-08.hwpx',
  './assets/seogi/tpl/02-09.hwpx',
  './assets/seogi/tpl/02-10.hwpx',
  './assets/seogi/tpl/05-01.hwpx',
  './assets/seogi/tpl/05-02.hwpx',
  './assets/seogi/tpl/05-03.hwpx',
  './assets/seogi/tpl/05-04.hwpx',
  './assets/seogi/tpl/05-05.hwpx',
  './assets/seogi/tpl/05-06.hwpx',
  './assets/seogi/tpl/05-07.hwpx',
  './assets/seogi/tpl/06-01.hwpx',
  './assets/seogi/tpl/06-02.hwpx',
  './assets/seogi/tpl/06-03.hwpx',
  './assets/seogi/tpl/06-04.hwpx',
  './assets/seogi/tpl/06-05.hwpx',
  './assets/seogi/tpl/06-06.hwpx',
  './assets/seogi/tpl/06-07.hwpx',
  './assets/seogi/tpl/08-01.hwpx',
  './assets/seogi/tpl/08-02.hwpx',
  './assets/seogi/tpl/08-03.hwpx',
  './assets/seogi/tpl/08-04.hwpx',
  './assets/seogi/tpl/08-05.hwpx',
  './assets/seogi/tpl/08-06.hwpx',
  './assets/seogi/tpl/08-07.hwpx',
  './assets/seogi/tpl/08-08.hwpx',
  './assets/seogi/tpl/08-09.hwpx',
  './assets/seogi/tpl/08-10.hwpx',
  './assets/seogi/tpl/08-11.hwpx',
  './assets/seogi/tpl/08-12.hwpx',
  './assets/seogi/tpl/08-13.hwpx',
  './assets/seogi/tpl/08-14.hwpx',
  './assets/seogi/tpl/08-15.hwpx',
  './assets/seogi/tpl/08-16.hwpx',
  './assets/seogi/tpl/08-17.hwpx',
  './assets/seogi/tpl/08-18.hwpx',
  './assets/seogi/tpl/08-19.hwpx',
  './assets/seogi/tpl/08-20.hwpx',
  './assets/seogi/tpl/08-21.hwpx',
  './assets/seogi/tpl/08-22.hwpx',
  './assets/seogi/tpl/08-23.hwpx',
  './assets/seogi/tpl/08-24.hwpx',
  './assets/seogi/tpl/08-25.hwpx',
  './assets/seogi/tpl/09-01.hwpx',
  './assets/seogi/tpl/09-02.hwpx',
  './assets/seogi/tpl/09-03.hwpx',
  './assets/seogi/tpl/09-04.hwpx',
  './assets/seogi/tpl/09-05.hwpx',
  './assets/seogi/tpl/09-06.hwpx',
  './assets/seogi/tpl/09-07.hwpx',
  './assets/seogi/tpl/09-08.hwpx',
  './assets/seogi/tpl/09-09.hwpx',
  './assets/seogi/tpl/09-10.hwpx',
  './assets/seogi/tpl/09-11.hwpx',
  './assets/seogi/tpl/09-12.hwpx',
  './assets/seogi/tpl/09-13.hwpx',
  './assets/seogi/tpl/10-01.hwpx',
  './assets/seogi/tpl/10-02.hwpx',
  './assets/seogi/tpl/10-03.hwpx',
  './assets/seogi/tpl/10-04.hwpx',
  './assets/seogi/tpl/10-06.hwpx',
  './assets/seogi/tpl/10-07.hwpx',
  './assets/seogi/tpl/10-08.hwpx',
  './assets/seogi/tpl/10-09.hwpx',
  './assets/seogi/tpl/10-10.hwpx',
  './assets/seogi/tpl/10-11.hwpx',
  './assets/seogi/tpl/10-12.hwpx',
  './assets/seogi/tpl/10-13.hwpx',
  './assets/seogi/tpl/10-14.hwpx',
  './assets/seogi/tpl/10-15.hwpx',
  './assets/seogi/tpl/10-16.hwpx',
  './assets/seogi/tpl/10-17.hwpx',
  './assets/seogi/tpl/20-01.hwpx',
  './assets/seogi/tpl/14-01.hwpx',
  './assets/seogi/tpl/15-01.hwpx',
  './assets/seogi/tpl/17-01.hwpx',
  './assets/seogi/tpl/17-02.hwpx',
  './assets/seogi/tpl/18-01.hwpx',
  './assets/seogi/tpl/19-01.hwpx',
  './assets/seogi/tpl/21-01.hwpx',
  './assets/seogi/tpl/21-02.hwpx',
  './assets/verify.js?v=119',
  './assets/verify.css?v=119',
  './assets/lock.js?v=100',
  './assets/xlsx.js?v=89',
  './vendor/pdf.min.js?v=128',
  './vendor/pdf.worker.min.js?v=128',
  './assets/fonts/nm-Regular.woff2',
  './assets/fonts/nm-Bold.woff2',
  './assets/fonts/nsr-400-0.woff2',
  './assets/fonts/nsr-400-1.woff2',
  './assets/fonts/nsr-400-2.woff2',
  './assets/fonts/nsr-400-3.woff2',
  './assets/fonts/nsr-400-4.woff2',
  './assets/fonts/nsr-700-0.woff2',
  './assets/fonts/nsr-700-1.woff2',
  './assets/fonts/nsr-700-2.woff2',
  './assets/fonts/nsr-700-3.woff2',
  './assets/fonts/nsr-700-4.woff2',
  './assets/ord-frame.svg',
  './assets/logo-sky.svg',
  './assets/logo-white.svg',
  './assets/logo-deep.svg',
  './assets/logo-navy.svg',
  './assets/logo-wm-blue.svg',
  './assets/logo-wm-clear.svg',
  './assets/logo-watermark.svg',
  './assets/seals/seal-chair-round.png',
  './assets/seals/seal-secretary-round.png',
  './assets/seals/seal-presbytery-square.png',
  './assets/seals/seal-blind-emboss.png',
  './assets/seals/stamp-emblem-ink.png',
  './assets/seals/stamp-emblem-gold.png',
  './assets/band.png',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/icons/icon-maskable-512.png',
  './assets/icons/apple-touch-icon-180.png',
  './assets/screenshots/nh-wide-1280.png',
  './assets/screenshots/nh-narrow-390.png',
  './data/people.json',
  './data/types.json',
  './data/config.json',
  './data/명단-샘플.xlsx',
  './manifest.webmanifest',
  './vendor/html2canvas.min.js',
  './vendor/qrcode.js'
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => Promise.all(SHELL.map((u) =>
        c.add(new Request(u, { cache: 'reload' })).catch(() => {})
      )))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys
        // 같은 origin(운동일지 앱)의 캐시는 건드리지 않고, 이 앱의 옛 캐시만 지운다
        .filter((k) => k !== CACHE && k.startsWith('certificate-'))
        .map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  const scopePath = new URL(self.registration.scope).pathname;   // 예: /certificate/
  if (!url.pathname.startsWith(scopePath)) return;                // 폴더 밖 요청은 그대로 둔다

  // 문서 진위 확인 페이지(verify.html · assets/verify.*)는 이 앱의 캐시·화면과 엮지 않는다.
  // 확인하러 온 외부인에게 앱 화면(index.html)이 대신 열리면 안 되므로 손대지 않고 그대로 보낸다.
  if (url.pathname.indexOf('verify') >= 0) return;

  e.respondWith(
    fetch(req, { cache: 'no-cache' })
      .then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true }).then(
        (hit) => hit || (req.mode === 'navigate' ? caches.match('./index.html') : undefined)
      ))
  );
});
