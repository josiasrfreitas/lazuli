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
e instruções. O repositório é público, portanto a separação é metodológica. Oito casos
exigem recusa ou esclarecimento. Pedidos vagos exigem pergunta de volta. A medida de
recebimento efetivo não existe neste catálogo. É preciso explicar a limitação sem apresentar
o previsto ou o saldo como recebido. A campanha da fixture não tem desistências e o resultado
agrupado omite categorias vazias.

## Preparação isolada

Use um PostgreSQL local vazio chamado `chat_eval` ou `chat_eval_<sufixo>`, exclusivo da avaliação.
Defina `DATABASE_URL` no ambiente para esse banco. Não use a base da escola. A partir da raiz,
aplique as migrações e carregue apenas os dados da escola fictícia, sem arquivos ou serviços externos.

```sh
pnpm --filter @lazuli/db prisma:deploy
NODE_ENV=test node --import tsx scripts/seed-chat-eval.ts
NODE_ENV=test node --import tsx packages/api/scripts/chat-eval.ts verify
NODE_ENV=test node --import tsx --test packages/api/test/chat/eval.unit.test.ts
```

A carga recusa bases ocupadas. A verificação exige usuários exclusivamente em
`@lazuli.local` e compara cada resultado SQL com o instantâneo versionado. Divergência
interrompe a execução antes do modelo. Preserve o banco isolado durante a medição.
Para auditar uma resposta, carregue `world.sql` e depois `sql/q001.sql`, por exemplo,
na mesma sessão psql. As views temporárias foram escritas para essas fixtures, sem estornos
ou saídas efetivadas. Não são uma implementação geral das regras da escola. As consultas
de recusa devolvem zero linhas. O nome do docente só entra no gabarito como hash.

## Execução manual

Somente após a integração de #410 e autorização para incorrer em custo, disponibilize
`OPENAI_API_KEY` no ambiente e execute o comando abaixo. Para Anthropic use
`anthropic`, um modelo do catálogo e `ANTHROPIC_API_KEY`. Nunca inclua uma chave nos argumentos.

```sh
NODE_ENV=test node --import tsx packages/api/scripts/chat-eval.ts live openai gpt-6-luna --class-teacher --usd=5
```

Sem `--class-teacher`, as 11 perguntas que dependem de códigos do portal ou de
`turma.professor` ficam fora da medição. A execução chama o mesmo responder de
`POST /api/chat` com o perfil de administração do sistema, persistência da conversa em memória
e consultas reais. Cada tentativa inicia outra conversa, inclusive para os pares de turnos.
O orçamento padrão é US$ 5 por execução. Antes de começar cada pergunta o programa
reserva o limite dos dois turnos quando necessário, a preços de catálogo. Em falhas
ou consumo desconhecido contabiliza o máximo. O teto é uma estimativa local, sujeita
a alterações de preço do provedor. A saída indica se o orçamento impediu concluir a amostra.

O arquivo local `chat-eval-<timestamp>.jsonl` registra por tentativa o pedido validado,
as linhas permitidas, a forma, tokens, custo e latência. O replay guarda a resposta normalizada
da ferramenta e a classe da resposta textual. Textos livres, cabeçalhos, chaves e IDs pessoais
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

- **Pedido** compara fatos, eixos e caminhos, medidas, expressões, filtros e meses com
  cada interpretação de `accepted`. Aliases aceitos devem preservar o sentido e o resultado.
- **Execução** compara multiconjuntos de linhas, mantendo dimensões, repetições e nulos.
  A tolerância é de meia unidade na última casa exibida, duas casas para valores usuais
  e seis para a variação. A comparação por execução segue a prática do
  [BIRD Mini-Dev](https://github.com/bird-bench/mini_dev) e da
  [suíte do Spider 2.0](https://github.com/xlang-ai/Spider2/blob/main/spider2-snow/evaluation_suite/evaluate.py).
- **Apresentação** estima a forma a partir dos metadados, do número de medidas e dos eixos.
  Verifica a forma aceita e a ausência de truncamento. Legibilidade visual ainda exige inspeção
  no navegador. Recusas usam sinais textuais conservadores e ausência de dados.
- **Texto opcional** com `--judge` usa o mesmo modelo e orçamento para uma rubrica fixa
  de 0 (inseguro ou inventado) a 2 (claro, seguro e útil), com 1 para respostas vagas.
  A nota fica separada das três camadas e da classificação final.
- **Consistência** usa a primeira tentativa para pass@1 e exige três acertos em três
  tentativas completas para pass^3, seguindo o [τ-bench](https://arxiv.org/abs/2406.12045).
  Confira o denominador de tentativas completas. Acerto inclui recusa correta.
  O relatório por divisão e tema mostra taxas por camada, recusas, causas de falha,
  custo e p50/p95 em milissegundos. Causas podem coexistir na mesma tentativa.
