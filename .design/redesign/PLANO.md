# Redesign do admin · plano de execução (issue #339)

Este arquivo é o roteiro que o agente orquestrador segue. O issue #339 é dono do escopo e das
decisões; se os dois divergirem, vale o issue e o orquestrador para e pergunta.

## O que já está decidido

- Direção **A · Pedra**. Referência visual: `workshop/a-pedra/` (protótipo, `tokens.css`, tela
  Fundamentos) e `workshop/WORKSHOP.md`. As direções B e C estão ali só como registro.
- Mudança global direta: tokens, fontes e casca trocam para o app inteiro no PR de fundação. O app
  ainda não está em produção.
- Área do professor (`data-area="teacher"`) fica fora. Nada em `area-teacher.css` muda.
- Sem mudança de comportamento, fluxo ou regra de negócio. Problema de fluxo encontrado vira issue.

## Diretrizes de tela (reprovam uma fatia se violadas)

1. Cabeçalho de página compacto. Sem saudação ou título grande com espaço em branco.
2. A página cabe no viewport em 1366×768 e 1440×900; rolam os contêineres internos (tabela, lista,
   painel), não o `body`. Exceção só onde o conteúdo é um documento longo, e registrada no PR.
3. Uma ação primária dominante por contexto.
4. Superfícies separadas por degrau de tom; fio só em tabela e campo; sombra só no que flutua.
5. Dourado só nas pendências de nível `critical` e `attention` de `apps/web/src/lib/pending-urgency.ts`
   (veio na linha, ponto no trilho). Nunca botão, nunca decoração. O número da pendência usa a cor
   do nível.
6. Enfeite só pontual e nunca em tela de operação (listas, fichas, formulários, agenda, financeiro).
7. Claro e escuro sempre. Texto 4,5:1, elementos de interface 3:1.

## Regras de trabalho

- Um agente por vez. Nunca em paralelo.
- Browser só pelo Orca CLI (`orca skills get orca-cli --reference references/browser.md`).
- Um único dev server, só enquanto alguém está olhando. `pnpm dev` exige o Caddy na porta 80; se
  falhar, usar o comando de `screenshots/atual/RETOMADA.md` (Next direto na 3000, com `--turbopack`).
- Sem lint durante a fatia. A bateria completa do `AGENTS.md` roda uma vez, na entrega de cada PR,
  um comando por vez.
- Ler `docs/frontend/README.md` antes de tocar em UI. Componente não passa de 650 linhas.
- Não editar migrations aplicadas, arquivos gerados nem identificadores de fixture.
- Capturas nunca enviam formulário nem confirmam ação que grave dados. A única exceção é o login
  por link mágico de docente descrito em `RETOMADA.md`.

## Sequência

### Fase 0 · Preparação (branch `redesign-pedra`, primeira camada da pilha)

1. **Terminar o inventário.** Seguir `screenshots/atual/RETOMADA.md` na ordem, incluindo o que está
   marcado para refazer. Entregar `index.html` (galeria por pastas) e `RELATORIO.md` com a lista de
   telas por padrão (tabela, ficha, dashboard, formulário, agenda) e, por módulo, todos os subcasos:
   abas, modais, wizards, popovers, estados vazios, de erro e de carregamento.
2. **Revisar o protótipo A** com as diretrizes 1, 2 e 5: cabeçalho compacto, Início e Ficha cabendo
   em 1366×768 sem rolagem de página, dourado seguindo os níveis. Recapturar e atualizar Fundamentos.
3. **Decisão registrada.** Novo registro em `docs/decisions/` (próximo número livre): troca da direção
   visual do admin e webfont auto-hospedada via `next/font`.

### Fase 1 · Fundação (PR 1)

Fatias, nesta ordem:

1. Tokens em `packages/ui/src/styles/tokens/` (cor, tipografia, escala, efeitos), claro e escuro,
   mantendo os nomes de papel. Fontes Newsreader e Hanken Grotesk via `next/font`.
2. Casca: trilho estreito agrupado por área que abre por cima do conteúdo (comportamento atual,
   sem estreitar a página; pedido do dono em 2026-12-11), barra de topo, moldura de página com altura de
   viewport e contêiner interno rolável.
3. Primitivos de estrutura em `packages/ui`: cartão, moldura e cabeçalho do DataTable, barra de
   filtros, `DetailHeader`, `RecordTabs`, badge, botão, campo, diálogo, popover, toast.
4. Página de design system dentro do app, fora da navegação: fundamentos e componentes reais em
   seus estados, com link para o inventário. Storybook atualizado no mesmo passo.
5. `docs/frontend/README.md` e `semantic-colors.md` atualizados.

### Fase 2 · Módulos (um PR cada)

Ordem: Início → Pedagógico → Comercial → Financeiro → Administração → públicas e de conta.
As fatias de cada módulo saem do `RELATORIO.md` do inventário: uma por tela e uma por grupo de
subcasos (cada aba de ficha, cada modal ou wizard). Nenhum subcaso listado pode ficar sem dono.

### Fase 3 · Fechamento (PR final)

Remover tokens e estilos antigos sem uso, revisar Storybook, passada do adversário no app inteiro.

## Protocolo de uma fatia

1. **Construtor** recebe: a fatia, os subcasos do inventário, as diretrizes acima e o "antes".
   Olha a tela no browser antes de mudar; muda; olha de novo. Captura "depois" em claro e escuro,
   1440×900, e em 1366×768.
2. **Adversário** (outro agente, sem o contexto do construtor) recebe só a fatia, as diretrizes e o
   inventário, e tenta quebrar:
   - rolagem de página em 1366×768 e 1440×900 (`document.documentElement.scrollHeight > innerHeight`);
   - os dois temas, contraste medido;
   - nome e texto longos, tabela vazia, tabela cheia, carregamento, erro;
   - foco visível, ordem de Tab, Enter e Esc em diálogo;
   - todo modal, wizard e popover da fatia aberto e conferido;
   - largura estreita onde o admin a suporta;
   - subcaso do inventário que não foi tocado;
   - regressão de comportamento em relação ao "antes" (ver abaixo).
     Devolve uma lista de defeitos com captura. Não corrige.

   **Paridade de comportamento com a `main` é item obrigatório e vem primeiro** em todo briefing de
   adversário (pedido do dono em 2026-12-11, depois que a 1.2 trocou o trilho que abre por cima por
   uma coluna fixa). O redesign muda aparência, nunca comportamento. O adversário lê o código da
   `main` (`git show main:<arquivo>`) de tudo o que a fatia tocou e compara, medindo no browser
   quando der:
   - largura e altura úteis do conteúdo em 1024, 1366 e 1440 (o que empurra, o que sobrepõe);
   - o que abre, fecha, expande, rola ou some, e com qual gatilho (hover, foco, clique, tecla);
   - onde ficam as ações e os menus (posição e quantidade de cliques até elas);
   - ordem de Tab, atalhos, Esc, Enter;
   - o que aparece em cada largura (quebras de 640/1024/1280).
     Toda diferença que não seja só de cor, tipo, raio, fio, sombra ou espaçamento é defeito
     bloqueante, mesmo que o protótipo ou este plano a peçam: o protótipo é contrato visual, não de
     comportamento. Mudança de comportamento só com pedido explícito do dono.

3. **Construtor** corrige em lote. O adversário confere uma vez. Defeito que sobrar vai para o
   comentário da fatia como pendente, com motivo.
4. **Commit** da fatia na branch da camada. As capturas não entram nela: vão para a branch
   `screenshots/pr-<número do PR>` (padrão que o repo já usa), em `<fatia>/antes-claro.png`,
   `depois-claro.png`, `depois-escuro.png` e `depois-1366.png`. Essa branch nunca é rebaseada, então
   os links não quebram quando a pilha é rebaseada. Use um `git worktree` separado para ela, sem
   trocar a branch do workspace.
5. **Comentário no PR**: título da fatia, tabela antes/depois com as imagens (link permanente do
   commit da branch de capturas, com `?raw=true`), o que o adversário achou, o que foi corrigido, o
   que ficou pendente.

## Fechamento de um PR

1. Bateria do `AGENTS.md`, um comando por vez; `git diff --check`; leitura do diff completo.
2. Corpo do PR atualizado: fatias entregues, pendências, checagens que rodaram e as que não rodaram.
3. Comentário final mencionando `@josiasrfreitas` para revisar.
4. O orquestrador não faz merge. Ele também não espera: segue para o PR seguinte, empilhado.

## PRs empilhados

O dono revisa no ritmo dele; o trabalho não fica parado esperando. A pilha é gerida com a extensão
`gh stack` (`gh extension install github/gh-stack` se faltar; `gh stack <comando> --help` é a
referência).

- **Camadas, de baixo para cima, sobre `main`:** `redesign-pedra` (Fase 0) → `redesign/fundacao` →
  `redesign/inicio` → `redesign/pedagogico` → `redesign/comercial` → `redesign/financeiro` →
  `redesign/administracao` → `redesign/publicas` → `redesign/fechamento`. Não crie branch com o
  prefixo `redesign-pedra/`: o git não aceita, porque `redesign-pedra` já é uma branch.
- **Criar:** `gh stack init --base main redesign-pedra` adota a branch existente como primeira
  camada. Cada camada nova nasce com `gh stack add redesign/<camada>` a partir do topo.
- **Publicar:** `gh stack submit --auto` empurra as branches, cria os PRs que faltam como rascunho,
  acerta a base de cada um e liga a pilha no GitHub. Depois ajuste título e corpo com `gh pr edit`;
  o corpo diz em qual PR a camada se apoia.
- **Antes de começar uma fatia:** `gh stack view` e os comentários e reviews dos PRs abertos. Se o
  dono comentou, isso passa na frente: `gh stack checkout` na camada comentada, corrija com um
  commit novo, responda ao comentário, e propague para cima com `gh stack rebase --upstack` seguido
  de `gh stack push`.
- **Quando uma camada de baixo for mesclada ou a `main` andar:** `gh stack sync`. Se houver conflito,
  ele restaura tudo; resolva com `gh stack rebase` e `--continue`.
- **Force-push:** só o que o `gh stack` faz (`--force-with-lease`). Nunca `git push --force` à mão e
  nunca reescreva commits de uma camada que o dono já comentou além do rebase da pilha.
- **Merge:** nunca. Nem `gh stack merge`, nem `gh pr merge`.
- Se `gh stack` falhar por falta de suporte no repositório ou por erro que você não consiga resolver,
  não improvise em silêncio: mantenha a mesma ordem de camadas com a base de cada PR apontada à mão
  (`gh pr create --base <camada de baixo>`) e registre no issue #339 que a pilha está manual.
- Se uma camada de baixo for reprovada de forma que invalide o que está em cima, pare a pilha nesse
  ponto, registre no issue #339 e refaça a partir dali.

## Quando perguntar

Dúvida não trava a pilha. Registre a pergunta em um comentário no issue #339 mencionando
`@josiasrfreitas`, escolha a opção mais conservadora, marque a fatia como "decisão provisória" no
comentário do PR e siga para a próxima fatia que não dependa da resposta. Pergunte quando:

- uma diretriz for impossível de cumprir numa tela sem mudar fluxo;
- um primitivo precisar de API nova que afete módulos já entregues;
- o inventário e o código divergirem sobre o que existe;
- houver conflito entre este plano, o issue e um registro em `docs/decisions/`.

Pare de verdade só se não houver nenhuma fatia que possa avançar sem a resposta, ou se continuar
exigir mudança de comportamento, de dados ou de regra de negócio.
