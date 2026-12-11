from sub import *
S="b974fe63-c57f-5dc5-e58d-864b52e11441"; C="05c11b5f-d352-6d80-8b7c-aa867b9bd25d"
FT="pedagogico/ficha-turma"
specs=[
(FT,"acoes-da-turma",f"/turmas/{C}",[("wait",5),("click","Ações da turma")]),
(FT,"historico-da-turma",f"/turmas/{C}",[("click","Ver histórico")]),
(FT,"notas-do-aluno",f"/turmas/{C}",[("click","Ver notas de Vinícius")]),
("pedagogico/turmas","mais-filtros","/turmas",[("click","Mais filtros")]),
("pedagogico/acompanhamento-intervencao","intervencao","/acompanhamento/intervencoes/2e1dec54-9ad0-7e76-1fa7-ba9eae4b1191",[("wait",5)]),
]
run(specs,a_inline=True);
for f,p,n,ex in [("pedagogico/aula-detalhe","/aulas/ca045ef0-7d26-9b2c-d6b7-1d2453828678","aula","*"),("pedagogico/ficha-turma",f"/turmas/{C}?secao=aulas","aulas","*"),("pedagogico/ficha-docente",f"/professores/5165ea80-6652-4202-9a32-55185918bfb3?secao=alunos","alunos","*")]:
    try:
        goto(p); time.sleep(20); ready(60); shot(f,n)
    except Exception as e: print("ERRO",n,repr(e)[:100])
print("DONE")
