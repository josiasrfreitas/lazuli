from sub import *
S="b974fe63-c57f-5dc5-e58d-864b52e11441"
specs=[
("inicio/estados","paleta-comandos","/",[("key","Control+k")]),
("pedagogico/alunos","filtro-turma","/alunos",[("click","Turma",1)]),
("pedagogico/alunos","busca-sem-resultado","/alunos",[("type","zzzxqk")]),
("pedagogico/ficha-aluno","foto",f"/alunos/{S}?secao=pedagogico",[("click","Ver foto de")]),
("pedagogico/ficha-aluno","agenda",f"/alunos/{S}?secao=pedagogico",[("click","Agenda")]),
("pedagogico/ficha-aluno","plano-de-ensino",f"/alunos/{S}?secao=pedagogico",[("click","Ver plano de ensino")]),
("pedagogico/ficha-aluno","popover-frequencia",f"/alunos/{S}?secao=pedagogico",[("click","Sobre frequência")]),
("pedagogico/ficha-aluno","aulas-e-presencas",f"/alunos/{S}?secao=pedagogico",[("click","Ver aulas e presenças")]),
("pedagogico/ficha-aluno","avaliacoes-e-notas",f"/alunos/{S}?secao=pedagogico",[("click","Ver avaliações e notas")]),
("pedagogico/ficha-aluno","registrar-intervencao",f"/alunos/{S}?secao=pedagogico",[("click","Registrar intervenção")]),
("pedagogico/ficha-aluno","registrar-ocorrencia",f"/alunos/{S}?secao=pedagogico",[("click","Registrar ocorrência")]),
("pedagogico/ficha-aluno","historico-frequencia",f"/alunos/{S}?secao=pedagogico",[("click","Ver frequência de")]),
]
run(specs); print("DONE")
