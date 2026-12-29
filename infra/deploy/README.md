# Entrega pelo Cloud Run

A [CI](../../.github/workflows/ci.yml) valida a aplicação e a infraestrutura como código.
Os testes de compatibilidade S3 usam um emulador local. O [teste de imagem](../../.github/workflows/gcp-image-check.yml)
compila Linux amd64 e testa a web, o worker simulado, a proteção do Job de migração
e as transferências HTTP/2 com valores sintéticos.

## Publicar e implantar

1. Conferir o SHA aprovado na CI de `main`. Executar o workflow
   [Build GCP image](../../.github/workflows/gcp-build.yml) para o ambiente desejado.
   A autenticação do job usa a identidade federada e o ambiente GitHub correspondente.
2. Conferir o digest publicado no resumo da execução e no Artifact Registry. A publicação
   da imagem termina aqui. A implantação exige uma operação separada.
3. Seguir o [procedimento GCP](gcp/README.md) e conferir o preview das [stacks Pulumi](../gcp/README.md).
   O Job de migração precisa terminar com sucesso antes de atualizar a web e o worker.
   Validar o ambiente e as filas antes de liberar tráfego.

## Encerramento da origem

Os workflows e a ação de preparação da AWS foram retirados. O código de operação
manual da origem e as ferramentas de cópia servem à transição. Antes de o proprietário
desligar a AWS, concluir os [critérios de validação e recuperação](../../docs/work-items/migracao-aws-google-cloud.md).
Preservar os ambientes GitHub usados pelo GCP. A retirada de acessos antigos é uma
operação administrativa separada. Depois do corte definitivo, recuperar a aplicação
com digests aprovados e backups testados no Google Cloud.

## Publicação do financeiro por matrícula

Os dois scripts abaixo completam dados gravados por versões anteriores. Eles rodam no Job de
migração já existente, com a mesma imagem, identidade e usuário owner, trocando apenas os argumentos
daquela execução. Não pedem mudança de infraestrutura. Detalhes em
[scripts de dados](gcp/README.md#scripts-de-dados-de-uma-publicação).

> **Um só operador, um comando por vez.** Esperar cada comando terminar antes do próximo, inclusive
> Pulumi. Os scripts recusam começar com outra execução do Job em andamento, mas não impedem duas
> chamadas ao mesmo tempo.

Ordem em produção, na [VM](gcp/README.md#vm-de-produção-atrás-do-balanceador). A escola fica avisada
para não usar o sistema até o último passo:

1. Anotar o digest que está no ar, para poder voltar:

   ```sh
   zone=$(pulumi -C infra/gcp stack output productionVmZone --stack prod)
   image_anterior=$(gcloud compute ssh lazuli-prod-vm --zone "$zone" \
     --project united-bebop-515312-q5 --tunnel-through-iap \
     --command 'sudo -n jq -er .image /opt/lazuli/config.json')
   echo "$image_anterior"
   ```

   Conferir que saiu uma referência completa, com `@sha256:`, e guardar também fora do terminal.

2. Conferir que não há tarefa em andamento no Hatchet e desligar a web e o worker na VM, com
   `sudo systemctl disable --now lazuli.service lazuli-web@2.service lazuli-web@3.service`. O worker
   tem até 340 segundos para terminar. Só seguir com os serviços `inactive`, nenhum contêiner e nenhum
   worker conectado.
3. Fazer um backup sob demanda e provar que ele serve. **Nunca restaurar por cima da instância**, que
   também guarda o banco de staging. Usar a
   [recuperação independente](../migration/postgres/README.md#recuperação-independente-no-google-cloud),
   sem apagar a cópia antes de a publicação ser dada por certa.
4. Migrar: `node infra/deploy/gcp/deploy.mjs prod "$image" --migration-only`
5. Ligar a web nova, sem worker: `node infra/deploy/gcp/deploy-vm.mjs "$image"`
6. Ligar os lançamentos: `node infra/deploy/gcp/run-script.mjs prod link-adjustments`
7. Simular as matrículas: `node infra/deploy/gcp/run-script.mjs prod create-registrations`
8. Conferir a simulação e a lista de revisão. A gravação é o mesmo comando com `--write` e **só pode
   rodar em produção com autorização do dono para aquela publicação**. Guardar o número da rodada
   (`run`), impresso na primeira linha. Repetir a simulação, que deve mostrar zero mudanças.
9. Conferir, sem gravar, alguns alunos na página do financeiro, a Central e a Formação. Voltar sem
   perda só é possível até a primeira gravação de uma pessoa na versão nova.
10. Ligar o worker novo: `node infra/deploy/gcp/deploy-vm.mjs "$image" --worker-after-drain`. Só então
    liberar o uso. O worker antigo nunca fica ligado com a web nova.

O `run-script.mjs` imprime a imagem e a execução iniciada. Conferir as duas com a publicação.

**Para voltar**, com o digest do passo 1 em `image_anterior`. Em outro terminal, definir a
variável de novo com o valor guardado:

```sh
node infra/deploy/gcp/deploy-vm.mjs "$image_anterior" --rollback
```

- **A volta não desfaz a migração nem o que os scripts gravaram.** Para desfazer as matrículas, usar
  `--undo` enquanto a versão nova está no ar, antes da volta. Para voltar o schema, só copiando de
  volta o banco provado no passo 3.
- Se a web nova ainda não foi ligada, religar a anterior na VM com
  `sudo systemctl enable --now lazuli.service lazuli-web@N.service`, com o final do endereço em
  `/opt/lazuli-direct/upstream` no lugar de `N`. O `--rollback` aponta para a publicação anterior.
- A volta não confere o Job. Antes dela, confirmar que nenhuma execução está em andamento.
- **A volta deixa o worker desligado.** Para religar na versão anterior, confirmar que ela funciona com
  o schema atual e que nenhum outro worker está conectado no Hatchet, e então rodar:

  ```sh
  node infra/deploy/gcp/deploy.mjs prod "$image_anterior" --migration-only
  node infra/deploy/gcp/deploy-vm.mjs "$image_anterior" --worker-after-drain
  ```

  O primeiro comando volta a imagem do Job e registra uma migração dela, que o segundo exige. Ele não
  volta o schema.

Em staging, o `deploy.mjs` sem opção migra e troca a web e o worker do Cloud Run. Depois valem os
passos 6 a 9 com `staging`.

Os dois scripts dão a mesma resposta: `PASS` (código 0), `REVIEW` (código 3, há casos para uma
pessoa) ou erro (código 1). A saída traz só contagens, motivos e identificadores.

### Matrículas dos alunos que já estão no sistema

`create-registrations.mjs` cria uma matrícula por contrato, com o id do contrato, e uma para cada
turma sem contrato, com o id da entrada na turma. Usa a mesma função que o sistema chama ao gravar um
contrato ou uma turma, então a página do aluno mostra o mesmo antes e depois. Cada aluno é uma
transação curta. Se alguém estiver usando o aluno, o script cede e ele sai como `IN_USE`. Repetir o
comando grava só o que falta.

A simulação lista cada mudança em uma linha `would …`, com o aluno, e a gravação soma as mesmas. Além
de criar e ligar, o script corrige o que ficou para trás em matrículas automáticas: põe o contrato na
matrícula que já existia, limpa as datas dela, que passam a vir do contrato, refaz ligações e leva o
risco de saída da proposta para a matrícula. O que uma pessoa combinou ou ligou à mão não muda.

`--undo <rodada>` simula e, com `--write`, devolve cada aluno ao que era antes daquela rodada,
inclusive datas, ligações e riscos. É tudo ou nada por aluno: se algo que a rodada deixou mudou
depois, por uma pessoa, pelo sistema ou por outra rodada, o aluno fica como está e sai como
`CHANGED_AFTERWARDS`. Com mais de uma rodada, desfazer da última para a primeira. Os valores de antes
ficam em linhas ocultas de `ActivityEvent`, com a chave `registrations-backfill:<rodada>:<aluno>`. Não
apagar essas linhas até a publicação ser dada por certa.

| Motivo em `REVIEW`           | O que aconteceu                                                                                           |
| ---------------------------- | --------------------------------------------------------------------------------------------------------- |
| `SIMULTANEOUS_CONTRACTS`     | Dois contratos dividem mais de um dia: a turma pode ser de qualquer um.                                   |
| `CONTRACT_WITHOUT_DATES`     | O aluno tem contrato sem início ou fim, que pode ser o da turma.                                          |
| `CONTRACT_DATES_REVERSED`    | O contrato termina antes de começar.                                                                      |
| `REGISTRATION_WAITING`       | Há matrícula combinada à mão no mesmo período, com outras datas. Uma pessoa decide se é a deste contrato. |
| `REGISTRATION_WITHOUT_CLASS` | Já há uma matrícula sem turma nem contrato no mesmo período.                                              |
| `REGISTRATION_DELETED`       | A matrícula daquele contrato ou turma foi excluída por alguém.                                            |
| `DATES_REVERSED`             | A saída da turma é anterior à entrada.                                                                    |
| `IN_USE`                     | O aluno estava sendo alterado. Repetir o comando.                                                         |
| `CHANGED_AFTERWARDS`         | Ao desfazer: o aluno mudou depois da rodada e fica como está.                                             |

Enquanto o caso não é resolvido, a página do aluno mostra a pendência com o mesmo motivo.

### Lançamentos antigos e recebimentos

O script liga os lançamentos antigos, e os que a versão anterior gravou depois da migração, ao
recebimento ou à negociação que os criou. Só preenche vínculos vazios, em lotes curtos, e pode ser
repetido a qualquer momento. Se houver rollback, repetir depois da nova troca.

Não é preciso pedir à escola que espere: antes de estornar, devolver ou desfazer uma negociação, a
versão nova liga os lançamentos daquela parcela na mesma transação, com a mesma regra do script
(`packages/db/src/adjustment-links.mjs`).

Em `REVIEW`, `tied` indica mais de um recebimento ou negociação possível, com o mesmo horário, e
`without a source` indica que nenhum foi encontrado. A saída traz só contagens e o identificador da
parcela. Repetir o script não resolve essas pendências: elas ficam como foram gravadas, à espera de
conferência. Nessas parcelas o estorno continua funcionando. Se dois recebimentos podem ter criado
uma multa, juros informados ou um perdão, o valor permanece até que os dois sejam estornados; sem
nenhum candidato, permanece sempre. Desfazer uma negociação ambígua é recusado, sem alterar nada.

## Primeira versão com venda de livro sem contrato

Na versão com a migração `20261226190000_book_without_contract`, pausar as gravações do financeiro e
não vender livro sem contrato antes de a web e o worker antigos saírem do ar. A versão antiga não
enxerga essas vendas e pode trocar o valor delas pelo editor de cobranças. Depois da primeira venda
desse tipo, não voltar para a versão antiga sem manter as gravações pausadas.

## Primeira versão que grava pela página do aluno

A migração `20261227000000_student_ledger_writes` acrescenta valores a listas do banco, como a forma
de pagamento não informada e o desconto fixo. A versão antiga lê essas linhas sem dar erro, mas pode
mostrar e cobrar valores errados: ela ignora o desconto fixo e os termos próprios de uma parcela, e
conta como válida uma negociação que foi desfeita.

1. Pausar as gravações e fazer o backup do banco.
2. Tirar do ar a web e o worker antigos antes de liberar a versão nova.
3. Depois da primeira gravação pela página do aluno, voltar para a versão antiga exige copiar de
   volta o banco do backup, nunca restaurar por cima da instância. O que foi gravado depois dele se perde e precisa ser lançado de novo.
