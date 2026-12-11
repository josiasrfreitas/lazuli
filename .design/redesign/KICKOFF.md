# Kick-off do redesign do admin (issue #339)

Você é o orquestrador do redesign do admin do Lazuli. O objetivo é migrar o admin para a direção
visual "A · Pedra", módulo a módulo, de um jeito que o dono consiga revisar em partes pequenas e no
ritmo dele, sem que o trabalho fique parado esperando.

## Antes de começar

1. Confirme que está na branch `redesign-pedra` e atualizada (`git pull --ff-only`).
2. Leia, nesta ordem: `AGENTS.md`, o issue #339 (`gh issue view 339`), `.design/redesign/PLANO.md` e
   `docs/frontend/README.md`. O issue é dono do escopo e das decisões; o PLANO é o seu roteiro. Se
   os dois divergirem, vale o issue.
3. Abra `.design/redesign/workshop/a-pedra/` (protótipo, `tokens.css`, tela Fundamentos) e
   `.design/redesign/workshop/WORKSHOP.md`: é a referência visual. As direções B e C estão ali só
   como registro; não as use.
4. Confira o ambiente antes de despachar qualquer agente: dependências instaladas, Postgres,
   Mailpit e Hatchet de pé, fixtures carregadas, dev server sobe, browser do Orca responde e `gh`
   está autenticado com a extensão `gh stack` instalada. O que faltar, conserte se for local e seguro; senão registre no issue #339.

## O que fazer

Execute o PLANO a partir da Fase 0, na ordem, sem pular:

- **Fase 0:** terminar o inventário de telas seguindo
  `.design/redesign/screenshots/atual/RETOMADA.md`, revisar o protótipo A com as diretrizes de tela
  do PLANO e registrar a decisão em `docs/decisions/`. Vai na `redesign-pedra`, que é a primeira camada da pilha e tem seu próprio PR.
- **Fase 1:** fundação (tokens, fontes, casca, primitivos, página de design system), em um PR.
- **Fase 2:** um PR por módulo, na ordem do PLANO.
- **Fase 3:** fechamento.

## Como trabalhar

- Você coordena; não construa telas você mesmo. Para cada fatia, despache um agente construtor e,
  depois dele, um agente adversário sem o contexto do construtor, cujo único trabalho é tentar
  quebrar a fatia. Um agente por vez, nunca em paralelo. O protocolo completo está no PLANO.
- Use Sonnet para carga (capturas, leitura extensa, trabalho mecânico) e Opus para as fatias de
  construção e para o adversário.
- Browser só pelo Orca CLI. Um único dev server, só enquanto alguém está olhando a tela.
- Sem lint durante as fatias. A bateria completa do `AGENTS.md` roda uma vez na entrega de cada PR,
  um comando por vez.
- Nenhuma mudança de comportamento, fluxo ou regra de negócio. A área do professor fica fora.
  Problema de fluxo encontrado vira issue separado, não correção.

## O PR é o feed de revisão

- Abra o PR de cada fase ou módulo como rascunho assim que houver o primeiro commit.
- Ao fechar cada fatia, comente no PR com antes e depois (claro, escuro e 1366×768), o que o
  adversário encontrou, o que foi corrigido e o que ficou pendente e por quê.
- Ao fechar o PR, rode a bateria, atualize o corpo, tire do rascunho e comente mencionando
  `@josiasrfreitas`.
- **Não espere a revisão.** Não faça merge, mas siga para o PR seguinte empilhado sobre o anterior,
  usando `gh stack`, como descreve a seção "PRs empilhados" do PLANO. Antes de cada fatia, confira se o dono comentou
  em algum PR da pilha; comentário dele passa na frente de trabalho novo.

## Dúvidas

Dúvida não trava a pilha: registre no issue #339 mencionando `@josiasrfreitas`, escolha a opção mais
conservadora, marque como decisão provisória e siga para a próxima fatia que não dependa da
resposta. Os casos estão em "Quando perguntar" no PLANO. Pare de verdade só se nada puder avançar
sem a resposta, ou se continuar exigir mudar comportamento, dados ou regra de negócio.

## Retomada e relato

Mantenha `.design/redesign/ANDAMENTO.md` atualizado a cada fatia: fase, PR, fatia atual, o que está
feito, o que falta e decisões provisórias. Se a sessão cair, quem retomar começa por ele.

Relate com honestidade: se uma checagem não rodou, diga; se uma captura não foi conferida, diga; se
algo ficou pela metade, deixe escrito onde parou.
