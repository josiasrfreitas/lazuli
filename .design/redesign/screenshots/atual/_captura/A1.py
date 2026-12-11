from sub import *
H="estados/"
def S():
    goto("/");
print("== command palette")
goto("/"); print(click("Buscar no sistema")); snap("inicio/estados","paleta-comandos"); closeall()
print("== conta"); print(click("Conta de Clara")); snap("inicio/estados","menu-conta"); closeall()
print("== pendencia detalhe")
goto("/"); print(click("Parcelas em atraso")); snap("inicio/estados","pendencia-parcelas-atraso"); print(buttons()[:20]); closeall()
goto("/"); print(click("Alunos sem turma")); snap("inicio/estados","pendencia-alunos-sem-turma"); closeall()
print("== alunos")
goto("/alunos"); print(click("Situação")); snap("pedagogico/alunos","filtro-situacao"); closeall()
goto("/alunos"); print(click("Pendência")); snap("pedagogico/alunos","filtro-pendencia"); closeall()
goto("/alunos"); print(click("Turma",nth=0)); snap("pedagogico/alunos","filtro-turma"); closeall()
goto("/alunos"); print(click("Mais filtros")); snap("pedagogico/alunos","mais-filtros"); closeall()
goto("/alunos"); print(click("Novo aluno")); snap("pedagogico/alunos","novo-aluno"); print(buttons()[:30]); closeall()
goto("/alunos"); print(typeq("zzzxqk")); shot("pedagogico/alunos","busca-sem-resultado",full=False)
print("DONE")
