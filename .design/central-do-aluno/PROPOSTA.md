# Central do aluno por período · proposta (Gate A)

Status: **proposta**. Protótipo descartável `prototipo/index.html`; capturas em `screenshots/`
(1366×768 e 1024×700, sem rolagem da página).

## O que liga as coisas hoje

- `Contract`: aluno, pagador, `startsOn`/`endsOn`, `terminatedAt`. **Sem FK para matrícula,
  turma ou período.**
- `Enrollment`: aluno, turma, `entryDate`/`exitDate`. `Class` → período (`semesterId`) e estágio
  (`sharedStageId`); `PedagogicalProgress` → estágio da matrícula ao longo do tempo.
- `ContractBook`: contrato, estágio, posição (`semester` 1, 2…). `MaterialOrder`: pedido, estágio.
- Logo, "contrato + turma + estágio + livro" de um período é **inferido**: matrícula do período
  cujas datas cruzam a vigência do contrato; livro do contrato com o estágio dessa matrícula. A
  rescisão já faz o mesmo (pega as matrículas ativas do aluno). Contrato anual cobre dois períodos.

Proposta: inferir no PR 2, sem migração. Se dois contratos cobrirem o mesmo período, o período
mostra os dois para escolher.

## Tela

![período](screenshots/periodo-1366.png)

Aba "Financeiro" → "Contratos e financeiro". Em cima, uma fileira de **períodos** do aluno, do
mais antigo ao próximo (rola na horizontal): turma · estágio e um selo (vigente, encerrado,
rescindido, valor vencido, "sem contrato", "só financeiro"). Embaixo, o período escolhido:

- título com turma e estágio; linha com contrato, pagador, vencimento e livro;
- tabela de cobranças **do contrato inteiro** (mensalidades e livros), com `DataTable` e as linhas
  que já existem; só a tabela rola;
- primário "Receber"; "Mais ações": Vender livro neste contrato, Cancelar livro, Remanejar
  parcelas, Renegociar, Rescindir.

Casos: contrato sem turma vira um item "só financeiro" no período da vigência; matrícula sem
contrato no sistema (não migrado) mostra só a turma e "Contrato não cadastrado", sem ações; pedido
avulso fica fora. Período escolhido na URL (`?secao=financeiro&periodo=<id>`); padrão: o atual.

## Vender livro

O contrato é o do período escolhido. O servidor valida que é do aluno e não está rescindido.

## Remanejar parcelas (regras)

1. Um contrato por vez, em diálogo com prévia: tirar parcela, mudar data/valor, pôr parcela (data
   e valor livres, em mensalidade ou num livro), cancelar ou vender livro, motivo obrigatório.
2. "Distribuir igualmente" divide o total pelas datas (centavos, resto na última); dá para
   sobrescrever.
3. Total pode mudar; a prévia mostra a diferença e o motivo fica registrado.
4. Principal pago nunca muda; paga fica travada; parcialmente paga só mexe no saldo; isenta fica
   de fora.
5. Nada é apagado: tirar = isentar com referência; mudar valor = ajuste de correção; pôr = parcela
   nova.
6. Datas livres, inclusive passadas e fora da vigência (com aviso).
7. Vencidas: juros e multa até hoje aparecem na prévia; pode levar para as novas ou perdoar.
8. Prévia com versão + `commandId` (como renegociação e rescisão); contrato rescindido não remaneja.
9. Registro em tabela nova (`ContractRearrangement`, com antes/depois) e atividade "Contrato
   remanejado". PDF assinado não muda.

## Perguntas

1. Total pode mudar no remanejamento (regra 3) ou fica travado?
2. Juros/multa das vencidas (regra 7): levar/perdoar, ou só principal?
3. Cancelar livro deve tirar também a reserva do contrato? Hoje, um livro vendido e depois
   cancelado volta como "Combinado no contrato · Sem cobrança" (achado no PR #508).
