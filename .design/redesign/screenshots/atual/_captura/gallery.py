import os, html
R=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
mods=["inicio","pedagogico","comercial","financeiro","administracao","publico","professor","estados"]
out=['<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Inventário visual do admin (antes do redesign)</title><style>body{font:14px system-ui;margin:24px;background:#f6f6f4;color:#222}h1{font-size:22px}h2{margin-top:36px;border-bottom:2px solid #ccc;padding-bottom:4px;text-transform:capitalize}h3{margin:20px 0 6px;font-size:14px;color:#555}.g{display:flex;flex-wrap:wrap;gap:12px}figure{margin:0;width:220px}figure img{width:220px;height:140px;object-fit:cover;object-position:top;border:1px solid #bbb;background:#fff;display:block}figcaption{font-size:12px;word-break:break-all;margin-top:3px}figcaption a{margin-left:6px}</style></head><body><h1>Inventário visual do admin (estado anterior ao redesign)</h1><p>Miniaturas abrem o PNG de viewport; &quot;página inteira&quot; abre a versão -full.</p>']
n=0
for m in mods:
    base=os.path.join(R,m)
    if not os.path.isdir(base): continue
    out.append(f"<h2>{m}</h2>")
    for dp,dn,fn in sorted(os.walk(base)):
        pngs=sorted(f for f in fn if f.endswith(".png") and not f.endswith("-full.png"))
        if not pngs: continue
        rel=os.path.relpath(dp,R)
        out.append(f"<h3>{html.escape(rel)}</h3><div class='g'>")
        for f in pngs:
            p=f"{rel}/{f}"; full=f[:-4]+"-full.png"; n+=1
            fl=f' <a href="{rel}/{full}">página inteira</a>' if full in fn else ""
            out.append(f'<figure><a href="{p}"><img loading="lazy" src="{p}" alt="{html.escape(f)}"></a><figcaption>{html.escape(f[:-4])}{fl}</figcaption></figure>')
        out.append("</div>")
out.append("</body></html>")
open(os.path.join(R,"index.html"),"w").write("\n".join(out)); print(n,"capturas")
