from cap import *
BTN='''JSON.stringify([...document.querySelectorAll("button,a[role=button],[role=tab],[role=combobox],[role=menuitem],summary")].filter(e=>e.getClientRects().length&&!e.closest("aside,nav")).map(e=>((e.getAttribute("aria-label")||"")+"~"+(e.innerText||"").trim().replace(/\\s+/g," ")).slice(0,60)))'''
def buttons(): return ev(BTN)
def click(text,sel="button,a[role=button],[role=tab],[role=combobox],[role=menuitem],[role=option],summary,a,[role=checkbox]",nth=0,root="document"):
    js='''(()=>{const t=%s;const els=[...%s.querySelectorAll(%s)].filter(e=>e.getClientRects().length&&!e.disabled&&!e.closest("aside,nav[aria-label=\\"Navegação principal\\"]"));
const m=els.filter(e=>{const s=((e.getAttribute("aria-label")||"")+"~"+(e.innerText||"")).replace(/\\s+/g," ").trim();return s.includes(t)});
if(!m[%d])return "no";m[%d].scrollIntoView({block:"center"});m[%d].click();return "ok "+m.length})()'''%(json.dumps(text),root,json.dumps(sel),nth,nth,nth)
    r=ev(js)
    for _ in range(8):
        if r not in ('no',None): break
        time.sleep(2.5); r=ev(js)
    time.sleep(1.2); return r
def dialogs():
    return ev('JSON.stringify([...document.querySelectorAll("[role=dialog],[role=alertdialog],[role=menu],[role=listbox],[data-slot*=popover],[data-slot*=sheet]")].filter(e=>e.getClientRects().length).map(e=>e.getAttribute("role")+":"+((e.querySelector("h1,h2,h3,[data-slot*=title]")||{}).innerText||e.innerText||"").slice(0,40).replace(/\\n/g," ")))') or []
def esc(n=1):
    for i in range(n):
        orca("keypress","--key","Escape"); time.sleep(0.7)
def snap(folder,name,**k):
    time.sleep(0.8); ready(10); d=dialogs()
    r=shot(folder,name,full=False,note="overlay: "+"; ".join(d) if d else "SEM OVERLAY",**k)
    print("   overlays:",d,flush=True); return d
def closeall():
    for i in range(3):
        if not dialogs(): return
        esc()
        if dialogs(): click("Cancelar"); click("Fechar")
def typeq(text,sel='input[type=search],input[placeholder*="uscar"],input[placeholder*="esquis"],input[aria-label*="uscar"]'):
    js='''(()=>{const i=[...document.querySelectorAll(%s)].find(e=>e.getClientRects().length&&!e.closest("aside"));if(!i)return "no";const s=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set;s.call(i,%s);i.dispatchEvent(new Event("input",{bubbles:true}));return "ok"})()'''%(json.dumps(sel),json.dumps(text))
    r=ev(js); time.sleep(2); return r
def step(fn,*a,**k):
    try: return fn(*a,**k)
    except Exception as e: print("  ERRO",fn.__name__,a[:2],repr(e)[:150],flush=True)
import re
def key(k): orca("keypress","--key",k); time.sleep(1.2)
def run(specs,only=None,a_inline=False):
    """spec: (folder,name,path,[actions]); action: ("click",text[,nth]) ("key",k) ("type",t) ("wait",s) ("js",code)"""
    for folder,name,path,acts in specs:
        if only and not re.search(only,folder+"/"+name): continue
        try:
            goto(path)
            res=[]
            for a in acts:
                if a[0]=="click": res.append(click(a[1],nth=a[2] if len(a)>2 else 0))
                elif a[0]=="key": key(a[1])
                elif a[0]=="type": res.append(typeq(a[1]))
                elif a[0]=="wait": time.sleep(a[1])
                elif a[0]=="js": ev(a[1]); time.sleep(1)
            print(">>",folder,name,res,flush=True)
            if any(r in ("no",None) for r in res): print("  SKIP (clique não achou alvo)",flush=True); continue
            d=snap(folder,name)
            if not d and not a_inline: print("  SEM OVERLAY",folder,name,flush=True)
        except Exception as e:
            print("  ERRO",folder,name,repr(e)[:200],flush=True)
        try: closeall()
        except Exception as e: print("  ERRO closeall",repr(e)[:100],flush=True)
