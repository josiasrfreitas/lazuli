from sub import *
C="05c11b5f-d352-6d80-8b7c-aa867b9bd25d"
def rawclick(t):
    js='(()=>{const e=[...document.querySelectorAll("button")].find(b=>((b.getAttribute("aria-label")||"")+" "+b.innerText).includes(%s));if(!e)return "no";e.scrollIntoView({block:"center"});e.click();return "ok"})()'%json.dumps(t)
    r=ev(js)
    for _ in range(6):
        if r!="no": break
        time.sleep(3); r=ev(js)
    time.sleep(1.2); return r
for name,t in [("acoes-da-turma","Ações da turma"),("historico-da-turma","Ver histórico"),("notas-do-aluno","Ver notas de"),("acoes-do-aluno","Ações de ")]:
    try:
        goto(f"/turmas/{C}"); time.sleep(4)
        r=rawclick(t); print(">>",name,r,flush=True)
        if r=="ok": snap("pedagogico/ficha-turma",name)
        closeall()
    except Exception as e: print("ERRO",name,repr(e)[:100])
print("DONE")
