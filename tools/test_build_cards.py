"""Tests for the "How I build" cards: every card must really show up, on every screen size and way of getting there.

    python tools/test_build_cards.py                                  # tests the files in this folder
    python tools/test_build_cards.py https://koby-sillito.vercel.app  # tests the live site
    python tools/test_build_cards.py C:/some/other/copy               # tests another copy of the site

Uses headless Edge (needs `pip install websockets`). Takes about 3 minutes.
To add a screen size: add a line to SIZES. The cards themselves come from content.json, so a new card is tested too.
"""
import functools, http.server, json, os, shutil, subprocess, sys, tempfile, threading, time, unittest, urllib.request

from websockets.sync.client import connect

HERE = os.path.dirname(os.path.abspath(__file__))
EDGE = os.environ.get("EDGE", r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe")

#        name             width height  phone  motion   how the visitor gets there
SIZES = [("desktop_1920", 1920, 1080, False, True,  "wheel"),
         ("laptop_1366",  1366, 768,  False, True,  "wheel"),
         ("laptop_menu",  1366, 768,  False, True,  "menu"),
         ("short_1280",   1280, 600,  False, True,  "wheel"),
         ("tiny_1100",    1100, 500,  False, True,  "wheel"),
         ("narrow_900",   900,  700,  False, True,  "menu"),
         ("come_back",    1366, 768,  False, True,  "return"),   # see the cards, leave to Work, come back
         ("no_motion",    1366, 768,  False, False, "menu"),
         ("phone_390",    390,  844,  True,  True,  "touch"),
         ("phone_small",  360,  640,  True,  True,  "touch")]


class Browser:
    def __init__(self):
        self.profile = tempfile.mkdtemp(prefix="edgetest-")
        self.proc = subprocess.Popen([EDGE, "--headless=new", "--remote-debugging-port=0", f"--user-data-dir={self.profile}",
                                      "--no-first-run", "about:blank"], stderr=subprocess.DEVNULL)
        portfile = os.path.join(self.profile, "DevToolsActivePort")
        for _ in range(100):
            try:
                port = int(open(portfile).readline())
                tabs = json.load(urllib.request.urlopen(f"http://127.0.0.1:{port}/json"))
                page = [t for t in tabs if t["type"] == "page"][0]
                break
            except Exception:
                time.sleep(0.2)
        else:
            raise RuntimeError("Edge did not start")
        self.ws = connect(page["webSocketDebuggerUrl"], max_size=None)
        self.n = 0

    def cdp(self, method, **params):
        self.n += 1
        self.ws.send(json.dumps({"id": self.n, "method": method, "params": params}))
        while True:
            m = json.loads(self.ws.recv(timeout=30))
            if m.get("id") == self.n:
                if "error" in m:
                    raise RuntimeError(f"{method}: {m['error']}")
                return m["result"]

    def js(self, expr):
        r = self.cdp("Runtime.evaluate", expression=expr, returnByValue=True)
        if "exceptionDetails" in r:
            raise RuntimeError(r["exceptionDetails"]["text"] + " in " + expr[:80])
        return r["result"].get("value")

    def close(self):
        try:
            self.cdp("Browser.close")
            self.proc.wait(10)
        except Exception:
            self.proc.kill()
        shutil.rmtree(self.profile, ignore_errors=True)


# Where card i really is (offsetTop ignores the fly-in animation), measured from the top of the screen.
LAYOUT_TOP = """(()=>{const c=document.querySelectorAll('#blocks .blk')[%d],p=c.closest('.panel');let y=0,e=c;
  while(e&&e!==p){y+=e.offsetTop;e=e.offsetParent}return {top:p.getBoundingClientRect().top+y,h:c.offsetHeight,vh:innerHeight}})()"""

# What the visitor can actually see of card i right now.
LOOK = """(()=>{const c=document.querySelectorAll('#blocks .blk')[%d],s=getComputedStyle(c),r=c.getBoundingClientRect();
  const x=r.left+r.width/2,y=Math.min(innerHeight-2,Math.max(2,r.top+r.height/2)),hit=document.elementFromPoint(x,y);
  const i=c.querySelector('.ico path'),h=c.querySelector('h3'),p=c.querySelector('p');
  return {opacity:+s.opacity,transform:s.transform,left:r.left,right:r.right,top:r.top,bottom:r.bottom,w:r.width,h:r.height,
    vw:document.documentElement.clientWidth,vh:innerHeight,onTop:!!hit&&c.contains(hit),
    title:h.textContent,text:p.textContent,icon:!!i&&i.getBoundingClientRect().width>0,
    clipped:c.scrollHeight>c.clientHeight+2||c.scrollWidth>c.clientWidth+2}})()"""


def visit(b, url, size):
    """Go to the How I build page the way a visitor would, then look at each card. Returns one dict per card."""
    name, w, h, phone, motion, how = size
    b.cdp("Emulation.setDeviceMetricsOverride", width=w, height=h, deviceScaleFactor=1, mobile=phone)
    b.cdp("Emulation.setTouchEmulationEnabled", enabled=phone)
    b.cdp("Emulation.setEmulatedMedia", features=[{"name": "prefers-reduced-motion", "value": "no-preference" if motion else "reduce"}])
    b.cdp("Page.navigate", url="about:blank")
    b.cdp("Page.navigate", url=url)
    for _ in range(100):
        time.sleep(0.2)
        if b.js("document.querySelectorAll('#blocks .blk').length && document.readyState==='complete'"):
            break
    else:
        raise RuntimeError(f"{name}: the cards were never drawn")
    time.sleep(1.5)
    panel_top = "document.querySelector('.build').getBoundingClientRect().top"

    def wheel(direction):
        b.cdp("Input.dispatchMouseEvent", type="mouseWheel", x=w // 2, y=h // 2, deltaX=0, deltaY=100 * direction)

    def menu(page):
        b.js(f"document.querySelector('.menu a[href=\\\"#{page}\\\"]').click()")
        time.sleep(2.2)

    if how == "menu":
        menu("build")
    elif how == "return":
        for page in ("build", "work", "build"):
            menu(page)
            time.sleep(1.5)
    elif how == "wheel":
        for _ in range(60):
            if b.js(panel_top) <= 4:
                break
            for _ in range(3):
                wheel(1)
                time.sleep(0.12)
            time.sleep(1.5)
    else:
        for _ in range(100):
            if b.js(panel_top) <= 4:
                break
            b.js(f"scrollBy(0,Math.min({h // 2},{panel_top}))")
            time.sleep(0.15)

    cards = []
    for i in range(b.js("document.querySelectorAll('#blocks .blk').length")):
        for _ in range(30):                       # scroll on until this card's real spot is on screen
            at = b.js(LAYOUT_TOP % i)
            if at["top"] + at["h"] <= at["vh"] + 50 or at["top"] <= 60:
                break
            if how == "touch":
                b.js("scrollBy(0,120)")
            else:
                wheel(1)
            time.sleep(0.4)
        time.sleep(2.6)                           # longest fly-in: 4th card = .3s + 3*.38s + .85s, plus the flash
        cards.append(b.js(LOOK % i))
    return cards


class Cards(unittest.TestCase):
    pass


def add_test(name, fn):
    setattr(Cards, name, fn)


def make_tests(url, expected):
    seen = {}

    def look(self, size, i):
        if size[0] not in seen:
            seen[size[0]] = visit(self.browser, url, size)
        cards = seen[size[0]]
        self.assertEqual(len(cards), len(expected), "wrong number of cards on the page")
        return cards[i]

    for size in SIZES:
        for i, want in enumerate(expected):
            def test(self, size=size, i=i, want=want):
                c = look(self, size, i)
                self.assertGreater(c["opacity"], 0.99, "card is invisible (never flew in)")
                self.assertIn(c["transform"], ("none", "matrix(1, 0, 0, 1, 0, 0)"), "card did not land in its spot")
                self.assertTrue(c["w"] > 100 and c["h"] > 60, f"card has no size: {c['w']}x{c['h']}")
                self.assertTrue(c["left"] >= -1 and c["right"] <= c["vw"] + 1, "card sticks out sideways")
                self.assertTrue(c["bottom"] > 40 and c["top"] < c["vh"] - 40, f"card is off screen: top {c['top']:.0f}, screen {c['vh']}")
                self.assertTrue(c["onTop"], "something is covering the card")
                self.assertEqual((c["title"], c["text"]), (want["title"], want["text"]), "wrong words on the card")
                self.assertTrue(c["icon"], f"icon is missing (check \"{want.get('icon')}\" is in ICO)")
                self.assertFalse(c["clipped"], "the card's words are cut off")
            add_test(f"test_{size[0]}_card{i + 1}", test)


def main():
    target = sys.argv[1] if len(sys.argv) > 1 else os.path.dirname(HERE)
    server = None
    if not target.startswith("http"):
        class Quiet(http.server.SimpleHTTPRequestHandler):
            def log_message(self, *a):
                pass
        server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=target))
        threading.Thread(target=server.serve_forever, daemon=True).start()
        url = f"http://127.0.0.1:{server.server_address[1]}/index.html"
        with open(os.path.join(target, "content.json"), encoding="utf-8") as f:
            content = json.load(f)
    else:
        url = target.rstrip("/") + "/"
        content = json.load(urllib.request.urlopen(url + "content.json"))
    expected = [c for c in content["build"]["blocks"] if c.get("show", True) or content.get("preview")]
    print(f"testing {len(expected)} cards on {url}")
    make_tests(url, expected)
    Cards.browser = Browser()
    try:
        result = unittest.TextTestRunner(verbosity=2).run(unittest.defaultTestLoader.loadTestsFromTestCase(Cards))
    finally:
        Cards.browser.close()
        if server:
            server.shutdown()
    sys.exit(0 if result.wasSuccessful() else 1)


if __name__ == "__main__":
    main()
