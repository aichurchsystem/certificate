#!/usr/bin/env python3
"""노회 문서 앱 — 이름을 적으면 그 사람 정보·주소가 따라오는지 점검.

  python3 -m http.server 8801      # 먼저 이 폴더를 띄운 뒤
  python3 tools/check_rep_address.py
  BASE=https://aichurchsystem.github.io/certificate/ python3 tools/check_rep_address.py   # 배포본

확인
 ① 명단 잠금을 풀고 사람을 고르면 소속증명서의 교회 주소(입력칸·지면 '주소' 줄)가 채워진다
 ② 개척확인증명서·설립증명서도 주소가 채워진다
 ③ 대표 이름 칸에 명단에 없는 이름을 쳐도 친 그대로 남고 지면 '대표' 줄에 그대로 찍힌다
 ④ 대표 이름 칸에 명단에 있는 다른 사람 이름을 치면 그 사람 교회·주소로 갈아 끼워진다(2026-11-30 지시)
 ⑤ 명단에서 다른 사람을 고르면 그 사람 교회 주소로 바뀐다
 ⑥ (기존 기능) 사람 종류 증명서는 이름·직분·주소가 그대로 자동 입력된다
 ⑦ 노회 공문의 노회장·서기 이름을 고치면 지면에 그대로 찍힌다
 ⑧ 콘솔 오류 0
이름 같은 개인 정보는 코드에 적지 않고, 앱이 들고 있는 명단에서 골라 쓴다.
"""
import json
import os
import pathlib
import sys

from playwright.sync_api import sync_playwright

BASE = os.environ.get("BASE", "http://localhost:8801/")
OUT = pathlib.Path(os.environ.get("SHOT_DIR", "확인/대표자-주소"))
OUT.mkdir(parents=True, exist_ok=True)
ROSTER_PW = os.environ.get("ROSTER_PW", "1004")

errors, fails = [], []


def pick_name(pg, name):
    """발급 화면에서 이름만 적어 그 사람을 불러온다(‘명단에서 고르기’ 는 없앴다)."""
    pg.click("#fName")
    pg.fill("#fName", "")
    pg.wait_for_timeout(120)
    pg.type("#fName", name, delay=40)
    pg.wait_for_timeout(750)

FREE_NAME = "홍길동"      # 명단에 없는 이름으로 쓸 값(아래에서 명단과 겹치지 않는지 확인한다)


def check(name, ok, detail=""):
    print(("  ✔ " if ok else "  ✘ ") + name + ((" — " + str(detail)) if detail else ""))
    if not ok:
        fails.append(name + ((" — " + str(detail)) if detail else ""))


def people_of(pg):
    return pg.evaluate("() => JSON.parse(localStorage.getItem('cert.v1.people') || '[]')")


def rows(pg):
    """지면 항목 — [(항목이름, 값)]"""
    return pg.evaluate("""() => [...document.querySelectorAll('#pFields .fld')].map(f => [
        (f.querySelector('.lb') || {}).textContent || '',
        (f.querySelector('.vl') || {}).textContent || ''
    ])""")


def row_val(rs, key):
    for k, v in rs:
        if key in k:
            return v
    return None


def main():
    with sync_playwright() as p:
        b = p.chromium.launch()
        ctx = b.new_context(viewport={"width": 1280, "height": 1600}, locale="ko-KR")
        pg = ctx.new_page()
        pg.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        pg.on("pageerror", lambda e: errors.append("pageerror: " + str(e)))

        pg.goto(BASE, wait_until="load")
        pg.wait_for_selector("#rosterModal", state="visible", timeout=20000)
        pg.fill("#rosterPass", ROSTER_PW)
        pg.wait_for_function("() => { const v = localStorage.getItem('cert.v1.people');"
                             " if (!v) return false; try { return JSON.parse(v).length >= 245; }"
                             " catch (e) { return false; } }", timeout=180000)
        pg.wait_for_timeout(2500)

        ppl = people_of(pg)
        seed = pg.evaluate("() => localStorage.getItem('cert.v1.seed.directory')")
        print("\n[명단] %d명 · 시드 %s" % (len(ppl), seed))
        filled = sum(1 for x in ppl if str(x.get("churchAddress") or "").strip())
        check("교회 주소가 채워진 사람 %d명" % filled, filled >= len(ppl) - 2, filled)

        # 고를 사람: 교회 주소와 대표자가 있는(시드에서 채워진) 사람, 그리고 다른 교회 사람
        cand = [x for x in ppl if x.get("id") != "p1" and x.get("church") and x.get("representative")
                and str(x.get("churchAddress") or "").strip() and x.get("name") != FREE_NAME]
        a = cand[0]
        other = next(x for x in cand if x.get("church") != a.get("church"))
        if FREE_NAME in [x.get("name") for x in ppl]:
            raise SystemExit("점검용 이름이 명단에 있습니다 — 다른 값을 쓰세요.")
        print("    고른 사람:", a.get("name"), "·", a.get("church"), "·", a.get("churchAddress"))
        print("    다른 사람:", other.get("name"), "·", other.get("church"))

        pg.evaluate("() => window.CertApp.switchView('issue')")
        pg.wait_for_timeout(400)

        # ------------------------------------------------ ① 소속증명서 주소
        print("\n[① 소속증명서 — 주소 불러오기]")
        pg.select_option("#fType", "membership")
        pg.wait_for_timeout(300)
        pick_name(pg, a["name"])
        got = pg.evaluate("""() => ({
            name: document.getElementById('fName').value,
            church: document.getElementById('fChurch').value,
            churchAddr: document.getElementById('fChurchAddr').value,
            addr: document.getElementById('fAddr').value
        })""")
        rs = rows(pg)
        print("    입력칸:", json.dumps(got, ensure_ascii=False))
        print("    지면:", json.dumps(rs, ensure_ascii=False))
        check("교회 주소 입력칸이 채워짐", got["churchAddr"] == a.get("churchAddress"), got["churchAddr"])
        check("지면 '주소' 줄이 채워짐", row_val(rs, "주소") == a.get("churchAddress"), row_val(rs, "주소"))
        check("교회명·대표 이름도 채워짐", got["church"] == a.get("church")
              and got["name"] == a.get("name"), got)

        # ------------------------------------------------ ② 개척·설립 증명서
        print("\n[② 개척확인증명서·설립증명서 — 주소]")
        for tid, label in (("church-plant", "개척확인"), ("church-found", "설립")):
            pg.select_option("#fType", tid)
            pg.wait_for_timeout(600)
            got = pg.evaluate("() => document.getElementById('fChurchAddr').value")
            rs = rows(pg)
            print("    %s: 입력칸 %r · 지면 주소 %r" % (label, got, row_val(rs, "주소")))
            check("%s — 교회 주소가 채워짐" % label, bool(got) and row_val(rs, "주소") == got, got)

        # ------------------------------------------------ ③ 대표자 수정(명단에 없는 이름)
        print("\n[③ 대표자 칸 — 명단에 없는 이름으로 고치기]")
        pg.select_option("#fType", "membership")
        pg.wait_for_timeout(500)
        pick_name(pg, a["name"])
        pg.click("#fName")
        pg.fill("#fName", "")
        pg.type("#fName", FREE_NAME, delay=150)
        pg.wait_for_timeout(700)
        typed = pg.input_value("#fName")
        rs = rows(pg)
        now_ch = pg.evaluate("() => document.getElementById('fChurch').value")
        print("    친 값 %r · 입력칸 %r · 지면 대표자 %r · 교회 %r"
              % (FREE_NAME, typed, row_val(rs, "대표"), now_ch))
        check("친 이름이 그대로 남음", typed == FREE_NAME, typed)
        check("지면 '대표자' 줄에 그대로 찍힘", row_val(rs, "대표") == FREE_NAME, row_val(rs, "대표"))
        check("교회가 딴 데로 바뀌지 않음", now_ch == a.get("church"), now_ch)
        pg.screenshot(path=str(OUT / "01-대표자-수정.png"))

        # ------------------------------------------------ ④ 대표자 수정(명단에 있는 이름)
        print("\n[④ 대표자 칸 — 명단에 있는 다른 사람 이름으로 고치기]")
        pg.fill("#fName", "")
        pg.type("#fName", other["name"], delay=150)
        pg.wait_for_timeout(700)
        typed = pg.input_value("#fName")
        rs = rows(pg)
        now_ch = pg.evaluate("() => document.getElementById('fChurch').value")
        addr_now = pg.evaluate("() => document.getElementById('fChurchAddr').value")
        print("    친 값 %r · 입력칸 %r · 지면 대표자 %r · 교회 %r"
              % (other["name"], typed, row_val(rs, "대표"), now_ch))
        check("이름이 겹쳐 늘거나 되돌아가지 않음", typed == other["name"], typed)
        check("지면 '대표' 줄에 그대로 찍힘", row_val(rs, "대표") == other["name"], row_val(rs, "대표"))
        # 2026-11-30 지시 — 이름을 다른 사람으로 바꾸면 그 사람 교회·주소로 갈아 끼운다
        check("그 사람 교회·주소로 바뀜", now_ch == other.get("church") and addr_now == other.get("churchAddress"),
              [now_ch, addr_now])

        # 앱을 다시 열어도 고친 대표자가 남는지
        pg.reload(wait_until="load")
        pg.wait_for_timeout(3000)
        keep = pg.evaluate("() => ({ t: document.getElementById('fType').value, n: document.getElementById('fName').value })")
        print("    다시 열었을 때:", keep)
        check("다시 열어도 고친 대표자 유지", keep["n"] == other["name"], keep)

        # ------------------------------------------------ ⑤ 다른 사람으로 바꾸기
        print("\n[⑤ 명단에서 다른 사람 고르기]")
        pg.evaluate("() => window.CertApp.switchView('issue')")
        pg.wait_for_timeout(500)
        pg.select_option("#fType", "membership")
        pg.wait_for_timeout(500)
        pick_name(pg, other["name"])
        got = pg.evaluate("""() => ({
            rep: document.getElementById('fName').value,
            church: document.getElementById('fChurch').value,
            churchAddr: document.getElementById('fChurchAddr').value
        })""")
        print("    ", json.dumps(got, ensure_ascii=False))
        check("그 사람 교회 주소로 바뀜", got["churchAddr"] == other.get("churchAddress"), got["churchAddr"])
        check("그 사람 교회 대표자로 바뀜", got["rep"] == (other.get("representative") or ""), got["rep"])

        # ------------------------------------------------ ⑥ 사람 종류 증명서(기존 기능)
        print("\n[⑥ 재직증명서 — 사람 정보 자동 입력(기존 기능)]")
        pg.select_option("#fType", "employment")
        pg.wait_for_timeout(400)
        pick_name(pg, a["name"])
        emp = pg.evaluate("""() => ({
            name: document.getElementById('fName').value,
            pos: document.getElementById('fPosition').value,
            addr: document.getElementById('fAddr').value
        })""")
        print("    ", json.dumps(emp, ensure_ascii=False))
        check("이름·직분·주소 자동 입력",
              emp["name"] == a.get("name") and emp["pos"] == (a.get("position") or "")
              and bool(a.get("address")) and emp["addr"] == a.get("address"), emp)
        # 이름을 한 글자씩 쳐도(자동 채우기가 도중에 끼어들어도) 글이 겹치지 않는지
        pg.click("#fName")
        pg.fill("#fName", "")
        pg.type("#fName", a["name"], delay=120)
        pg.wait_for_timeout(700)
        typed = pg.input_value("#fName")
        print("    이름을 한 글자씩 쳐 본 값:", typed)
        check("사람 종류도 이름이 겹치지 않음", typed == a["name"], typed)
        pg.screenshot(path=str(OUT / "02-재직-자동입력.png"))

        # ------------------------------------------------ ⑦ 노회 공문 노회장·서기
        print("\n[⑦ 노회 공문 — 노회장·서기 이름]")
        pg.evaluate("() => window.CertApp.switchView('notice')")
        pg.wait_for_timeout(700)
        pg.click("#ntSignBox > summary")
        pg.wait_for_timeout(300)
        pg.fill("#ntChair", "")
        pg.type("#ntChair", "김노회", delay=150)
        pg.fill("#ntSigner", "")
        pg.type("#ntSigner", "이서기", delay=150)
        pg.wait_for_timeout(800)
        nt = pg.evaluate("""() => ({
            chair: document.getElementById('ntChair').value,
            signer: document.getElementById('ntSigner').value,
            pChair: (document.querySelector('#ntPages .sn[data-f="chair"]') || {}).textContent || '',
            pSigner: (document.querySelector('#ntPages .sn[data-f="secretary"]') || {}).textContent || ''
        })""")
        print("    ", json.dumps(nt, ensure_ascii=False))
        check("노회장 이름이 입력칸·지면에 그대로", nt["chair"] == "김노회" and nt["pChair"] == "김노회", nt)
        check("서기 이름이 입력칸·지면에 그대로", nt["signer"] == "이서기" and nt["pSigner"] == "이서기", nt)
        pg.screenshot(path=str(OUT / "03-공문-서명.png"))

        # ------------------------------------------------ ⑧ 예전 명단을 심어 둔 기기
        print("\n[⑧ 예전 시드(gd-2026-11-28)로 심어 둔 기기 — 주소 채우기]")
        want = {x["id"]: str(x.get("churchAddress") or "") for x in ppl}
        pg.evaluate("""() => new Promise(res => {
          const strip = (arr) => arr.map(p => { const q = Object.assign({}, p); delete q.churchAddress; return q; });
          const ppl = strip(JSON.parse(localStorage.getItem('cert.v1.people') || '[]'));
          localStorage.setItem('cert.v1.people', JSON.stringify(ppl));
          localStorage.setItem('cert.v1.seed.directory', 'gd-2026-11-28');
          localStorage.removeItem('cert.v1.addrfix');
          const r = indexedDB.open('cert.photos', 1);
          r.onsuccess = () => {
            const tx = r.result.transaction('meta', 'readwrite');
            const st = tx.objectStore('meta');
            const g = st.get('roster');
            g.onsuccess = () => {
              const m = g.result || {};
              m.people = strip(m.people || []);
              m.ver = 'gd-2026-11-28';
              st.put(m, 'roster');
            };
            g.onerror = () => res('get 실패');
            tx.oncomplete = () => res('ok');
            tx.onerror = () => res('tx 실패');
          };
          r.onerror = () => res('open 실패');
        })""")
        pg.reload(wait_until="load")
        pg.wait_for_function("() => { const v = localStorage.getItem('cert.v1.people'); if (!v) return false;"
                            " try { return JSON.parse(v).length >= 245; } catch (e) { return false; } }", timeout=60000)
        pg.wait_for_timeout(2500)
        after = people_of(pg)
        got = {x["id"]: str(x.get("churchAddress") or "") for x in after}
        filled = sum(1 for x in after if got.get(x["id"]))
        same = sum(1 for k, v in want.items() if v and got.get(k) == v)
        # 한 교회 사람들은 같은 주소를 받아야 한다(교회 주소를 사람마다 다르게 집지 않도록)
        by_ch = {}
        for x in after:
            if got.get(x["id"]) and x.get("church"):
                by_ch.setdefault(x["church"], set()).add(got[x["id"]])
        one_addr = sum(1 for v in by_ch.values() if len(v) == 1)
        print("    주소가 채워진 사람 %d명 · 새 시드와 같은 값 %d명 · 교회 %d곳 중 주소가 한 가지인 곳 %d곳"
              % (filled, same, len(by_ch), one_addr))
        check("예전 기기도 주소가 채워짐", filled >= 240, filled)
        check("한 교회 사람들이 같은 주소를 받음", one_addr == len(by_ch), [len(by_ch), one_addr])
        pg.evaluate("() => window.CertApp.switchView('issue')")
        pg.wait_for_timeout(400)
        pg.select_option("#fType", "membership")
        pg.wait_for_timeout(300)
        pick_name(pg, a["name"])
        rs = rows(pg)
        old_dev = pg.evaluate("() => document.getElementById('fChurchAddr').value")
        print("    예전 기기에서 고른 사람 주소:", old_dev)
        check("예전 기기에서도 지면 '주소' 줄이 채워짐", bool(row_val(rs, "주소")) and row_val(rs, "주소") == old_dev,
              [old_dev, row_val(rs, "주소")])

        # ------------------------------------------------ ⑨ 관리자 — 명단에서 대표자 고치기
        print("\n[⑨ 관리자 명단 편집 — 대표자 고치기]")
        pg.evaluate("() => window.CertApp.switchView('cover')")
        pg.wait_for_timeout(400)
        pg.click("#cvAdmin")
        pg.wait_for_selector("#lockPass", state="visible", timeout=10000)
        pg.fill("#lockPass", ROSTER_PW)
        pg.click("#lockGo")
        pg.wait_for_selector("#adminTabs", state="visible", timeout=15000)
        pg.wait_for_timeout(600)
        pg.click('.atab[data-atab="people"]')
        pg.wait_for_selector("#peList .hitem", timeout=20000)
        pg.fill("#peQ", a["name"])
        pg.wait_for_timeout(600)
        pg.click("#peList [data-pedit]")
        pg.wait_for_timeout(500)
        pg.fill("#peRep", "")
        pg.type("#peRep", "황대표", delay=120)
        pg.wait_for_timeout(300)
        pg.click("#peSave")
        pg.wait_for_timeout(1200)
        saved = next((x for x in people_of(pg) if x.get("id") == a.get("id")), {})
        print("    저장된 대표자:", saved.get("representative"), "· 입력칸", pg.input_value("#peRep"))
        check("명단의 대표자가 고친 값으로 저장됨", saved.get("representative") == "황대표", saved.get("representative"))
        check("고치기 서식에도 그 값이 남음", pg.input_value("#peRep") == "황대표", pg.input_value("#peRep"))
        pg.screenshot(path=str(OUT / "04-명단-대표자-수정.png"))

        # ------------------------------------------------ ⑩ 콘솔
        print("\n[⑩ 콘솔]")
        real = [e for e in errors if "favicon" not in e and "sw.js" not in e and "service worker" not in e.lower()]
        check("콘솔 오류 0", len(real) == 0, real[:4])
        ctx.close()
        b.close()

    print("\n결과:", "모두 통과" if not fails else ("실패 %d건" % len(fails)))
    for f in fails:
        print("  -", f)
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
