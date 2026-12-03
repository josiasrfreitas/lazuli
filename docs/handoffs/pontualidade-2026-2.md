# Pontualidade por contrato · passagem para o ChatGPT Work

Conclua o [PR #328](https://github.com/josiasrfreitas/lazuli/pull/328) para que a escola possa escolher o desconto por pontualidade ao criar um contrato. A branch temporária `handoff/pontualidade-2026-2` contém a correção e este documento em commits separados. Faça o trabalho no ambiente do Work. Mantenha a EC2 `orca-lazuli-adhoc` e a carga de alunos pausadas nesta etapa.

## Retomar o PR

O PR usa a branch `feat/pontualidade-por-contrato`. Na passagem, ela estava em `a0de0ef8`. A correção está em `f1538630`. Em um checkout limpo, os comandos abaixo levam apenas a correção para o PR existente. Se ela já tiver sido aplicada, siga para a verificação.

```sh
git fetch origin feat/pontualidade-por-contrato handoff/pontualidade-2026-2
git switch feat/pontualidade-por-contrato
git pull --ff-only origin feat/pontualidade-por-contrato
git cherry-pick f1538630
git push origin HEAD:feat/pontualidade-por-contrato
```

O cadastro usa o percentual da escola quando o campo fica vazio. Aceita um percentual individual, inclusive zero e até quatro casas decimais. Contratos com bolsa de mensalidade continuam com pontualidade zero. O banco já tem os campos. Na última conferência, produção rodava `c78b64ba`, que recusava um desconto diferente do padrão.

## O que verificar antes de publicar

- **Parcelas.** No formulário, use 12 meses a R$ 250, 6 parcelas e 12% de desconto. A prévia deve mostrar 6 × R$ 500 de valor cheio e 6 × R$ 440 até o vencimento. Com 0%, cada parcela em dia deve voltar a R$ 500. Limpar o campo deve restaurar o percentual da escola. Conferir também em tela estreita.
- **Correção e testes.** A revisão do PR encontrou uma prévia que aplicava o desconto sobre R$ 250 mesmo quando a parcela era R$ 500. O commit de correção usa o valor de cada parcela, impede a prévia com percentual inválido e trata os dois erros de lint do PR. Passaram os 16 testes de `apps/web/test/features/contract-payment-plan.unit.test.ts` e a checagem de formatação. O lint completo foi interrompido e a conferência final do parcelamento no navegador ficou pendente.
- **Publicação.** Confira o diff, execute os checks um de cada vez e acompanhe a CI da nova revisão. A CI anterior passou nos testes e no build, mas falhou no lint. Depois de integrar o PR, confira o resultado de `Deploy application` para `app-prod` e a revisão publicada antes de informar à escola que já pode usar a função.

## Contexto para a migração seguinte

Dos 309 alunos ativos, 294 têm os dados do contrato identificados. Para os outros 15, faltam 11 confirmações de mensalidade ou desconto, 3 de pagamento ou saldo e 1 do fim da bolsa. Na última consulta havia zero contratos em produção e a configuração financeira da escola estava vazia. Os valores dos testes são exemplos. Reconfira os ajustes e o total quando a carga for retomada. [Planilha de contratos](https://docs.google.com/spreadsheets/d/1sISOspxsDpPKzAckfC6gzNgMctFj0N_SBaQd2kyRuV8/edit) · [Resumo da migração](https://docs.google.com/spreadsheets/d/1sDi-Kk6QO3eVSEy7z6BoLTzWd2MMSZIjYXKGcLEFcXc/edit#gid=1379721261)

Criar um contrato pelo fluxo normal gera parcelas. Na carga, confira por aluno o valor cheio, o valor em dia, a vigência, o que foi pago e o que permanece a receber. Um aluno que pagou julho a novembro e deve dezembro deve terminar com apenas a parcela de dezembro em aberto. Os dados individuais ficam nas planilhas privadas.

## Apagar o handoff da origin

**Para encerrar a passagem**, confirme que a correção está na branch do PR ou em `main` e que ninguém está trabalhando na branch temporária. Apague a branch temporária e confira se a consulta volta vazia. O PR #328 usa outra branch.

```sh
git push origin --delete handoff/pontualidade-2026-2
git ls-remote --heads origin refs/heads/handoff/pontualidade-2026-2
```

**Para manter a branch e apagar apenas este documento**, faça a remoção em um commit e envie para a mesma branch.

```sh
git switch handoff/pontualidade-2026-2
git pull --ff-only origin handoff/pontualidade-2026-2
git rm -- docs/handoffs/pontualidade-2026-2.md
git commit -m "Remove handoff de pontualidade após a passagem"
git push origin HEAD:handoff/pontualidade-2026-2
```
