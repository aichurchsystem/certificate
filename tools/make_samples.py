"""완성본 확인 — 회의록 JPG·PDF 시안과 화면 캐처를 남긴다."""
from playwright.sync_api import sync_playwright
import pathlib, base64, json

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / '확인' / '회의록-내보내기'
OUT.mkdir(parents=True, exist_ok=True)
PHOTO = '/workspace/.tmp/wide.jpg'


def boot(pg):
    pg.goto('file://' + str(ROOT / 'index.html')); pg.wait_for_timeout(1300)
    pg.evaluate("()=>{const b=document.getElementById('rosterLater'); if(b&&b.offsetParent!==null)b.click();}")
    pg.evaluate("()=>document.getElementById('cvNotice').click()"); pg.wait_for_timeout(500)
    if pg.evaluate("()=>!document.getElementById('lockModal').hidden"):
        pg.fill('#lockPass', '1004'); pg.evaluate("()=>document.getElementById('lockGo').click()"); pg.wait_for_timeout(600)
        pg.evaluate("()=>document.getElementById('cvNotice').click()"); pg.wait_for_timeout(400)
    pg.evaluate("()=>document.getElementById('brMinutes').click()"); pg.wait_for_timeout(500)


def open_doc(pg, folder, idx=0):
    pg.evaluate("()=>{const b=[...document.querySelectorAll('[data-folder]')].find(x=>x.getAttribute('data-folder')==='%s'); if(b)b.click();}" % folder)
    pg.wait_for_timeout(500)
    pg.evaluate("()=>document.querySelectorAll('#mfList [data-id]')[%d].click()" % idx)
    pg.wait_for_timeout(800)


def export_pages(pg):
    pg.evaluate("()=>document.getElementById('mdExport').click()")
    pg.wait_for_timeout(2000)
    pg.wait_for_function("()=>document.querySelectorAll('#mdPrevStage img').length>0", timeout=30000)
    pg.wait_for_timeout(800)
    return pg.evaluate("()=>[...document.querySelectorAll('#mdPrevStage img')].map(i=>i.src)")


def save_jpgs(srcs, base):
    names = []
    for i, s in enumerate(srcs):
        nm = base + (('_%d쪽' % (i + 1)) if len(srcs) > 1 else '') + '.jpg'
        (OUT / nm).write_bytes(base64.b64decode(s.split(',', 1)[1]))
        names.append(nm)
    return names


def save_pdf(pg, base):
    """앱이 미리보기에서 만드는 것과 같은 방식(CertApp.buildPdfPages)으로 PDF를 뜬다."""
    pg.evaluate("()=>document.getElementById('mdPrevPdf').click()")
    pg.wait_for_timeout(2500)
    info = pg.evaluate("()=>({note:(document.querySelector('#saveFile small')||{}).textContent, name:document.getElementById('saveNameOut').textContent})")
    data = pg.evaluate("""async()=>{
      const imgs=[...document.querySelectorAll('#mdPrevStage img')];
      const pages=[];
      for (const im of imgs){
        const cv=document.createElement('canvas'); cv.width=1654; cv.height=2339;
        cv.getContext('2d').drawImage(im,0,0,1654,2339);
        pages.push({jpeg:CertApp.dataUrlBytes(cv.toDataURL('image/jpeg',0.95)), w:1654, h:2339});
      }
      const bytes=CertApp.buildPdfPages(pages);
      let s=''; for(let i=0;i<bytes.length;i++) s+=String.fromCharCode(bytes[i]);
      return btoa(s);
    }""")
    (OUT / (base + '.pdf')).write_bytes(base64.b64decode(data))
    pg.evaluate("()=>{const b=document.getElementById('saveClose'); if(b) b.click();}")
    pg.wait_for_timeout(500)
    return info


with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': 1280, 'height': 1400}, device_scale_factor=2, accept_downloads=True)
    pg = ctx.new_page()
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    boot(pg)

    # 1) 제88회기 1차 — 붙임 없이
    open_doc(pg, 88)
    pg.screenshot(path=str(OUT / '01-화면-회의록정보.png'))
    pg.evaluate("()=>document.getElementById('mdForm').scrollIntoView()"); pg.wait_for_timeout(300)
    pg.screenshot(path=str(OUT / '02-화면-표.png'))
    srcs = export_pages(pg)
    pg.screenshot(path=str(OUT / '03-미리보기-1쪽.png'))
    names = save_jpgs(srcs, '제88회기_임원회-1차_2026-10-20_회의록')
    pdf1 = save_pdf(pg, '제88회기_임원회-1차_2026-10-20_회의록')
    print('88-1:', names, pdf1)

    # 2) 제88회기 1차 — 붙임 사진 두 장
    pg.set_input_files('#mdAttachFile', [PHOTO, PHOTO]); pg.wait_for_timeout(1200)
    pg.fill('#mdAttNote', '장로임직예배 안내 사진')
    pg.wait_for_timeout(400)
    pg.evaluate("()=>document.getElementById('mdAttachRow').scrollIntoView()"); pg.wait_for_timeout(300)
    pg.screenshot(path=str(OUT / '04-화면-붙임자료.png'))
    srcs = export_pages(pg)
    pg.screenshot(path=str(OUT / '05-미리보기-붙임사진.png'))
    names = save_jpgs(srcs, '제88회기_임원회-1차_2026-10-20_회의록-붙임사진')
    pdf2 = save_pdf(pg, '제88회기_임원회-1차_2026-10-20_회의록-붙임사진')
    print('88-1 photos:', names, pdf2)

    # 3) 제87회기 3차 — 붙임 사진이 밀려 두 쪽이 되는 지면
    open_doc(pg, 87, 2)
    pg.set_input_files('#mdAttachFile', [PHOTO]); pg.wait_for_timeout(1000)
    pg.fill('#mdAttNote', '붙임 사진'); pg.wait_for_timeout(300)
    srcs = export_pages(pg)
    pg.screenshot(path=str(OUT / '06-미리보기-두쪽.png'))
    names = save_jpgs(srcs, '제87회기_임원회-3차_2026-06-26_회의록')
    pdf3 = save_pdf(pg, '제87회기_임원회-3차_2026-06-26_회의록')
    print('87-3:', len(srcs), names, pdf3)
    print('errors:', [e for e in errs if 'ServiceWorker' not in e][:5])
    b.close()

for f in sorted(OUT.iterdir()):
    print(f.name, f.stat().st_size)
