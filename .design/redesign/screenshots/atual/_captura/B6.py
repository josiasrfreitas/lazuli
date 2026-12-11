from sub import *
S="b974fe63-c57f-5dc5-e58d-864b52e11441"; C="05c11b5f-d352-6d80-8b7c-aa867b9bd25d"
pgs=[("inicio/home","/","home"),("pedagogico/alunos","/alunos","lista"),("pedagogico/ficha-aluno",f"/alunos/{S}","visao-geral"),("financeiro/recebiveis","/recebiveis","lista"),("pedagogico/ficha-turma",f"/turmas/{C}","visao-geral")]
for f,p,n in pgs:
    try: page(f,p,n+"-escuro",theme="dark")
    except Exception as e: print("ERRO",n,repr(e)[:150])
ev('localStorage.setItem("lazuli-theme","light");1')
ev('Object.keys(localStorage).filter(k=>k.startsWith("lazuli.admin-mobile-notice")).forEach(k=>localStorage.removeItem(k));1')
for f,p,n in pgs:
    try:
        goto(p,390,844)
        if f=="inicio/home":
            time.sleep(1.5); snap("inicio/home","aviso-celular-390")
            click("Entendi, continuar"); time.sleep(1)
        shot(f,n+"-390",390,844)
    except Exception as e: print("ERRO 390",n,repr(e)[:150])
ev('Object.keys(localStorage).filter(k=>k.startsWith("lazuli.admin-mobile-notice")).forEach(k=>localStorage.removeItem(k));1')
vp(1440,900)
print("DONE")
