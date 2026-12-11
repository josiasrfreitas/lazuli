from sub import *
S="b974fe63-c57f-5dc5-e58d-864b52e11441"; C="05c11b5f-d352-6d80-8b7c-aa867b9bd25d"; T="5165ea80-6652-4202-9a32-55185918bfb3"
page("inicio/home","/","home-escuro",theme="dark"); ev('localStorage.setItem("lazuli-theme","light");1')
page("pedagogico/aula-detalhe","/aulas/ca045ef0-7d26-9b2c-d6b7-1d2453828678","aula",expect="*")
page("pedagogico/ficha-docente",f"/professores/{T}?secao=alunos","alunos")
run([
("pedagogico/docentes","filtro-atuacao","/professores",[("click","Atuação")]),
("pedagogico/ficha-aluno","popover-health-score",f"/alunos/{S}",[("click","Como o health score é calculado")]),
("pedagogico/ficha-aluno","negociar-parcela",f"/alunos/{S}?secao=financeiro",[("click","Negociar ou suspender parcela 4")]),
("pedagogico/ficha-aluno","filtro-situacao-parcelas",f"/alunos/{S}?secao=financeiro",[("click","Situação")]),
("pedagogico/formacao-turmas","opcoes-formacao","/turmas/formacao",[("click","Opções da formação")]),
])
goto(f"/turmas/{C}")
ev('(()=>{const e=document.querySelector("button[aria-label=\\"Ações da turma\\"]");if(e)e.click();return 1})()'); time.sleep(1.5)
snap("pedagogico/ficha-turma","acoes-da-turma"); closeall()
ev('localStorage.setItem("lazuli-theme","light");1'); vp(1440,900)
print("DONE")
