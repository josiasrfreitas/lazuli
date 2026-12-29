# Deploy do Lazuli no Google Cloud

O [item de migração](../../../docs/work-items/migracao-aws-google-cloud.md) define os critérios
de virada e recuperação. Estes scripts operam sobre a [infraestrutura Pulumi](../../gcp/).
Executar da raiz, em uma revisão aprovada, com operações de infraestrutura e deploy
serializadas. O deploy inicial mantém a web privada e o worker parado enquanto a origem atende.

## Imagem

Selecionar o alvo `cloud-run` do [Dockerfile](../Dockerfile) pelo script de build. Ele inclui o
[Cloud SQL Auth Proxy](https://github.com/GoogleCloudPlatform/cloud-sql-proxy/releases/tag/v2.28.4)
com checksum fixado. Web, worker e migrações usam o mesmo digest Linux amd64 por ambiente.
São necessários Docker com Buildx, Bash, Git, jq, Node 22, Pulumi e gcloud.

```sh
# Verificação local, sem publicar
bash infra/deploy/gcp/build.sh staging
bash infra/deploy/gcp/smoke.sh "lazuli-gcp:staging-$(git rev-parse HEAD)"
node --test scripts/test/gcp-*.unit.test.mjs
python3 -B -m unittest discover -s infra/deploy/gcp/vm
bash infra/deploy/gcp/test-activate-vm.sh
bash infra/deploy/gcp/smoke-vm.sh "lazuli-gcp:staging-$(git rev-parse HEAD)"
```

O build usa o SHA do Git em `SENTRY_RELEASE` e lê o DSN público `SENTRY_WEB_DSN`.
Produção requer o DSN e `SENTRY_AUTH_TOKEN` via secret do BuildKit para enviar os mapas de código.
A aplicação usa o ambiente de build para a telemetria do navegador. Gerar a imagem específica
de cada ambiente a partir da mesma revisão. Não promover o bundle de staging para produção.

O workflow `gcp-build.yml` exige uma CI bem-sucedida para o SHA de `main` e o ambiente
GitHub correspondente. O [armazenamento containerd](https://docs.docker.com/build/metadata/attestations/)
mantém o índice OCI e os metadados de proveniência. Antes do push, o script confere o digest
local e testa essa mesma imagem sem rede externa. Após publicar, confere o digest remoto.
O workflow não implanta a aplicação.

## VM de produção com Caddy

A candidata requer a stack `prod` aplicada com `productionVm=true`, host preparado,
OS Login administrativo via IAP e permissão de leitura do Job, execuções,
Worker Pool e Artifact Registry. Usar uma revisão aprovada e limpa. O operador envia
`infra/deploy/gcp/vm/` do **HEAD** por SSH e as configurações públicas das stacks.
A VM lê os segredos com as identidades delegadas e monta os valores em memória.
O smoke local usa variáveis sintéticas e rede desativada. Na VM, a web
(`lazuli-web@2` ou `lazuli-web@3`) e o worker (`lazuli`) são serviços separados, e o
systemd recria o processo que terminar. O encerramento do worker pode levar até 340 segundos.

**A troca de versão não para a web.** Com a atual atendendo, `activate-vm.sh` apaga imagens
antigas, baixa a nova e a sobe ao lado, no outro endereço da rede `lazuli-web`. Se ela responder
`/login`, o script grava o endereço em `/opt/lazuli-direct/upstream`, que o Caddy da frente lê a
cada pedido. A web antiga só para quando a última resposta em andamento termina, em até 150
segundos. O worker é trocado por último, porque só pode haver um. Até o novo subir, as tarefas
esperam na fila do Hatchet.

- Falha antes da troca: a versão atual continua no ar, com o worker dela. A nova é desligada.
- Falha depois da troca: a web nova atende e o worker fica desligado, sem religar o antigo.
- Ficam na VM só as imagens atual, anterior e nova.
- Durante a troca, as duas versões da web usam o mesmo banco. Toda migração precisa servir às duas.
  A aplicação aponta para os dados e integrações reais de produção mesmo antes de
  receber tráfego público. Limitar o ensaio a operações sem efeitos externos.

1. Reservar a janela e serializar toda a operação, incluindo Pulumi. O lock na VM cobre
   somente a ativação remota. Registrar o digest anterior e confirmar compatibilidade
   do schema com as duas versões e a recuperação dos dados. Suspender despachos e drenar
   tarefas antes de substituir um worker ativo.
2. Para o primeiro ensaio, reutilizar o digest da última migração bem-sucedida em produção.
   Para uma nova versão, conferir o digest do build GitHub de produção e executar antes
   `node infra/deploy/gcp/deploy.mjs prod "$image" --migration-only`. Esse modo altera
   somente o Job e aguarda o Prisma. Com a VM habilitada, o script recusa o deploy
   completo de produção no Cloud Run. O fluxo de staging permanece igual.
3. Implantar a web **sem consumidor**. A promoção confere o digest do Job, a
   [última migração](https://docs.cloud.google.com/run/docs/reference/rest/v2/projects.locations.jobs.executions)
   e, quando necessário, o manifesto Linux amd64 do índice OCI. O comando não muda rotas.
   Execuções de um [script de dados](#scripts-de-dados-de-uma-publicação) já encerradas não contam
   como migração, tenham dado certo ou não. Qualquer execução do Job sem término, mesmo mais antiga
   que a migração, faz o comando recusar. Ele lê a lista inteira. Se passar de 100 páginas, recusa,
   porque não teria como garantir que nada está em andamento. O operador precisa também de `run.executions.list`.

```sh
image=$(pulumi -C infra/gcp stack output currentMigrationImage --stack prod)
node infra/deploy/gcp/deploy-vm.mjs "$image"
```

4. Conferir a saúde da web local e validar a candidata antes da mudança de rota conforme
   o [guia de infraestrutura](../../gcp/README.md). Para o corte, suspender gravações,
   drenar o consumidor anterior, aplicar `workerCount=0` na stack `prod` e confirmar
   a desconexão no Hatchet. A opção abaixo declara essa confirmação. O script exige
   [pool reconciliado](https://docs.cloud.google.com/run/docs/reference/rest/v2/projects.locations.workerPools)
   com escala explícita zero e sem token no modelo. Se a API omitir o zero, interromper
   a virada. A verificação do pool não comprova a desconexão no Hatchet.

```sh
node infra/deploy/gcp/deploy-vm.mjs "$image" --worker-after-drain
```

5. Confirmar um único consumidor, agendamentos e tarefa sintética antes de reabrir
   os produtores. Manter o pool zerado em todos os applies enquanto a VM consumir.

**Recuperação.** Em falha, manter a janela, conferir o estado real por IAP e parar
a VM como consumidora com `sudo systemctl disable --now lazuli.service`. A web continua no
ar. Confirmar a saída do contêiner e a desconexão no Hatchet. Só então
reativar um pool anterior, se a recuperação seguir pelo Cloud Run. A primeira
implantação não tem revisão local anterior. Para voltar à web da VM, depois de
confirmar compatibilidade com o schema e as versões atuais dos segredos, executar
`node infra/deploy/gcp/deploy-vm.mjs "$image_anterior" --rollback`. A opção aceita
apenas o digest distinto anterior, dispensa a comparação com o último Job e força
o worker desligado. Ativar o worker com o mesmo digest preserva a versão anterior.
A reversão não desfaz migrações ou rotas. Para reativar o worker na VM, concluir
uma promoção normal com migração validada e nova confirmação de
drenagem. Conferir o espaço em disco e preservar as imagens e diretórios necessários
à recuperação em `/opt/lazuli-releases`.

## Antes da primeira publicação no Cloud Run

Aplicar as stacks base, criar os usuários SQL e preparar os dados. Conferir os segredos e
permissões, o preview e as configurações da stack. Não incluir alterações de infraestrutura
não relacionadas no segundo `pulumi up`. Usar credenciais temporárias e autenticar Docker
no host do Artifact Registry. Preservar `workerCount=0` e `publicWeb=false` durante o ensaio.

| Origem                      | Valores                                                                                                                                                                                          |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Configuração da stack       | `appUrl` (origem HTTPS sem barra final), `emailFrom`, `legacyBuckets` (nomes do mesmo ambiente separados por vírgulas), `optionalSecrets`, `workerCount`, `publicWeb`                            |
| Web e worker                | `NODE_ENV=production`, `LAZULI_ENV`, `STORAGE_PROVIDER=gcs`, `GCS_BUCKET`, `GCS_LEGACY_BUCKETS`, `APP_URL` igual a `BETTER_AUTH_URL`, `EMAIL_FROM`, `HATCHET_CLIENT_NAMESPACE=lazuli-<ambiente>` |
| Secret Manager por ambiente | `DATABASE_URL` para o usuário runtime, `BETTER_AUTH_SECRET`, `HATCHET_CLIENT_TOKEN`, `RESEND_API_KEY` e `SERVER_CA`. Usar remetente e chave próprios de staging                                  |
| Mapas na web                | `GOOGLE_CLOUD_QUOTA_PROJECT` para ADC e `GOOGLE_MAPS_BROWSER_KEY` restrita à API Maps JS e às origens do ambiente. [Contrato de endereços](../../../packages/integrations/src/address-search.md) |
| OCR no worker               | A stack define `IDENTITY_OCR_PROVIDER=vision` e usa ADC. GCS também seleciona Vision por padrão                                                                                                  |
| Opcionais                   | `OPENAI_API_KEY` e `ANTHROPIC_API_KEY` na web, `SENTRY_WORKER_DSN` no worker                                                                                                                     |
| Job                         | `LAZULI_ENV`, `CLOUD_SQL_INSTANCE` e `MIGRATION_URL` injetado como `DATABASE_URL` para o usuário owner                                                                                           |

Web e worker acessam o IP privado com a CA exclusiva da instância em
`/etc/lazuli/server-ca.pem` e parâmetros
`sslmode=verify-ca&sslrootcert=/etc/lazuli/server-ca.pem&uselibpqcompat=true`.
O Job usa sua identidade com acesso Cloud SQL Client e o proxy local em `127.0.0.1:15432`.
Apenas a conexão interna ao contêiner usa `sslmode=disable`. O proxy estabelece o túnel
autenticado pelo IP privado. O usuário deve ser `lazuli_<ambiente>_owner` no banco
`lazuli_<ambiente>`. O runtime usa `lazuli_<ambiente>_runtime`.

## Publicação e validação

```sh
registry=$(pulumi -C infra/gcp stack output registry --stack staging)
bash infra/deploy/gcp/build.sh staging "$registry"
# Use a referência completa com digest impressa no fim do build
node infra/deploy/gcp/deploy.mjs staging "$registry/lazuli@sha256:<digest>"
```

A publicação usa tag imutável por revisão. Para repetir um deploy, reutilizar o digest.
O script atualiza apenas o Job, verifica sua imagem e espera o resultado do Prisma.
Em falha, investigar em ambiente privado e corrigir antes de repetir. Não desfazer schema
automaticamente. O segundo apply usa a imagem verificada na web e no worker. Os parâmetros
`--config` do Pulumi atualizam o YAML da stack. Conservar os digests efetivos nos próximos
applies e conferir o preview para evitar regressão de versão.

Validar `/login` com identidade autorizada, acesso ao banco, cookies no domínio final,
envio de e-mail, arquivos privados e permissões cruzadas. A porta da web vem de `PORT`.
Só passar `workerCount` para 1 após drenar e parar o worker antigo daquele tenant. Executar
uma tarefa real e conferir o resultado persistido. Ao encerrar testes em staging, voltar a
zero e aplicar a stack. A abertura pública exige a validação do domínio e do TLS.

## Scripts de dados de uma publicação

O Job de migração também roda `link-adjustments` e `create-registrations`, descritos na
[publicação do financeiro](../README.md#publicação-do-financeiro-por-matrícula). O comando troca os
argumentos só daquela execução, espera o fim, busca o log e devolve o código do script.

```sh
node infra/deploy/gcp/run-script.mjs staging create-registrations          # simulação
node infra/deploy/gcp/run-script.mjs staging create-registrations --write  # gravação
```

- A web e o Job precisam estar no mesmo digest. Em staging, o comando recusa rodar antes do fim do
  `deploy.mjs`. Em produção, lê por IAP a imagem ativa na VM (`/opt/lazuli/config.json`, com a
  ativação concluída) e confere que a última migração dessa imagem deu certo. Se não conseguir ler a
  VM, recusa e explica, sem iniciar nada.
- Quem executa precisa ler as saídas do Pulumi e ter `run.jobs.runWithOverrides`,
  `run.executions.get` e `logging.logEntries.list`. Em produção, também o acesso à VM por IAP,
  `run.jobs.get`, `run.executions.list` e leitura do Artifact Registry. O papel usado para a migração simples pode não
  incluir a primeira permissão.
- A simulação abre a conexão com `default_transaction_read_only=on`: o próprio banco recusa gravar.
- `REVIEW` termina a execução como concluída, para não disparar o alerta de falha na migração. O
  código 3 vem do `run-script.mjs`. Pelo console, ler a última linha do log.
- Sem `PASS` nem `REVIEW` no log, tratar como falha e conferir a execução antes de repetir.

## Anexos de até 50 MiB

O Caddy recebe h2c em `PORT` e encaminha HTTP/1 para o Next em `127.0.0.1:3000`.
O TLS termina no Google. O processo principal encerra o proxy antes do Next e sai
com erro se qualquer um dos dois terminar inesperadamente. Incluir o digest validado em
[`h2cImages`](../../gcp/README.md#uploads-grandes-e-compatibilidade-de-revisão) antes do deploy.
Sem isso o Cloud Run mantém o limite HTTP/1 da revisão anterior.

O nivelamento envia base64 em JSON, cerca de 66,7 MiB para um anexo de 50 MiB.
Essas chamadas ficam fora dos lotes tRPC. O proxy e o [buffer do Next](https://nextjs.org/docs/app/api-reference/config/next-config-js/proxyClientMaxBodySize)
aceitam 72 MiB para acomodar o envelope sem alterar a validação de tamanho do arquivo.

O smoke usa dois envios simultâneos sem sessão para verificar a barreira de autorização.
O pico de memória do contêiner web exclui o cliente e não inclui a persistência autenticada.
Um servidor de teste isolado confere os cabeçalhos, o tamanho e o SHA-256 de transferências
binárias e em base64. O servidor de teste fica fora da imagem publicada. Ainda é necessário
validar upload e download autenticados pelo domínio de staging antes da virada.

## Validação do worker sem disputar filas

1. Rodar `bash infra/deploy/gcp/smoke.sh IMAGEM_LOCAL staging` (ou `prod`) na raiz. O Docker desativa
   a rede externa e usa valores sintéticos. O teste monta `worker-smoke.mjs` em modo
   somente leitura, substitui `HatchetClient.init` no processo e inspeciona as definições
   sem chamar os handlers. O arquivo fica fora da imagem publicada.
2. Manter `workerCount=0`. Conferir no Cloud Run a escala manual zero, digest esperado
   e ausência de `HATCHET_CLIENT_TOKEN` no modelo do worker. Segundo a
   [documentação de escala manual](https://docs.cloud.google.com/run/docs/configuring/workerpools/manual-scaling),
   zero desativa o pool. A revisão sozinha não comprova inicialização nem registro.
   A web ainda tem token e pode enviar tarefas à origem. Restringir os testes ao que
   não despacha trabalho enquanto o tenant for compartilhado.
3. Para ensaio conectado antes do corte, usar tenant Hatchet descartável, banco e bucket
   isolados com dados sintéticos e e-mail bloqueado. Manter o namespace esperado pelo
   preflight. Um sufixo temporário é recusado e por si só não isolaria os efeitos dos
   agendamentos de despesas, matrícula, arquivos, saúde, calendário e planos. A recuperação
   de arquivos pode excluir objetos. Conferir e remover os agendamentos do ensaio ao final.

## Ativar o worker no corte

1. Suspender gravações e despachos no ambiente. Conferir pendências e horários dos seis
   agendamentos. Drenar o consumidor anterior, impedir reinício automático e confirmar
   sua desconexão no Hatchet. Antes de ativar o destino, concluir a conferência do banco,
   arquivos e permissões da cópia final. A recuperação de arquivos pode excluir objetos.
2. Usar a revisão de infraestrutura correspondente ao ambiente. Conferir o digest da web,
   do Job já concluído e do pool. Confirmar a conta de serviço, o namespace e a presença
   da versão do segredo do tenant correto sem ler seu conteúdo.
3. Alterar a escala pelo Pulumi. Com zero, o modelo do worker omite o token. Aumentar só
   a escala pelo gcloud deixaria a revisão sem credencial. O preview com `--config`
   também grava o YAML local da stack. Examinar a alteração e impedir applies concorrentes.

```sh
ambiente=staging
pulumi -C infra/gcp preview --stack "$ambiente" --config workerCount=1 --diff
# Prosseguir somente com as alterações esperadas, incluindo a referência ao token.
pulumi -C infra/gcp up --stack "$ambiente" --config workerCount=1
```

4. Aguardar a revisão pronta e conferir um único worker conectado ao namespace esperado
   no Hatchet. O log `Worker starting` precede a confirmação do registro. Conferir as
   oito tarefas e os seis agendamentos sem forçar execuções periódicas.
5. Em staging, usar uma conta de teste autorizada para criar uma exportação com dados
   sintéticos. Conferir uma única execução, o log `Worker job completed`, o estado
   persistido e o download privado. Validar também a rejeição de outra conta sem acesso.
   Evitar registrar o conteúdo, os dados do aluno ou os tokens. Retornar staging a zero
   após o ensaio. Em produção, liberar os produtores só após validar o consumidor.
6. Se houver divergência, suspender os produtores, drenar o pool e aplicar
   `workerCount=0` na mesma stack. Confirmar a desconexão e corrigir a causa. Após o
   corte definitivo, a recuperação usa o último digest compatível e os backups validados
   no GCP. Manter a escala final no YAML para o próximo deploy.

## Evidências de staging em 26/12/2026

Registro privado `us-central1-docker.pkg.dev/united-bebop-515312-q5/lazuli-staging/lazuli`.
Imagens de ensaio locais publicadas por digest a partir da árvore de trabalho da migração.
A primeira contém os scripts administrativos. A segunda inclui Vision e Google Maps.

| Tag                      | Digest                                                                    |
| ------------------------ | ------------------------------------------------------------------------- |
| `bootstrap-532b43a37344` | `sha256:532b43a37344ffa20e30811c625c778bfc1e3ee72fd7c0edd21682df6fbe730b` |
| `trial-56138566a2c2`     | `sha256:56138566a2c2baa526a1817726e0e49caf6fd9677efe7755254cf648858b20f0` |

- Artifact Registry confirmou o digest da imagem de ensaio. O build verificou o processo
  SQLite, Prisma CLI x64 e o proxy. O contexto inclui somente os scripts de infraestrutura
  necessários ao runtime, sem arquivos Pulumi, chaves ou arquivos de ambiente.
- Em Docker sem rede externa e sem credenciais de nuvem, a imagem respondeu HTTP 200
  em `/login` na porta 8181, importou o worker e recusou o usuário runtime no Job.
  Na imagem `trial-56138566a2c2`, o worker recusou token ausente e namespace efêmero.
  Com Hatchet simulado, passou pelo entrypoint, preparou oito tarefas e seis agendamentos,
  criou o marcador de prontidão e o removeu após SIGTERM.
  Com `STORAGE_PROVIDER=gcs`, os testes confirmaram GCS, Vision e somente a configuração
  Google para administradores. Os caminhos antigos de estilo e tiles retornaram 404.
  Credenciais de Places ausentes deixaram a busca indisponível. Os SDKs AWS da origem permanecem
  na imagem. A configuração GCP não precisa de chaves AWS.
- Com ADC local, a API Vision reconheceu as duas linhas de um JPEG sintético sem dados
  pessoais. Places e Address Validation responderam a uma busca de via pública brasileira.
  O navegador integrado do Orca exibiu a atribuição Google Maps, o mapa e o raio. Ao
  selecionar uma sugestão, latitude e longitude permaneceram vazias até o clique manual.
  Na matrícula, a seleção pelo teclado preencheu rua, bairro, cidade, UF e CEP e focou
  o número. Conferência em 1366 × 768, 1440 × 900 e 390 × 844 sem gravar o cadastro
  ou o ponto. A chave temporária restrita à origem local foi excluída.
- Os testes dos scripts simularam Pulumi e gcloud para verificar interrupção em falha de
  migração ou divergência de digest. Os testes locais não comprovam execução do Job no
  Cloud SQL, consumo real do Hatchet, autenticação no domínio final ou virada de produção.

## Ensaios da VM sem credenciais de produção

Executar em host de ensaio Linux com Bash, Docker, OpenSSL e a imagem Linux amd64 já
carregada. Reservar memória também para os contêineres de teste. Passar a referência
local em `image`. O teste SSE usa o Caddyfile renderizado pelo serviço ou um arquivo
equivalente indicado no segundo argumento. Ele confirma a entrega incremental de uma
resposta sintética do AI SDK pelo Next e Caddy, sem autenticar no chat ou chamar um modelo.

```sh
sudo bash infra/deploy/gcp/smoke-vm-sse.sh "$image" infra/deploy/gcp/vm/Caddyfile
sudo timeout -k 30s 295s bash infra/deploy/gcp/smoke-vm-recovery.sh "$image"
```

O segundo ensaio cria uma rede Docker interna e descartável, com PostgreSQL, Hatchet
Lite e armazenamento simulado. Interrompe o worker de teste depois do upload e antes
da confirmação no banco. Antecipa a expiração apenas no banco descartável e reenvia
a tarefa explicitamente. Verifica a falha segura da exportação, a exclusão do objeto
órfão e a publicação única de uma nova solicitação. Não habilita retentativas em produção.

## Worker de staging na VM

A stack staging com `stagingWorkerVm=true` prepara o host. A VM aceita SSH por
IAP e usa Caddy para encaminhar HTTPS à web no Cloud Run. A conta do host pode obter credenciais temporárias apenas
do worker de staging. O pool do Cloud Run fica em zero sem o token do Hatchet.
O deploy habitual de staging executa o Job, aplica a imagem da web e atualiza o
worker via IAP com o mesmo digest quando a saída `stagingWorkerVm.active` é
verdadeira. Executar a partir da revisão git desejada, com o acesso IAP e OS
Login do operador. Uma falha após a promoção da web exige conferir a versão do
worker antes de liberar novas tarefas.

Para a primeira ativação ou retorno à VM, pausar novos despachos, confirmar a fila
vazia e aplicar a stack staging com `workerCount=0` após conferir o preview. Exigir
zero consumidores ativos no tenant antes de iniciar o processo. O comando valida
a escala do pool, a ausência do token e a última execução do Job de migração.

```sh
image=$(pulumi -C infra/gcp stack output currentImage --stack staging)
node infra/deploy/gcp/deploy-vm.mjs "$image" --staging-worker-after-drain
```

Verificar um único consumidor, ações e agendamentos no Hatchet. Conferir
`systemctl is-active lazuli.service`, `docker stats --no-stream` e `zramctl`
via IAP. O alerta de erros usa o log `lazuli-staging-vm-worker`. Se o host
inteiro parar, ele não consegue enviar o alerta.

Para voltar ao Cloud Run, interromper promoções, drenar o worker, executar
`sudo systemctl disable --now lazuli.service` no host de staging, confirmar
zero consumidores no Hatchet e só então aplicar `workerCount=1` em staging.
Confirmar um consumidor com heartbeat recente. A web e a rota não mudam.

## Conferência da versão da web e do worker

O workflow de build publica a imagem. A promoção é uma etapa explícita com as
credenciais do operador. Em staging, usar `node infra/deploy/gcp/deploy.mjs staging "$image"`
para executar migração, promoção da web e ativação do worker via IAP. Não atualizar
a web isoladamente pelo console. Em produção, usar o procedimento de ativação da
VM após a migração. A mesma imagem imutável inicia os dois contêineres.

A promoção de staging verifica se a revisão pronta atende 100% do tráfego com
o digest esperado antes e depois da ativação na VM. O Cloud Run pode resolver
um índice OCI para o manifesto Linux amd64 correspondente. A verificação final
consulta também a imagem e a saúde dos contêineres ativos pelo Docker.

Para conferir novamente sem implantar ou executar migrações, na raiz do repositório:

```sh
node infra/deploy/gcp/check-release.mjs staging
node infra/deploy/gcp/check-release.mjs prod
```

As duas plataformas não mudam atomicamente. Manter os despachos suspensos durante
a troca. Em caso de erro, a promoção falha e não reverte o banco. Verificar o
estado do consumidor no Hatchet e corrigir a ativação com o mesmo digest antes
de retomar os despachos. A conferência da versão não substitui a do Hatchet.
