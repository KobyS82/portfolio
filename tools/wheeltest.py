"""Drive headless Edge over CDP: send mouse-wheel clicks to the portfolio and log where it lands.
usage: python wheeltest.py <width> <height> <plan>   plan like "3,3,3,3,3,-3,-3" (clicks per burst, sign = direction)
"""
import json, sys, time, subprocess, urllib.request, os
from websockets.sync.client import connect

W, H = int(sys.argv[1]), int(sys.argv[2])
plan = sys.argv[3].split(",")
url = sys.argv[4] if len(sys.argv) > 4 else "http://127.0.0.1:8799/index.html"
port = 9333
prof = os.path.join(os.path.dirname(os.path.abspath(__file__)), "edgeprof")
edge = subprocess.Popen([r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe", "--headless=new",
    f"--remote-debugging-port={port}", f"--user-data-dir={prof}", f"--window-size={W},{H}", "--no-first-run",
    "--force-prefers-no-reduced-motion", "about:blank"])
try:
    for _ in range(50):
        try:
            tabs = json.load(urllib.request.urlopen(f"http://127.0.0.1:{port}/json")); break
        except Exception: time.sleep(0.2)
    ws_url = [t for t in tabs if t["type"] == "page"][0]["webSocketDebuggerUrl"]
    ws = connect(ws_url, max_size=None); n = [0]
    def cdp(method, **params):
        n[0] += 1; ws.send(json.dumps({"id": n[0], "method": method, "params": params}))
        while True:
            m = json.loads(ws.recv())
            if m.get("id") == n[0]: return m.get("result", m)
    def js(expr): return cdp("Runtime.evaluate", expression=expr, returnByValue=True)["result"].get("value")
    cdp("Emulation.setDeviceMetricsOverride", width=W, height=H, deviceScaleFactor=1, mobile=False)
    cdp("Emulation.setEmulatedMedia", features=[{"name": "prefers-reduced-motion", "value": "no-preference"}])
    cdp("Page.navigate", url=url); time.sleep(4)
    state = """(()=>{const ps=[...document.querySelectorAll('.panel')];const names=ps.map(p=>p.className.replace('panel','').trim()||'hero');
      const r=ps.map(p=>Math.round(p.getBoundingClientRect().top));let cur=0;r.forEach((t,i)=>{if(t<=2)cur=i});
      return {y:Math.round(scrollY),page:names[cur],pageTop:r[cur],h:ps.map(p=>p.offsetHeight),names,vh:innerHeight,flat:document.documentElement.classList.contains('flat')}})()"""
    s = js(state); print("vh", s["vh"], "flat", s["flat"]); print("pages", list(zip(s["names"], s["h"])))
    print(f"start y={s['y']} on {s['page']}")
    for tok in plan:
        if tok.startswith('r'):
            w,h=map(int,tok[1:].split('x')); cdp("Emulation.setDeviceMetricsOverride", width=w, height=h, deviceScaleFactor=1, mobile=False)
            time.sleep(1.5); s=js(state); print(f"resized to {w}x{h} -> y={s['y']} page={s['page']} top={s['pageTop']}"); continue
        burst=int(tok)
        d = 100 if burst > 0 else -100
        for _ in range(abs(burst)):
            cdp("Input.dispatchMouseEvent", type="mouseWheel", x=W//2, y=H//2, deltaX=0, deltaY=d); time.sleep(0.12)
        time.sleep(1.6)
        s = js(state); print(f"{burst:+d} clicks -> y={s['y']} page={s['page']} (its top at {s['pageTop']})")
finally:
    edge.kill()
