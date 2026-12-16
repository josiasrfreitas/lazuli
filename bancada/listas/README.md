# Listas escolares da bancada

Em 16/12, a prova local de 25 listas usa a fixture marcada chat_eval_bancada365. A partir da raiz, no mesmo ambiente do runner da bancada, execute `node --import tsx bancada/listas/prova.ts`. O teste não chama o modelo. Mede uma leitura por lista com o gate já aberto, compara contagens SQL e confere amostras ou totais com as consultas das telas. Para pendências, compara o grupo de ocorrências com SQL e os totais de cada grupo presente com o Início.

Em `consultar`, use o prefixo `lista_` e filtros `de` e `ate` inclusivos em AAAA-MM-DD. A descrição de cada lista informa a data de referência. Outros filtros usam igualdade por coluna, com tokens de pessoa ou turma do gate. Uma leitura acima de 5.000 linhas pede recorte menor. O limite é de saída, algumas leituras filtram em memória.

## Cuidados ao comparar

- A grade de turmas usa a ocupação de hoje, inclusive para turmas futuras. Matrícula programada não ocupa vaga hoje. O status ACTIVE do cadastro do aluno é separado da existência de vínculo ocupando vaga.
- Para chamada, use todas as aulas não canceladas até o corte. A carga realizada da tela docente exige registro e confirmação. A falta de confirmação em aula futura não constitui pendência hoje.
- Reposições são minutos de cobertura por falta na tela de ausências. Os cinco registros legados de Makeup não representam essa população. Agendamentos com aula de destino podem coincidir com a carga da turma.
- Rematrícula segue a campanha do painel. Conta elegíveis mesmo sem proposta. O status de publicação de uma proposta é outra pergunta.
- Parcelas seguem o saldo cobrável da tela. Pagamentos são alocações por parcela. Recebimentos são lançamentos, com taxa separada e líquido antes dos estornos. Saídas usam o dia do pagamento ao fornecedor. Despesas usam vencimento. A categoria é a referência ao cadastro, sem texto avulso.
- A ficha de interessado tem modalidade e formato, sem turno desejado estruturado. O pagamento tem data de lançamento e taxa, sem data prevista de repasse. Visitas incluem testes de nível. O calendário distingue fechamento e interrupção cadastrada como feriado.

## Medições de 16/12

Uma execução local por consulta, sem isolamento de carga, sem custo de modelo. Presenças usa novembro de 2026. Demais consultas sem período. A leitura de pendências sem filtros retornou os 357 itens do painel. No recorte de ocorrências foram 38 em 222 ms.

| Lista           | Linhas |  ms |
| --------------- | -----: | --: |
| aulas           |   1238 | 425 |
| presencas       |   1760 | 118 |
| notas           |   1689 | 303 |
| reposicoes      |    668 | 692 |
| parcelas        |   3030 | 794 |
| pagamentos      |   1379 | 329 |
| despesas        |      6 |  14 |
| contratos       |    220 | 931 |
| saidas          |      2 |   8 |
| recebimentos    |   1379 |  61 |
| matriculas      |    234 | 139 |
| alunos          |    252 | 227 |
| turmas          |     31 |  16 |
| horarios        |     57 |  13 |
| professores     |      7 |  20 |
| rematriculas    |    222 |  55 |
| agendamentos    |     17 | 115 |
| interessados    |     34 |   9 |
| visitas         |     17 |  13 |
| ocorrencias     |     38 |   6 |
| intervencoes    |      6 |   5 |
| acompanhamentos |      5 |   6 |
| materiais       |    390 | 314 |
| calendario      |     11 |   7 |
| pendencias      |    357 | 136 |
