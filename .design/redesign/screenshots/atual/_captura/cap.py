import json, os, subprocess, shutil, time, sys
P="bed519ef-c6ea-45ee-a8dc-e68360633265"
BASE="http://redesign-pedra.lazuli.localhost"
OUT="/home/ubuntu/orca/workspaces/lazuli/redesign-pedra/.design/redesign/screenshots/atual"
LOG="/home/ubuntu/orca/workspaces/lazuli/redesign-pedra/.design/redesign/screenshots/atual/_captura/capture.jsonl"
def orca(*a, timeout=150):
    r=subprocess.run(["orca",*a,"--page",P,"--json"],capture_output=True,text=True,timeout=timeout)
    try: d=json.loads(r.stdout)
    except Exception: return {"ok":False,"error":r.stdout[-300:]+r.stderr[-300:]}
    return d
def ev(js):
    d=orca("eval","--expression",js)
    if not d.get("ok"): return None
    v=d["result"]["result"]
    try: return json.loads(v)
    except Exception: return v
STATE='''JSON.stringify((()=>{const o=document.querySelector("nextjs-portal")?.shadowRoot;const t=document.body?.innerText||"";
return {ready:document.readyState,pulse:[...document.querySelectorAll(".animate-pulse,[data-slot*=skeleton],[aria-busy=true]")].filter(e=>e.getClientRects().length).length,len:t.length,
err:!!o?.querySelector("[data-nextjs-dialog],[role=dialog]"),h1:document.querySelector("h1")?.innerText||"",path:location.pathname+location.search,boundary:/Algo deu errado|Application error|Não foi possível carregar/.test(t),theme:document.documentElement.dataset.theme,sw:document.documentElement.scrollWidth,iw:innerWidth}})())'''
def ready(limit=90):
    start=time.time(); prev=None; stable=0; s={}
    while time.time()-start<limit:
        s=ev(STATE) or {}
        if isinstance(s,dict) and s.get("ready")=="complete" and s.get("len",0)>30:
            stable = stable+1 if s.get("len")==prev else 0
            prev=s.get("len")
            if stable>=2 and (s.get("pulse")==0 or time.time()-start>35 or s.get("err")): break
        time.sleep(0.5)
    return s
def vp(w=1440,h=900):
    orca("viewport","--width",str(w),"--height",str(h),"--scale","1")
def goto(path,w=1440,h=900,theme="light"):
    want=path.split("?")[0]
    for _i in range(3):
        orca("goto","--url",BASE+path)
        cur=ev("location.pathname") or ""
        if cur==want: break
        time.sleep(3)
    vp(w,h)
    if ev('document.documentElement.dataset.theme')!=theme:
        ev(f'localStorage.setItem("lazuli-theme","{theme}")')
        orca("goto","--url",BASE+path); vp(w,h)
    s=ready(45)
    for _w in range(12):
        n=ev('(document.querySelector("main")||document.body).innerText.length')
        if isinstance(n,(int,float)) and n>120: break
        time.sleep(4)
    time.sleep(0.5)
    return s
def png(dest):
    for i in range(12):
        d=orca("screenshot")
        if d.get("ok") and "result" in d: break
        time.sleep(8)
    else:
        print("  PNG FAIL",dest,flush=True); return False
    shutil.copy(d["result"]["path"],dest); return True
EXTRA='''(()=>{let m=document.documentElement.scrollHeight-innerHeight;for(const e of document.querySelectorAll("*")){if(String(e.className).includes("sidebar"))continue;const d=e.scrollHeight-e.clientHeight;if(d>8&&e.clientHeight>120&&/auto|scroll/.test(getComputedStyle(e).overflowY))m=Math.max(m,d)}return String(m)})()'''
def hide():
    ev('(()=>{if(!document.getElementById("cap-hide")){const s=document.createElement("style");s.id="cap-hide";s.textContent="nextjs-portal{display:none!important}"+(window.__noanim?"*{animation:none!important;transition:none!important}":"");document.head.appendChild(s)}return "1"})()')
def shot(folder,name,w=1440,h=900,full=True,note="",**meta):
    s=ev(STATE) or {}
    d=os.path.join(OUT,folder); os.makedirs(d,exist_ok=True)
    existing=[f for f in os.listdir(d) if f.endswith(".png") and not f.endswith("-full.png")]
    same=[f for f in existing if f[3:-4]==name]
    n=int(same[0][:2]) if same else len(existing)+1
    base=os.path.join(d,f"{n:02d}-{name}")
    for _v in range(3):
        if ev('innerWidth')==w: break
        vp(w,h); time.sleep(1.5)
    hide(); time.sleep(1.2); png(base+".png")
    for _r in range(3):
        if os.path.getsize(base+".png")>8000: break
        time.sleep(3); png(base+".png")
    extra=0
    if full:
        for i in range(3):
            e=int(float(ev(EXTRA) or 0))
            if e<=8: break
            extra=min(extra+e,4500-h); vp(w,h+extra); time.sleep(0.8)
            if extra>=4500-h: break
        if extra:
            png(base+"-full.png"); vp(w,h); time.sleep(0.4)
        else: shutil.copy(base+".png",base+"-full.png")
    rec={"file":os.path.relpath(base,OUT),"path":s.get("path"),"h1":s.get("h1"),"pulse":s.get("pulse"),"err":s.get("err"),"boundary":s.get("boundary"),"extra":extra,"overflowX":(s.get("sw",0)-s.get("iw",0)),"note":note}
    open(LOG,"a").write(json.dumps(rec,ensure_ascii=False)+"\n")
    print(rec["file"],rec["path"],"|",rec["h1"],"| pulse",rec["pulse"],"ERR" if rec["err"] else "","BOUNDARY" if rec["boundary"] else "","extra",extra,flush=True)
    return rec
def page(folder,path,name="tela",theme="light",w=1440,h=900,expect=None,**k):
    want=expect or path.split("?")[0]
    for i in range(4):
        goto(path,w,h,theme)
        cur=ev('location.pathname') or ""
        if cur==want or (expect is None and cur.startswith(want)) or expect=="*": break
        print("  retry",path,"->",cur,flush=True)
    else:
        # Never file a capture of the wrong route under the expected name: an unexpected
        # redirect (e.g. to /login) after all retries is an error. Pass `expect` for redirects
        # the capture means to record.
        raise SystemExit(f"capture aborted: {path} ended on {cur!r}, expected {want!r}")
    return shot(folder,name,w,h,**k)
