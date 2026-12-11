from sub import *
S="b974fe63-c57f-5dc5-e58d-864b52e11441"; C="05c11b5f-d352-6d80-8b7c-aa867b9bd25d"
for p in [f"/alunos/{S}",f"/alunos/{S}?secao=cadastro",f"/alunos/{S}?secao=financeiro",f"/alunos/{S}?secao=planejamento",f"/turmas/{C}?secao=alunos",f"/turmas/{C}?secao=aulas","/aulas/ca045ef0-7d26-9b2c-d6b7-1d2453828678","/estagios/b1ebe538-14a9-4b3b-b3a0-87f205ad9e95","/atendimentos/00c0a3b0-64af-be7e-1634-60385584c335","/acompanhamento/intervencoes/2e1dec54-9ad0-7e76-1fa7-ba9eae4b1191","/workshop/acompanhamento","/avaliacoes/lancar","/planejamento"]:
    goto(p); b=buttons() or []
    b=[x for x in b if not x.startswith("Abrir WhatsApp") and "Ativar tema" not in x and "Conta de" not in x and "Buscar no sistema" not in x and "Ver notas de" not in x and "Ver frequência de" not in x]
    print("##",p,ev("location.pathname+location.search"),"\n",b[:40],flush=True)
print("DONE")
