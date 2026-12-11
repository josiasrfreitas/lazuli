from sub import *
run([
("financeiro/despesas","nova-despesa","/despesas",[("wait",15),("click","Nova despesa")]),
("financeiro/parcelas-a-pagar","registrar-pagamento","/parcelas-a-pagar",[("wait",15),("click","Registrar pagamento")]),
("pedagogico/ficha-turma","historico-da-turma",f"/turmas/05c11b5f-d352-6d80-8b7c-aa867b9bd25d",[("wait",10),("click","Ver histórico")]),
])
vp(1440,900); ev('localStorage.setItem("lazuli-theme","light");1'); print("DONE")
