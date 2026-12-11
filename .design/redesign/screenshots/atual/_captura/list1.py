from sub import *
S="b974fe63-c57f-5dc5-e58d-864b52e11441"; C="05c11b5f-d352-6d80-8b7c-aa867b9bd25d"; T="5165ea80-6652-4202-9a32-55185918bfb3"
for p in [f"/alunos/{S}",f"/alunos/{S}?secao=financeiro",f"/alunos/{S}?secao=pedagogico",f"/turmas/{C}",f"/professores/{T}","/turmas","/turmas/formacao","/aulas","/aulas?visao=academico","/estagios","/interessados","/interessados/e2105abf-6d7a-fcf6-6f98-4ba261e7c558","/contratos","/recebiveis","/despesas","/parcelas-a-pagar","/ajustes","/colaboradores","/financeiro","/comercial/analytics","/pedagogico/analytics","/atividades","/avaliacoes","/professores"]:
    goto(p); b=buttons() or []
    b=[x for x in b if not x.startswith("Abrir WhatsApp") and "Ativar tema" not in x and "Conta de" not in x and "Buscar no sistema" not in x]
    print("##",p,"\n",b[:45],flush=True)
