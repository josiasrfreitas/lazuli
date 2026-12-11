from sub import *
specs=[
("financeiro/analytics","aba-caixa","/financeiro",[("click","Caixa")]),
("financeiro/contratos","novo-contrato","/contratos",[("click","Novo contrato")]),
("financeiro/recebiveis","registrar-pagamento","/recebiveis",[("click","Registrar pagamento",0)]),
("financeiro/recebiveis","negociar-parcela","/recebiveis",[("click","Negociar: parcela")]),
("financeiro/recebiveis","busca-sem-resultado","/recebiveis",[("type","zzzxqk")]),
("financeiro/despesas","nova-despesa","/despesas",[("click","Nova despesa")]),
("financeiro/parcelas-a-pagar","registrar-pagamento","/parcelas-a-pagar",[("click","Registrar pagamento")]),
("administracao/log-atividades","mais-filtros","/atividades",[("click","Mais filtros")]),
("administracao/ajustes","opcoes-avancadas","/ajustes",[("click","Opções avançadas")]),
]
run(specs); print("DONE")
