from sub import *
specs=[
("financeiro/despesas","nova-despesa","/despesas",[("wait",8),("click","Nova despesa")]),
("financeiro/parcelas-a-pagar","registrar-pagamento","/parcelas-a-pagar",[("wait",8),("click","Registrar pagamento")]),
("financeiro/contratos","busca-sem-resultado","/contratos",[("wait",5),("type","zzzxqk")]),
]
run(specs,a_inline=True); print("DONE")
