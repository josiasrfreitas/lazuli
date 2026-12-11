from sub import *
S="b974fe63-c57f-5dc5-e58d-864b52e11441"; C="05c11b5f-d352-6d80-8b7c-aa867b9bd25d"; L="/interessados/e2105abf-6d7a-fcf6-6f98-4ba261e7c558"
U="00000000-0000-4000-8000-000000000000"
FA="pedagogico/ficha-aluno"
specs=[
(FA,"editar-dados-aluno",f"/alunos/{S}?secao=cadastro",[("click","Editar dados do aluno")]),
(FA,"editar-situacao-academica",f"/alunos/{S}?secao=cadastro",[("click","Editar situação acadêmica")]),
(FA,"editar-responsavel",f"/alunos/{S}?secao=cadastro",[("click","Editar responsável")]),
(FA,"excluir-anexo-confirmacao",f"/alunos/{S}?secao=cadastro",[("click","Excluir identidade do aluno")]),
(FA,"outras-acoes-financeiro",f"/alunos/{S}?secao=financeiro",[("click","Outras ações")]),
("pedagogico/formacao-turmas","revisar-vinculos","/turmas/formacao",[("click","Revisar vínculos")]),
("comercial/colaboradores","busca-sem-resultado","/colaboradores",[("type","zzzxqk")]),
("comercial/leads","busca-sem-resultado","/interessados",[("type","zzzxqk")]),
("comercial/lead-detalhe","agendar-nivelamento",L,[("click","Agendar nivelamento")]),
("comercial/lead-detalhe","agendar-experimental",L,[("click","Agendar experimental")]),
("financeiro/recebiveis","negociar-parcela","/recebiveis",[("click","Negociar: parcela")]),
("financeiro/parcelas-a-pagar","registrar-pagamento","/parcelas-a-pagar",[("click","Registrar pagamento")]),
("pedagogico/docentes","busca-sem-resultado","/professores",[("type","zzzxqk")]),
]
run(specs)
for f,p,n in [("pedagogico/acompanhamento-intervencao","/acompanhamento/intervencoes/2e1dec54-9ad0-7e76-1fa7-ba9eae4b1191","intervencao"),
 ("estados",f"/alunos/{U}","aluno-inexistente"),("estados",f"/turmas/{U}","turma-inexistente"),("estados",f"/estagios/{U}","estagio-inexistente"),
 ("estados",f"/interessados/{U}","lead-inexistente"),("estados",f"/aulas/{U}","aula-inexistente"),("estados","/rota-que-nao-existe","rota-inexistente-404")]:
    try: page(f,p,n,expect="*",full=False)
    except Exception as e: print("ERRO",n,repr(e)[:100])
def rawclick(t):
    js='(()=>{const e=[...document.querySelectorAll("button,a,[role=button]")].find(b=>((b.getAttribute("aria-label")||"")+" "+b.innerText).includes(%s));if(!e)return "no";e.scrollIntoView({block:"center"});e.click();return "ok"})()'%json.dumps(t)
    r=ev(js)
    for _ in range(5):
        if r!="no": break
        time.sleep(3); r=ev(js)
    time.sleep(1.5); return r
for name,t in [("historico-da-turma","histórico"),("notas-do-aluno","Ver notas de"),("acoes-do-aluno","Ações de ")]:
    try:
        goto(f"/turmas/{C}"); r=rawclick(t); print(">>",name,r,flush=True)
        if r=="ok": snap("pedagogico/ficha-turma",name)
        closeall()
    except Exception as e: print("ERRO",name,repr(e)[:100])
# escuro e 390 refeitos
page("pedagogico/ficha-aluno",f"/alunos/{S}","visao-geral-escuro",theme="dark")
ev('Object.keys(localStorage).filter(k=>k.startsWith("lazuli.admin-mobile-notice")).forEach(k=>localStorage.removeItem(k));1')
goto("/",390,844); time.sleep(3); snap("inicio/home","aviso-celular-390"); click("Entendi, continuar"); time.sleep(2); shot("inicio/home","home-390",390,844)
for f,p,n in [("pedagogico/ficha-aluno",f"/alunos/{S}","visao-geral-390"),("pedagogico/ficha-turma",f"/turmas/{C}","visao-geral-390"),("financeiro/recebiveis","/recebiveis","lista-390")]:
    goto(p,390,844); shot(f,n,390,844)
ev('Object.keys(localStorage).filter(k=>k.startsWith("lazuli.admin-mobile-notice")).forEach(k=>localStorage.removeItem(k));1')
vp(1440,900); ev('localStorage.setItem("lazuli-theme","light");1')
print("DONE")
