from sub import *
U="00000000-0000-4000-8000-000000000000"
for folder,name,p in [("estados","aluno-inexistente",f"/alunos/{U}"),("estados","turma-inexistente",f"/turmas/{U}"),("estados","estagio-inexistente",f"/estagios/{U}"),("estados","lead-inexistente",f"/interessados/{U}"),("estados","aula-inexistente",f"/aulas/{U}"),("estados","rota-inexistente-404","/rota-que-nao-existe")]:
    try: page(folder,p,name,expect="*",full=False)
    except Exception as e: print("ERRO",name,repr(e)[:150])
print("DONE")
