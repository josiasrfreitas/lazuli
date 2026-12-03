# Próximos deploys do Lazuli · Turmas e pontualidade

Josias vai detalhar mudanças na tela de Turmas. Esta frente pode começar em paralelo à conclusão da pontualidade. O Resumo da migração está sendo atualizado em outra sessão. A importação dos 294 contratos continua pausada.

## Ponto de partida em 3 de dezembro

- **Produção e `origin/main`** estavam em `c78b64ba`. Essa versão já inclui o PR #327, que reorganizou a ficha das turmas e evitou a criação de aulas retroativas. [Deploy verificado](https://github.com/josiasrfreitas/lazuli/actions/runs/47182682762/job/144526004092)
- **Pontualidade** está no [PR #328](https://github.com/josiasrfreitas/lazuli/pull/328). O PR ainda apontava para `a0de0ef8`. A correção da prévia e dos erros de lint está em `f1538630`, na branch temporária `handoff/pontualidade-2026-2`. As instruções para aplicar o commit e conferir as parcelas estão no [handoff da pontualidade](pontualidade-2026-2.md). O lint ficou com o colega. No teste funcional, 6 parcelas de R$ 500 com 12% de desconto devem aparecer como 6 × R$ 440 até o vencimento.
- **O PR #316 trata da visão docente do Super Admin.** Ele tem escopo próprio. [PR #316](https://github.com/josiasrfreitas/lazuli/pull/316)

## Trabalhar na tela de Turmas

Em um checkout limpo do ChatGPT Work, crie a branch a partir da versão atual de `origin/main`. Assim, o PR de Turmas pode seguir independentemente do #328. A EC2 `orca-lazuli-adhoc` pode permanecer desligada.

```sh
git fetch origin
git switch -c feat/turmas-ajustes-2026-2 origin/main
```

A [lista de turmas](../../apps/web/src/features/classes/classes-page.tsx) e a [ficha de uma turma](../../apps/web/src/features/classes/class-page.tsx) são pontos de entrada diferentes. A tela de formação tem sua própria [rota](<../../apps/web/src/app/(app)/turmas/formacao/page.tsx>). Use os ajustes que Josias especificar como critério de aceite. Siga o [guia de frontend](../frontend/README.md) para testar o fluxo alterado em desktop e tela estreita. Anote no PR o que foi conferido e o que ficou para o colega verificar.

## Conferir o que entrou em produção

O GitHub está configurado com `CD_TARGET_ENVIRONMENT=prod`. Depois da integração em `main`, a CI do push precisa passar. O workflow **Deploy application** então publica automaticamente. Se outro PR entrar enquanto a CI roda, o workflow pode pular a revisão anterior. Confira se a revisão efetivamente publicada contém os commits de integração dos PRs esperados. [Workflow de deploy](../../.github/workflows/deploy.yml)

```sh
gh run list --workflow ci.yml --branch main --event push --limit 5
gh run list --workflow deploy.yml --limit 5
gh api 'repos/josiasrfreitas/lazuli/deployments?environment=app-prod&per_page=3' \
  --jq '.[] | [.id, .sha, .created_at] | @tsv'
```

Pegue o ID da publicação de interesse e confira o estado e o link da execução. O estado esperado é `success`. Registre qual revisão entrou, quais PRs ela contém e o que foi verificado na tela.

```sh
gh api "repos/josiasrfreitas/lazuli/deployments/ID_DA_PUBLICACAO/statuses" \
  --jq '.[0] | [.state, .log_url] | @tsv'
```

## Limpar a origin

Este arquivo e o handoff da pontualidade compartilham a branch temporária. Depois de aproveitar o commit de código e concluir as duas passagens, remova a branch com `git push origin --delete handoff/pontualidade-2026-2`. Para manter a branch e remover só este arquivo, na própria branch execute `git rm docs/handoffs/deploys-turmas-2026-2.md`, faça o commit e envie com `git push origin HEAD:handoff/pontualidade-2026-2`.
