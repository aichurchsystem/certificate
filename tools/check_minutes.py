"""회의록 상세·미리보기·JPG·PDF를 로컬에서 확인한다(배포용 아님)."""
from playwright.sync_api import sync_playwright
import pathlib, sys, base64, json

ROOT = pathlib.Path(__file__).resolve().parent.parent
url = 'file://' + str(ROOT / 'index.html')
OUT = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else '/workspace/.tmp/mn')
OUT.mkdir(parents=True, exist_ok=True)

def open_app(pg):
    pg.goto(url)
    pg.wait_for_timeout(1400)
    pg.evaluate("()=>{const b=document.getElementById('rosterLater'); if(b && b.offsetParent!==null) b.click();}")
    pg.wait_for_timeout(300)
    pg.evaluate("()=>document.getElementById('cvNotice').click()")
    pg.wait_for_timeout(500)
    # 관리자 비밀번호(처음 값 1004)
    if pg.evaluate("()=>!document.getElementById('lockModal').hidden"):
        pg.fill('#lockPass', '1004')
        pg.evaluate("()=>document.getElementById('lockGo').click()")
        pg.wait_for_timeout(700)
        pg.evaluate("()=>{const b=document.getElementById('cvNotice'); if(b) b.click();}")
        pg.wait_for_timeout(500)
    pg.evaluate("()=>document.getElementById('brMinutes').click()")
    pg.wait_for_timeout(600)

with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page(viewport={'width': 1280, 'height': 1400}, device_scale_factor=2)
    errs = []
    pg.on('console', lambda m: errs.append(m.type + ': ' + m.text) if m.type == 'error' else None)
    pg.on('pageerror', lambda e: errs.append('pageerror: ' + str(e)))
    open_app(pg)

    # 네 건 모두 열려야 한다
    for folder in ('87', '88'):
        pg.evaluate("()=>{const b=[...document.querySelectorAll('[data-folder]')].find(x=>x.getAttribute('data-folder')==='%s'); if(b)b.click();}" % folder)
        pg.wait_for_timeout(500)
        n = pg.evaluate("()=>document.querySelectorAll('#mfList [data-id]').length")
        rows = []
        for i in range(n):
            pg.evaluate("()=>document.querySelectorAll('#mfList [data-id]')[%d].click()" % i)
            pg.wait_for_timeout(600)
            rows.append(pg.evaluate("""()=>({t:document.getElementById('mdTitle').value, no:document.getElementById('mdNo').value,
              rows:document.querySelectorAll('#mdForm table.mn-tbl tr').length,
              cells:document.querySelectorAll('#mdForm [data-k]').length,
              body:document.getElementById('mdBodyCard').hidden,
              paper:document.getElementById('mdPaperCard').hidden})"""))
            pg.evaluate("()=>document.getElementById('mdBack').click()")
            pg.wait_for_timeout(300)
        print(folder, n, json.dumps(rows, ensure_ascii=False))

    # 88회기 1차 상세
    pg.evaluate("()=>{const b=[...document.querySelectorAll('[data-folder]')].find(x=>x.getAttribute('data-folder')==='88'); if(b)b.click();}")
    pg.wait_for_timeout(500)
    pg.evaluate("()=>document.querySelector('#mfList [data-id]').click()")
    pg.wait_for_timeout(800)
    pg.screenshot(path=str(OUT / 'detail-top.png'))
    pg.evaluate("()=>{const el=document.getElementById('mdForm'); el.scrollIntoView();}")
    pg.wait_for_timeout(300)
    pg.screenshot(path=str(OUT / 'detail-table.png'))

    pg.evaluate("()=>document.getElementById('mdExport').click()")
    pg.wait_for_timeout(4500)
    print('preview:', pg.evaluate("()=>({open:!document.getElementById('mdPrevModal').hidden, title:document.getElementById('mdPrevTitle').textContent})"))
    pg.screenshot(path=str(OUT / 'preview.png'))
    src = pg.evaluate("()=>{const im=document.querySelector('#mdPrevStage img'); return im?im.src:''}")
    if src.startswith('data:image'):
        (OUT / 'minutes-88-1.jpg').write_bytes(base64.b64decode(src.split(',', 1)[1]))

    # PDF로 보내기 → 저장 시트에 PDF가 뜨는지, blob을 꺼내 파일로 남긴다
    pg.evaluate("()=>document.getElementById('mdPrevPdf').click()")
    pg.wait_for_timeout(1500)
    info = pg.evaluate("""()=>({sheet:!document.getElementById('saveModal').hidden, name:document.getElementById('saveNameOut').textContent,
      note:(document.querySelector('#saveFile small')||{}).textContent})""")
    print('pdf sheet:', info)
    pg.screenshot(path=str(OUT / 'save-sheet-pdf.png'))
    blob = pg.evaluate("""async()=>{const a=document.getElementById('saveOpen'); return a?a.href:''}""")
    print('open href:', (blob or '')[:40])
    # 미리보기 JPG 저장 시트도 확인
    print('errors:', [e for e in errs if 'types.json' not in e and 'people.json' not in e and 'ServiceWorker' not in e][:10])
    b.close()
