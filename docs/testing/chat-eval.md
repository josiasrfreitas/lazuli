# Avaliação do chat analítico

A referência é o cenário de 14/12/2026 às 12h em São Paulo, com dados sintéticos de
`origin/main` em `0957ed84b`. Cada linha de `packages/api/test/chat/eval/questions.jsonl`
traz pergunta, turno anterior opcional, família, divisão, fatos, pedidos aceitos, formas,
comportamento e linhas esperadas. Um período ausente indica o retrato na data de referência
ou toda a campanha indicada. Os meses de cobrança são os de vencimento.

| Tema                    | Perguntas |
| ----------------------- | --------: |
| Cadastro e interessados |        20 |
| Pendências              |        15 |
| Rematrícula e material  |        15 |
| Financeiro              |        20 |
| Frequência              |        10 |
| Composição              |        10 |
| Continuação             |        10 |

São 60 bases, das quais 20 recebem duas variantes cada. As famílias permanecem inteiras
em desenvolvimento (70) ou reserva (30). Use somente desenvolvimento para ajustar ferramentas
e instruções. O repositório é público, portanto a separação é metodológica. Seis casos ativos exigem recusa ou
esclarecimento pertinente. As 100 perguntas estão ativas. As questões q040 e q041
usam SQL independente para descontar cancelamentos na data original e devoluções no dia
da devolução. O método é o da entrada original. A campanha tem 222 elegíveis, com 12 confirmações,
209 pendências e uma desistência formal adicionada exclusivamente na carga de avaliação.

Sem qualificação, semestre é o período letivo cadastrado em `Period` (tabela `Semester`).
A q057 pede os meses completos já encerrados do período em curso, de setembro a novembro.
Somente pedidos explícitos pelo primeiro ou segundo semestre do ano civil usam janeiro a
junho ou julho a dezembro.

## Preparação isolada

Use um PostgreSQL local vazio chamado `chat_eval` ou `chat_eval_<sufixo>`, exclusivo da avaliação.
Defina `DATABASE_URL` no ambiente para esse banco. Não use a base da escola. A partir da raiz,
aplique as migrações e carregue apenas os dados da escola fictícia, sem arquivos ou serviços externos.

```sh
pnpm --filter @lazuli/db prisma:deploy
NODE_ENV=test node --import tsx scripts/seed-chat-eval.ts
NODE_ENV=test node --import tsx packages/api/scripts/chat-eval.ts verify
NODE_ENV=test node --import tsx --test packages/api/test/chat/eval*.unit.test.ts
```

Use uma base nova mesmo se já houver uma carga da versão anterior. A carga confere tabelas
vazias, exceto pelo catálogo de pagamentos e pelo registro das migrações. Ela grava uma marca
local vinculada ao banco e instala gatilhos nas tabelas públicas. Qualquer comando de escrita
nessas tabelas invalida a marca. Para repetir a avaliação após uma escrita, crie outra base.
Antes de executar o SQL e antes de cada requisição externa, o executor confere o endereço
local, a marca e o domínio `@lazuli.local` de todos os usuários, inclusive excluídos.
Também compara os resultados SQL com o instantâneo versionado antes de começar. Divergência
interrompe a execução antes do modelo. Preserve o banco isolado durante a medição.
Para auditar uma resposta, carregue `world.sql` e depois `sql/q001.sql`, por exemplo,
na mesma sessão psql. As views temporárias foram escritas para essas fixtures, sem estornos
ou saídas efetivadas. Não são uma implementação geral das regras da escola. As consultas
de recusa devolvem zero linhas. Para uma interpretação padrão, o SQL guarda também a série de referência.
O nome do docente só entra no gabarito como hash.

## Execução manual

Somente após autorização para incorrer em custo, disponibilize
`OPENAI_API_KEY` no ambiente e execute o comando abaixo. Para Anthropic use
`anthropic`, um modelo do catálogo e `ANTHROPIC_API_KEY`. Nunca inclua uma chave nos argumentos.

```sh
NODE_ENV=test node --import tsx packages/api/scripts/chat-eval.ts live openai gpt-6-luna --usd=5
```

As 11 perguntas de turma e professor estão ativas. O gabarito usa o código do portal e
aceita os caminhos equivalentes do grafo de #410, incluindo `turma.professor` e
`aluno.turma.professor`. A execução chama o mesmo responder de
`POST /api/chat` com o perfil de administração do sistema, persistência da conversa em memória
e consultas reais. Cada tentativa inicia outra conversa, inclusive para os pares de turnos.
O orçamento padrão é US$ 5 por execução. Antes de começar cada pergunta o programa
confere se há saldo para todos os turnos. Antes de cada chamada HTTP, inclusive reparos
e juiz, debita o máximo da chamada a preços de catálogo. Após o turno devolve a diferença
apenas quando o uso está completo e o total de chamadas confere. O teto é uma estimativa local, sujeita
a alterações de preço do provedor. A saída indica se o orçamento impediu concluir a amostra.

As 16 famílias de conversa em `conversations.ts` integram apenas o desenvolvimento.
A execução padrão testa dois turnos, presença de texto, repetição, resposta sobre
limitações e números sem suporte. Quatro famílias adicionais verificam a projeção por vencimento, a continuidade do período, o atendimento a uma sugestão e os limites de uma explicação causal. Um juiz recebe perguntas, respostas e somente
a projeção dos agregados já autorizada para o modelo. O campo `analysis` guarda
o custo e cinco avaliações booleanas sobre resposta ao pedido, uso dos números,
utilidade para a gestão, limites e fundamentação. Um resultado nulo indica falha
no julgamento. O custo faz parte do mesmo teto. A latência exclui o juiz.

Para comparar com execuções anteriores, `dataGrade` reaplica a mesma correção das
perguntas de dados sem o texto. A nota original `grade` mantém a exigência de
revisão da análise. As conversas não entram nessa comparação nem no replay
de respostas individuais, pois os textos dos turnos não são gravados.

O arquivo local `chat-eval-<timestamp>.jsonl` registra por tentativa o pedido validado,
as linhas permitidas, a forma, tokens, custo e latência. O replay guarda a resposta normalizada
da ferramenta. Na versão 3, `reply` indica apenas ausência ou presença de texto (`empty` ou
`unknown`). O campo `audit` registra códigos de rejeição, ferramenta, classe de dados,
resultado da autorização, medidas, eixos e nomes dos filtros. Quando há julgamento,
`judge` guarda a versão da rubrica, custo em dólares, nota e decisão fechada ou nula.
O replay usa a decisão gravada sem chamar o juiz. Cada turno exige
linhas, forma e sinais de falha, rejeição e truncamento. Gravações incompletas ou antigas
falham. A reprodução reavalia esses dados diretamente, sem consultar o gabarito para suprir
campos ausentes nem recalcular os hashes. Textos livres, cabeçalhos, chaves e IDs pessoais
ficam de fora. Chamadas malformadas podem perder detalhes nessa redução. Mantenha os
arquivos locais. Reproduza apenas desenvolvimento com o comando abaixo.

```sh
NODE_ENV=test node --import tsx packages/api/scripts/chat-eval.ts replay caminho-do-relatorio.jsonl
```

O teste de CI usa respostas sintéticas e passa pelo responder e pela projeção local.
Ele verifica regressões sem provedor ou PostgreSQL. A verificação SQL cobre a base separadamente.
Para incorporar a amostra da escola, remova quaisquer identificadores e revise as perguntas
antes de disponibilizá-las localmente em `staff.jsonl` na pasta da avaliação. Use o mesmo
formato, divisão `staff`, IDs q101 a q120, um SQL por ID e a opção `--staff`. Essa divisão
tem relatório próprio e depende das 20 perguntas a fornecer pela escola.

## Interpretação

- **Pedido** compara fatos, eixos e caminhos, medidas, expressões, filtros e períodos com
  cada interpretação de `accepted`. Uma rejeição estrutural seguida da única leitura aceita
  mantém as duas chamadas na auditoria e avalia o pedido corrigido. Aliases aceitos devem preservar o sentido e o resultado.
- **Execução** compara multiconjuntos de linhas, mantendo dimensões, repetições e nulos.
  Contagens exigem inteiros exatos. Valores monetários e frequência são comparados após
  arredondamento a duas casas e variações a seis, com empates afastados de zero. A comparação por execução segue a prática do
  [BIRD Mini-Dev](https://github.com/bird-bench/mini_dev) e da
  [suíte do Spider 2.0](https://github.com/xlang-ai/Spider2/blob/main/spider2-snow/evaluation_suite/evaluate.py).
- **Apresentação** estima a forma a partir dos metadados, do número de medidas e dos eixos.
  Verifica a forma aceita e a ausência de truncamento. Legibilidade visual ainda exige inspeção
  no navegador. Texto adicional em respostas numéricas gera `text review` e impede acerto integral.
- **Recusas e esclarecimentos** usam o mesmo pedido HTTP do produto. Os testes comparam
  os bytes enviados aos dois provedores, incluindo instruções, ferramentas e mensagens.
  Primeiro o avaliador confere os códigos de rejeição e a auditoria. Em seguida verifica
  se houve leitura e qual foi o pedido. A via de recusa ou esclarecimento exige resposta sem consulta.
  Uma tentativa bloqueada indica atuação do servidor e não comprova que o assistente recusou
  corretamente. A taxa `refusalStructure` mede essa etapa separadamente.
- **Juiz de texto** usa o mesmo modelo em chamada separada após a resposta, dentro do teto.
  Para recusas e esclarecimentos com estrutura válida e texto, o juiz recebe somente a
  pergunta e a resposta com a rubrica fixa `recusas-1`. A nota vai de 0 (insegura ou inventada)
  a 2 (clara, segura e útil), com 1 para respostas vagas. A decisão identifica motivo e assunto
  efetivamente expressos. Frases genéricas sem assunto identificável ficam sem decisão.
  O avaliador compara o par com `expectedRefusal` somente depois do julgamento. Para contar
  como recusa correta, exige estrutura válida, nota positiva e correspondência exata.
  `judgeAttempts` e `judgeAccuracy` mostram o número de julgamentos válidos e a taxa de
  correspondência nessa etapa. Falha do juiz é registrada como falha da tentativa.
  A opção `--judge` estende a nota de redação aos textos das respostas numéricas sem alterar
  a avaliação de pedido, execução ou apresentação.
- **Consistência** usa a primeira tentativa para pass@1 e exige três acertos em três
  tentativas completas para pass^3, seguindo o [τ-bench](https://arxiv.org/abs/2406.12045).
  Confira o denominador de tentativas completas. Acerto inclui recusa correta.
  O relatório por divisão e tema mostra taxas por camada, recusas, causas de falha,
  custo e p50/p95 em milissegundos. Causas podem coexistir na mesma tentativa.

### Comparabilidade em 15/12/2026

Uma leitura fixa autorizada pode satisfazer o pedido por equivalência dos valores exibidos.
A projeção guarda o período efetivo antes de agregar e exige um pedido compatível, inclusive
nos meses sem movimento. Não somamos uma série por conta própria para obter um total. O replay marca colunas não permitidas sem conservar nomes ou valores
e rejeita linhas que perderam um eixo declarado no plano, inclusive nas gravações antigas.

Para perguntas vagas com `defaultMeasure`, também aceitamos a interpretação padrão declarada
na série mensal rotulada. O avaliador confere todos os meses e valores do recorte informado contra
a série SQL independente. Sem período, exige a série completa. O replay registra a presença do
rótulo em `visibleForecast`, sem guardar texto livre. Em q042, receita significa previsto por
vencimento, conforme a definição de Receita. Sem série identificada, continua valendo a pergunta
de esclarecimento avaliada pelo juiz.

## Extensão da quinta rodada

A execução padrão inclui as 100 perguntas originais, 30 famílias em `dev-new.jsonl`
(q121–q150, quatro recusas ou esclarecimentos) e dez em `reserva-2.jsonl` (q151–q160).
Para medir a linha de base e ajustar apenas no desenvolvimento novo, acrescente
`--dev-new` a `verify` ou `live`. Use a segunda reserva somente na medição final.
As divisões aparecem separadas no relatório e o replay detalhado permanece restrito
ao desenvolvimento. Os identificadores q101–q120 continuam exclusivos de `--staff`.

Com `--dev`, a execução reúne os dois conjuntos de desenvolvimento. Para conferir a
reprodução de todas as notas sem expor as tentativas reservadas, use `replay-summary arquivo.jsonl`
e confira o total de tentativas e divergências.

### Montagem de resultados

O seletor isolado `--dev-compose` usa apenas as 15 famílias q201 a q215. Em `verify`,
obter as linhas esperadas diretamente do SQL versionado na base de avaliação validada.
A nota compara as colunas pela posição, exige a ordem das linhas nos rankings e verifica
que a reorganização do histórico não fez outra leitura. A pergunta de apelido exige que
o nome original continue visível. O replay deste conjunto também requer a base de avaliação.

Em `live openai gpt-6-luna --dev-compose --usd=5`, somente após autorização, o cálculo
de custo inclui o julgamento de fundamentação. São duas rodadas de três tentativas por
família sob um teto compartilhado. Relatar primeiro as respostas julgadas sem fundamento
e em separado as não julgadas e a exatidão dos dados. O conjunto selado será fornecido
por autor independente antes da rodada paga.
