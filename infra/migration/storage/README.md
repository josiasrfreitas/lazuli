# Transferência privada de S3 para Cloud Storage

Execute da raiz com Node e dependências do workspace instaladas. Os SDKs vêm de
`packages/storage`. Use uma identidade temporária de migração com acesso restrito
aos buckets de um ambiente. Na AWS, conceda `s3:ListBucket`, `s3:GetObject` e
`s3:GetObjectTagging`. No GCP, use ADC com `storage.buckets.get`,
`storage.objects.list`, `storage.objects.get` e, apenas na cópia, `storage.objects.create`.
Não conceda remoção. Confira previamente as contas e os nomes físicos nos outputs
Pulumi. O destino exige acesso uniforme e bloqueio explícito do acesso público.

Exporte `GOOGLE_CLOUD_PROJECT` com o projeto de destino, `LAZULI_ENV` (`staging` ou `prod`),
`AWS_REGION=us-east-2`,
`GCS_LEGACY_BUCKETS` (nomes S3 separados por vírgula) e `GCS_BUCKET` (destino).
Todos os nomes devem começar com `lazuli-<ambiente>-`. Não carregue o ambiente local,
emuladores ou depuração de SDK.

```sh
node infra/migration/storage/run.mjs
node infra/migration/storage/run.mjs --copy
node infra/migration/storage/run.mjs --verify
```

1. A simulação lê os conteúdos, inclusive os que faltam no destino. Há custos de
   leitura e tráfego em cada execução. Confira totais com o inventário independente.
2. A cópia compara todos os objetos já presentes antes de gravar. Interrompa em
   chaves duplicadas, extras no destino ou divergências. Cada criação exige geração
   zero e preserva a chave original. O processo relê o resultado e compara tamanho,
   SHA-256, tipo, disposição, codificação, idioma, cache e metadados personalizados.
   Na ausência de tipo ou cache usa `application/octet-stream` e `private, no-store`.
   Um erro pode deixar cópia parcial. Reexecutar preserva objetos existentes.
3. Suspenda escritas e consumidores nos dois lados, repita a cópia e execute a verificação
   independente. Exija saída zero, `ok=true`, `verified=objects` e `missing=0`.
   Falhas exigem reconciliação sob controle de acesso. A ferramenta nunca remove objetos,
   inclusive os que sumiram da origem. Guarde apenas os totais e o resultado.
4. Configure os mesmos nomes na web e worker. Valide separadamente referências no
   PostgreSQL e downloads autorizados antes de reabrir escritas.

Somente objetos correntes entram no inventário em memória. O conteúdo passa em fluxo.
Versões antigas, ACLs, datas internas e políticas de retenção dependem do plano de
infraestrutura. Tags, bloqueios, expiração e redirecionamentos informados pelo S3
interrompem a transferência. Não há snapshot entre listagem e cópia. O ETag protege
a leitura S3 de mudanças de conteúdo e a geração fixa a leitura de cada objeto GCS.

Teste sem nuvem com `node --test infra/migration/storage/migrate.unit.test.mjs`.
