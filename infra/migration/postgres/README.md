# Ensaio de transferência PostgreSQL 16

Use somente uma origem confiável e um destino dedicado, vazio e sem outros clientes.
A restauração executa o DDL da origem. Bloqueie alterações de schema e escritas, incluindo
workers e sequências. Faça e teste um backup independente antes da virada. O fluxo abaixo
não guarda um arquivo de recuperação e não sincroniza deltas.

## Teste local

Da raiz, use `bash infra/migration/postgres/test.sh` com Docker, OpenSSL e a imagem local
`postgres:16-alpine`. O teste cria uma rede interna sem publicar portas, dois servidores
em memória, certificado e senha temporários. Usa apenas dados sintéticos, com `pg_trgm`,
`btree_gist`, FK, sequência e JSON. Exercita TLS, recusa de ambientes incorretos, servidor
repetido e destino ocupado, transferência e detecção de divergências. Remove os recursos
que criou ao terminar. Não usa o Compose nem bancos do workspace.

## Execução em rede privada

Use um executor Linux isolado com Bash, `pg_dump`, `pg_restore` e `psql` 16 atualizados,
`awk`, `sed` e `sha256sum`. Conceda à identidade da origem somente leitura completa,
inclusive sequências. A identidade de migração no destino precisa criar schema, tabelas e
extensões. Mantenha as credenciais fora do repositório e do histórico de comandos.
Desative rastreamento de shell e captura de consultas, parâmetros e dados nos logs.

Monte dois arquivos privados e exporte seus caminhos absolutos em `PGSERVICEFILE` e
`PGPASSFILE`. O segundo segue o formato de `.pgpass`, com uma entrada específica por
host, porta, banco e usuário, modo 0600. Exemplo do primeiro para `LAZULI_ENV=staging`

```ini
[lazuli_staging_source]
host=origem.interno
dbname=lazuli_staging
user=leitura
sslmode=verify-full
sslrootcert=/run/secrets/origem-ca.pem

[lazuli_staging_target]
host=destino.interno
dbname=lazuli_staging
user=migracao
sslmode=verify-full
sslrootcert=/run/secrets/destino-ca.pem
```

Confira a identidade de cada servidor pelos outputs de infraestrutura e a cadeia TLS.
Para IP privado sem nome no certificado, use `verify-ca` somente com a CA exclusiva da
instância esperada. Em produção, use `LAZULI_ENV=prod`, seções `lazuli_prod_source` e
`lazuli_prod_target`, banco `lazuli_prod` e segredos separados. A ferramenta exige
endereços e portas combinados distintos, banco do ambiente, PostgreSQL 16 e TLS.
Faça também testes separados de negação entre ambientes com os usuários de aplicação.

```sh
bash infra/migration/postgres/run.sh
bash infra/migration/postgres/run.sh --restore
bash infra/migration/postgres/run.sh --verify
```

1. A simulação padrão exige destino vazio e lê todo o dump em formato customizado,
   enviando o SQL para o dispositivo nulo. O banco de origem deve ter a tabela
   `public._prisma_migrations`. Large objects não são suportados.
2. A restauração exige novamente destino vazio. Envia o dump diretamente ao
   `pg_restore` em transação única, sem limpeza, donos ou ACLs de origem. O usuário
   de migração se torna dono dos objetos restaurados. Falha na comparação posterior
   mantém a cópia para diagnóstico. Repita em outro destino vazio.
3. A comparação automática e `--verify` conferem o schema, incluindo constraints,
   versões das extensões, contagens por tabela, SHA-256 das linhas serializadas em
   ordem de hash e estado das sequências. A ordenação pode exigir espaço temporário no
   servidor. Configurações de serialização e extensões diferentes podem causar falhas.
   O processo só imprime etapa ou sucesso, sem nomes de objetos, dados ou hashes.
4. Exija saída zero antes de prosseguir. Confira migrações pendentes, aplique permissões
   mínimas e privilégios padrão para a aplicação, valide autorização e teste a restauração
   do backup em separado. Execute novas migrações de versão somente após a comparação.
   Para qualquer falha, mantenha as escritas suspensas e siga o
   [plano de reversão](../../../docs/work-items/migracao-aws-google-cloud.md).

## Bootstrap inicial por ambiente

`admin.mjs` inicializa papéis em um banco novo sem tabelas. A identidade de migração
`lazuli_staging_owner` recebe o banco e cria objetos. A identidade
`lazuli_staging_runtime` recebe conexão, uso do schema público, operações de dados
nas futuras tabelas do owner e uso de sequências. O [deploy](../../deploy/migrate.mjs) revoga os privilégios do runtime sobre
`_prisma_migrations` após executar o Prisma. O script verifica permissões e logins, recusa papéis existentes e não faz
rotação de credenciais já instaladas.

Use `node infra/migration/postgres/bootstrap.mjs --initialize-new-staging`
**somente na primeira instalação**, com aprovação do operador. Defina
`LAZULI_ENV=staging`, `GCP_PROJECT`, `SQL_CREATED_AT` (valor exato de `createTime`
da instância nova) e `BOOTSTRAP_IMAGE` (digest da imagem revisada no Artifact Registry
de staging). Requer o projeto Pulumi e a conta do operador com autorização temporária
para administrar usuário SQL, executar jobs, criar contas de serviço e conceder acesso
a segredos. Confira que nenhum outro usuário depende da senha de `postgres`.
Para a segunda base na mesma instância nova, repita com autorização específica,
`LAZULI_ENV=prod` e `--initialize-new-prod`, mantendo o mesmo digest revisado. O
bootstrap exige os dois papéis de staging existentes e os segredos de produção vazios.
Confirme que runtime e owner de cada ambiente não podem conectar ao banco oposto.

O comando gera credenciais aleatórias em memória, registra versões das URLs de migração
e aplicação, troca a senha administrativa e executa um job sem repetição automática.
O job usa uma conta efêmera, rede privada e a CA dedicada da instância. Ao terminar,
o operador automatizado exclui o job, invalida a senha de `postgres` com um valor
aleatório descartado, revoga os bindings, remove a conta e o segredo temporários.
Confira a limpeza inclusive em falha ou interrupção. As versões das duas URLs persistem.
Se houver falha, verifique o estado das funções e papéis antes de qualquer recuperação.
A aplicação nunca recebe a credencial de administração.

Para incluir o teste dos papéis no ensaio descartável, defina `ADMIN_TEST_IMAGE`
com a imagem local Linux amd64 da aplicação. Um terceiro PostgreSQL isolado verifica
a recusa de reinicialização, criação de extensões e operações de dados pelo runtime.

## Túnel para o ensaio fora das redes privadas

Encaminhe uma porta local por origem com SSM na instância de staging e outra por
IAP para a rede privada do Cloud SQL. Restrinja os listeners locais ao loopback.
Não instale senhas nos intermediários. O acesso ao PostgreSQL continua com TLS
dentro dos túneis. No serviço libpq de origem use o nome DNS oficial do RDS em
`host`, a CA regional da AWS, `sslmode=verify-full` e
`options=-c default_transaction_read_only=on`. No destino use a CA exclusiva da
instância e o IP privado em `host`. Nos dois serviços acrescente `hostaddr` com o
endereço do túnel visto pelo cliente e `port` com a porta local correspondente.
O arquivo de senhas usa o valor de `host` e a porta do túnel.

No ensaio em contêiner, use arquivos de conexão entregues via stdin para um volume
temporário em memória com permissões 0600. Não exponha credenciais em argumentos
Docker nem na configuração da imagem. Verifique leitura apenas e TLS na origem, além
da ausência de outras conexões no destino. Após conferir a transferência encerre as
sessões, remova a VM e a regra de acesso temporárias e confirme a liberação das portas.

### Comparação de CHECKs após o dump

O PostgreSQL pode representar `BETWEEN` como uma conjunção aninhada, depois achatá-la
ao reler o dump. Casts de arrays também podem passar para cada elemento. Para três
checks conhecidos de bolsas e vínculo empregatício, `checks.sql` exige uma restrição
validada em cada lado e reinterpreta definições divergentes em tabela temporária com os
tipos do destino. Só aceita uma substituição de linha exata quando as duas expressões
resultantes são idênticas. A transação termina com rollback. O restante do schema
continua na comparação, incluindo nomes, ordem, limites e demais restrições.

## Recuperação independente no Google Cloud

Execute após a restauração e o Prisma, em janela sem escritas para permitir comparação
exata. Use credenciais administrativas temporárias do GCP em um executor privado.
O backup cobre a instância inteira, inclusive usuários e bancos. A recuperação de arquivos
do Cloud Storage requer outro ensaio. Confira custos, retenção e autorização de criação e
remoção de recursos antes de iniciar.

Para um teste de uma hora em `us-central1`, o [preço de referência do Cloud SQL](https://cloud.google.com/sql/pricing)
para uma segunda instância zonal `db-f1-micro` e 10 GiB SSD era US$ 0,01283/h em
26/12/2026. Backups usados custavam cerca de US$ 0,08 por GiB-mês. A estimativa não inclui
túneis, rede e impostos. Confira a tabela vigente e aumente o disco se a origem tiver crescido.

1. Defina `GCP_PROJECT` e confirme manualmente o projeto e a instância de origem.
   Guarde o identificador aleatório, o horário e o nome completo do backup em registro
   operacional privado. Não publique credenciais, endereços internos ou dados das tabelas.

```bash
set -euo pipefail
project=${GCP_PROJECT:?}
source_db=lazuli-postgres
replica="lazuli-rehearsal-$(openssl rand -hex 5)"
gcloud sql backups create --project="$project" --instance="$source_db" \
  --location=us-central1 --description="$replica"
test "$(gcloud sql backups list --instance="$source_db" --project="$project" \
  --filter="description=$replica" --format='value(status)')" = SUCCESSFUL
backup=$(gcloud sql backups list --project="$project" --filter="description=$replica" \
  --format='value(name)')
[[ $backup == projects/"$project"/backups/* ]]
```

2. Restaure para uma instância **nova**. Um destino existente pode ser sobrescrito.
   A condição abaixo interrompe o procedimento se houver colisão de nomes. Use o nome
   completo do backup para restaurar em uma nova instância. Não altere o tráfego,
   as variáveis dos aplicativos nem os segredos das contas de execução.

```bash
[[ $replica =~ ^lazuli-rehearsal-[0-9a-f]{10}$ && $replica != "$source_db" ]]
existing=$(gcloud sql instances list --project="$project" --filter="name=$replica" \
  --format='value(name)')
test -z "$existing"
gcloud sql backups restore "$backup" --restore-instance="$replica" --project="$project" \
  --region=us-central1 --database-version=POSTGRES_16 --edition=ENTERPRISE \
  --tier=db-f1-micro --availability-type=zonal --storage-type=SSD --storage-size=10 \
  --no-assign-ip --network="projects/$project/global/networks/lazuli-private" \
  --ssl-mode=ENCRYPTED_ONLY --no-final-backup
```

3. Exija `RESTORE_VOLUME` concluído sem erro, instância `RUNNABLE`, IPs privados
   diferentes, ausência de IPv4 público e TLS obrigatório. Confira os bancos e usuários
   esperados. Acesse cada instância via túnel privado independente (por exemplo, SSH
   via IAP em VM efêmera sem IP público nem credenciais persistidas). Use a CA específica
   de cada instância. Para cada banco povoado, execute **somente** `run.sh --verify`
   com a instância principal como origem e a descartável como destino. Para um banco
   previamente vazio, valide a ausência de tabelas. Confira logins e negações cruzadas.
   Em caso de diferença, não promova a cópia. Investigue escritas ocorridas depois da
   captura e erros de restauração sem editar a origem.
4. Encerre os túneis, a ponte IAP e suas regras temporárias. Verifique novamente o
   identificador da instância descartável com o registro do ensaio. Ela pode herdar
   proteção contra exclusão. Remova a proteção **somente no destino temporário**,
   exclua-o após a verificação e preserve o backup da origem conforme a retenção acordada.

```bash
[[ $replica =~ ^lazuli-rehearsal-[0-9a-f]{10}$ && $replica != lazuli-postgres ]]
test "$(gcloud sql instances describe "$replica" --project="$project" --format='value(name)')" = "$replica"
gcloud sql instances patch "$replica" --project="$project" --no-deletion-protection
gcloud sql instances delete "$replica" --project="$project"
gcloud sql instances describe lazuli-postgres --project="$project" \
  --format='value(state,settings.deletionProtectionEnabled,settings.ipConfiguration.ipv4Enabled)'
```

Confirme a ausência do destino temporário e a proteção da instância principal. Se a
produção ainda estava vazia, repita todo o ensaio após a captura de produção e antes
de desativar recursos na AWS.
