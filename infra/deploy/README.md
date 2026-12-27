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

1. Publicar a versão com [`deploy.mjs`](gcp/README.md#publicação-e-validação) e conferir a web.
2. Fazer um backup sob demanda do banco.
3. Ligar os lançamentos: `node infra/deploy/gcp/run-script.mjs prod link-adjustments`
4. Simular as matrículas: `node infra/deploy/gcp/run-script.mjs prod create-registrations`
5. Conferir as contagens e a lista de revisão. Gravar com o mesmo comando e `--write`, guardando o
   número da rodada (`run`) impresso no início.
6. Para voltar atrás: `create-registrations --undo <rodada>` simula, e com `--write` desfaz.

Os dois dão a mesma resposta: `PASS` (código 0), `REVIEW` (código 3, há casos para uma pessoa) ou
erro (código 1). A saída traz só contagens, motivos e identificadores.

### Matrículas dos alunos que já estão no sistema

`create-registrations.mjs` cria uma matrícula por contrato, com o id do contrato, e uma para cada
turma sem contrato, com o id da entrada na turma. Usa a mesma regra de datas da página do aluno, que
por isso mostra o mesmo antes e depois. Cada aluno é uma transação curta. Se alguém estiver usando o
aluno, o script cede e ele sai como `IN_USE`. Repetir o comando cria só o que falta.

A gravação é a mesma função que a aplicação chama a cada mudança de contrato ou turma
(`packages/db/src/registrations.ts`). Por isso, o script só deve rodar depois de publicar a versão
que tem essa função. Desfazer também só serve enquanto essa versão não está em uso: a próxima
mudança em um aluno recria as matrículas dele. O risco aberto em uma proposta da Formação passa para
a matrícula, e uma matrícula com risco não é desfeita.

| Motivo em `REVIEW`           | O que aconteceu                                                           |
| ---------------------------- | ------------------------------------------------------------------------- |
| `SIMULTANEOUS_CONTRACTS`     | Dois contratos ao mesmo tempo: a turma pode ser de qualquer um.           |
| `CONTRACT_WITHOUT_DATES`     | O aluno tem contrato sem início ou fim, que pode ser o da turma.          |
| `REGISTRATION_WITHOUT_CLASS` | Há uma matrícula feita à mão, sem datas completas, que pode ser a turma.  |
| `REGISTRATION_WAITING`       | Há mais de uma matrícula sem contrato que pode ser a daquele contrato.    |
| `REGISTRATION_DELETED`       | A matrícula daquele contrato ou turma foi excluída por alguém.            |
| `DATES_REVERSED`             | A saída da turma é anterior à entrada.                                    |
| `IN_USE`                     | O aluno estava sendo alterado. Repetir o comando.                         |
| `CHANGED_AFTERWARDS`         | Ao desfazer: alguém mudou a matrícula depois, e ela fica.                 |
| `USED_BY_A_CHANGED_ONE`      | Ao desfazer: uma matrícula que ficou renova esta ou divide turma com ela. |

Enquanto o caso não é resolvido, a página do aluno continua como estava.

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
de pagamento não informada e o desconto fixo. A versão antiga falha ao ler uma linha com um desses
valores.

1. Pausar as gravações e fazer o backup do banco.
2. Tirar do ar a web e o worker antigos antes de liberar a versão nova.
3. Depois da primeira gravação pela página do aluno, voltar para a versão antiga exige restaurar o
   backup. O que foi gravado depois dele se perde e precisa ser lançado de novo.
