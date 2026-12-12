# Fase 2 · passada mecânica da Pedra (adianto, sem browser)

Você adianta um módulo da Fase 2 do redesign do admin do Lazuli (issue #339, direção "A · Pedra").
**Prazo rígido: 10 minutos.** Ao fim do prazo, pare onde estiver e entregue o que tem.

Outros agentes trabalham ao mesmo tempo, no mesmo worktree, em outras pastas. Por isso:

- Edite **só** arquivos `*.module.css` das pastas que o seu pedido lista, e o seu arquivo de notas.
- **Não** edite `.tsx`/`.ts`, `packages/ui`, tokens, testes nem outras pastas.
- **Não** rode `tsc`, testes, lint, build nem `pnpm install` (a máquina já teve falta de RAM).
  A única checagem é `pnpm exec oxfmt --check <arquivos tocados>`.
- **Não** use o browser nem o Orca. **Não** faça commit, stash nem troque de branch.
- **Não** inicie nem mate processos.

## Leia antes (rápido)

- `docs/frontend/README.md`, seção "Visual direction: Pedra": regras, "Behavior parity" e
  "Mechanisms a module must know".
- O bloco de `--focus-gap` em `apps/web/src/features/admin-home/home-summary.module.css` e em
  `home-pending.module.css`: é o modelo de como um cartão de CSS module declara a folga do foco.

## O que mudar (só o que não mexe em geometria)

1. **Cartão pintado à mão.** Regra que pinta um cartão com `background: var(--card)` e
   `border: 1px solid var(--border)` (ou `--border-subtle`/`--border-strong`): a borda passa a
   `transparent`, **com a mesma largura**, para nada se mexer. Cartão é degrau de tom, sem fio.
2. **Folga do foco.** Se o cartão tem controle focável dentro, declare `--focus-gap: var(--card)` e
   repita as duas sombras de foco, como no modelo.
3. **Sombra.** `box-shadow` em superfície que não flutua sai. Sombra fica só em diálogo, sheet,
   popover, tooltip, menu e toast.

## O que NÃO mudar

- Tamanho, espaçamento, raio, layout, `overflow`, `max-height`, `position`, breakpoints, animação.
- Fio de **tabela**, de **campo** (input, select, textarea) e de **grupo de controles**
  (stepper, segmentado): fica.
- Cartão **dentro** de diálogo, sheet ou popover: no claro ele tem o mesmo tom da superfície
  elevada, então o fio fica.
- Cartão clicável que muda a borda no hover: a borda em repouso vira transparente, a do hover fica.
- Separador entre linhas de uma lista (`border-top`/`border-bottom` de linha): fica.
- Borda que carrega significado (estado de erro, seleção, status): fica.
- **Área do professor.** Se o componente dono do CSS também é usado nas rotas do professor
  (`apps/web/src/app/(teacher)` ou `features/teacher-workspace`), **não mude**: anote.
- Cores de hover, seleção, gráfico e legenda: **não mude**, só anote os candidatos.
- Dourado (`--attention`): nunca.

Na dúvida sobre uma regra, não mude e anote.

## Arquivo de notas (obrigatório)

Escreva `.design/redesign/fase2/<slug do pedido>.md`, em português, curto, com:

1. **Mudado:** arquivo:linha e o que mudou (uma linha cada).
2. **Não mudado, com motivo:** arquivo:linha.
3. **Candidatos para a fatia com browser:** hover e seleção fora dos tokens de linha, cor fixa
   (hex), cor chamada pelo nome em legenda ou rótulo, sombra duvidosa.
4. **Código morto provável:** arquivo sem nenhum import (mostre o grep; confira imports com
   sufixo `.js` e os testes). Não apague.
5. **Mapa do módulo:** rotas, componentes principais (com número de linhas se passar de 500), e
   uma proposta de fatias, uma por tela e uma por grupo de subcasos de
   `.design/redesign/screenshots/atual/RELATORIO.md` (seções 2.2 a 2.6).
6. **Riscos de paridade:** o que rola, o que é sticky, o que tem `max-height`, o que muda por
   largura.

## Resposta final (bem curta)

Quantas regras mudou, em quantos arquivos, o resultado do `oxfmt --check` e o caminho das notas.
