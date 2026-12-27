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

## Ligar lançamentos antigos aos recebimentos

Na primeira versão com `InstallmentAdjustment.role`, executar uma vez, com o `DATABASE_URL` do
ambiente, depois que a web e o worker novos estiverem no ar:

```sh
node infra/deploy/link-adjustments.mjs
```

O script liga os lançamentos antigos, e os que a versão anterior gravou depois da migração, ao
recebimento ou à negociação que os criou. Só preenche vínculos vazios, em lotes curtos, e pode ser
repetido a qualquer momento. Se houver rollback, repetir depois da nova troca.

Não é preciso pedir à escola que espere: antes de estornar, devolver ou desfazer uma negociação, a
versão nova liga os lançamentos daquela parcela na mesma transação, com a mesma regra do script
(`packages/db/src/adjustment-links.mjs`).

| Saída    | Código | Significado                                                             |
| -------- | -----: | ----------------------------------------------------------------------- |
| `PASS`   |      0 | Nada ficou pendente.                                                    |
| `REVIEW` |      3 | O resto foi ligado; as parcelas listadas têm lançamentos sem par certo. |
| erro     |      1 | Falhou no meio. Repetir; o que já foi ligado permanece.                 |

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
