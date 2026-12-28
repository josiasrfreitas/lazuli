# Infraestrutura Google Cloud

O projeto é `united-bebop-515312-q5` (638318145145), região `us-central1`.
A [ADR 0035](../../docs/decisions/0035-migrar-infraestrutura-para-google-cloud.md)
e o [item de migração](../../docs/work-items/migracao-aws-google-cloud.md) definem a
virada. As stacks AWS e seu estado continuam independentes.

## Estado e recuperação

O backend em `Pulumi.yaml` usa o bucket privado versionado criado uma única vez por
`infra/gcp/bootstrap-state.sh`. O bootstrap exige a conta de faturamento vinculada,
as APIs de Storage, Cloud Run, Cloud SQL Admin, Secret Manager, Artifact Registry,
IAM, IAM Credentials, STS, Compute, Service Networking, Cloud Build, Vision e Cloud Billing Budget habilitadas.
A primeira configuração usou uma passphrase aleatória de 48 bytes em base64 guardada
em arquivo de modo 0600. A cópia administrativa no Secret Manager é independente
do estado. O runtime e o migrador não devem receber acesso a ela.

Em uma máquina nova, usar uma identidade administrativa com acesso ao projeto e
ao estado. Recuperar a passphrase sem imprimi-la, a partir da raiz do repositório.

```sh
gcloud auth login
gcloud auth application-default login --project=united-bebop-515312-q5
export PULUMI_CONFIG_PASSPHRASE_FILE="$HOME/.config/lazuli/gcp-pulumi-passphrase"
(
  set -eu
  umask 077
  mkdir -p "$HOME/.config/lazuli"
  test ! -e "$PULUMI_CONFIG_PASSPHRASE_FILE"
  gcloud secrets versions access latest --secret=lazuli-pulumi-passphrase \
    --project=united-bebop-515312-q5 --out-file="$PULUMI_CONFIG_PASSPHRASE_FILE"
)
pulumi -C infra/gcp stack ls
```

Quando só a sessão do gcloud estiver disponível, limitar as credenciais temporárias
ao subprocesso. Manter o rastreamento do shell desativado. A variável
`GOOG_AUTH_TOKEN` atende ao backend GCS e `GOOGLE_OAUTH_ACCESS_TOKEN` ao provider.

```sh
(
  set +x
  token="$(gcloud auth print-access-token)" || exit 1
  GOOG_AUTH_TOKEN="$token" GOOGLE_OAUTH_ACCESS_TOKEN="$token" \
    pulumi -C infra/gcp preview --stack shared --suppress-outputs
)
```

Em perda de checkpoint, suspender outras operações, preservar a geração atual e
revisar gerações anteriores de `.pulumi/stacks/lazuli-gcp/<stack>.json` no GCS.
Restaurar somente a geração validada, conferir a stack, fazer `pulumi refresh --preview-only`
e reconciliar divergências com os recursos reais antes de qualquer aplicação.
Não reinicializar stacks existentes. Versionamento não recupera um projeto excluído.

## Operação

Na primeira criação de uma stack ausente, usar `pulumi -C infra/gcp stack init NOME`.
Em cada etapa, revisar o preview antes de aplicar. Verificar ao final com
`pulumi -C infra/gcp preview --stack NOME --expect-no-changes --suppress-outputs`.

- `billing` acompanha apenas este projeto, em reais, antes dos créditos. Alertas para
  destinatários padrão da conta em 50%, 80%, 100% de R$ 250 e previsão de 100%.
  O orçamento não interrompe o consumo. Consultar orçamentos existentes antes de criar.
  A chave `billingAccount` fica criptografada na configuração da stack. Em um
  novo bootstrap, confirmar o vínculo do projeto e informar o ID pelo prompt
  de `pulumi -C infra/gcp config set billingAccount --secret --stack billing`.
  Evitar valores na linha de comando e em logs.
- `shared` provisiona VPC, peering e PostgreSQL 16 privado compartilhado. Retenção de
  sete backups e sete dias de recuperação pontual. Testar restauração separadamente.
- `staging` e `prod` dependem de `shared`. Cada ambiente tem subnet, banco, bucket,
  repositório Docker e identidades separados. A primeira aplicação cria os segredos
  vazios, exceto o certificado da instância e a chave de mapa. Criar papéis SQL pelo job administrativo
  isolado e gravar versões de segredos no Secret Manager, fora de Pulumi.

Os nomes de segredo seguem `lazuli-<ambiente>-<CHAVE>`. Somente o migrador lê
`MIGRATION_URL` entre as identidades de execução. Ele acessa o Cloud SQL pelo
proxy privado. O runtime usa `DATABASE_URL` com verificação da CA dedicada em
`/etc/lazuli/server-ca.pem`. Web e worker exigem `BETTER_AUTH_SECRET`,
`HATCHET_CLIENT_TOKEN` e `RESEND_API_KEY` próprios. Evitar compartilhamento
de tokens entre ambientes e de consumidores entre nuvens.

## Ativação por versão

Sem imagens configuradas não há job, web ou pool. Configurar `migrationImage`
com digest completo do repositório do ambiente e executar o job com sucesso
antes de promover o mesmo digest em `image`. Usar `appUrl` (origem HTTPS),
`emailFrom`, opcionalmente `legacyBuckets` (lista separada por vírgulas) e
`optionalSecrets` (array de nomes de segredos já populados). A web começa
exigindo autenticação IAM e escala de zero a duas instâncias por revisão.
`publicWeb=true` desativa a verificação de IAM para invocação e restringe o ingresso
externo ao balanceador no mesmo serviço. Confirmar que o acesso direto por
`run.app` permanece bloqueado. `workerCount` inicia em zero, sem token do Hatchet.
Só definir `workerCount=1` após drenar e parar o consumidor anterior e confirmar
a autorização da virada.
Validar a contagem real de instâncias e tarefas do Hatchet em cada etapa.

## Publicação e permissões

O workflow manual `gcp-build.yml` exige CI aprovada para o SHA de `main`.
O provedor GitHub valida os IDs do repositório e proprietário, a referência
do workflow, o evento e o ambiente `app-staging` ou `app-prod`.
O build só pode gravar no Artifact Registry do ambiente. Conferir o digest
no resumo da execução. Não expor passphrase, estado nem segredos de execução
ao build. Web e worker usam contas distintas. Só a do worker recebe a função
de consumidor de APIs para o OCR no Vision.

A promoção é administrativa e separada do build. Antes de automatizá-la,
isolar o estado de implantação por ambiente, usar outro provedor WIF preso ao
workflow de promoção e conceder acesso apenas aos serviços Cloud Run,
às contas de execução e à leitura de imagens do mesmo ambiente. Exigir
digest publicado para a revisão aprovada, serializar promoções e manter o
CD de origem suspenso durante a migração. Não atribuir à identidade de
promoção permissões de editar IAM, de criar provedores WIF ou de ler a
passphrase das stacks administrativas.

## Domínios e certificados

A stack `edge` exige a API do Certificate Manager. Inicialmente ela cria só
as autorizações DNS por projeto para os dois hosts, sem criar registros.
Ler os CNAMEs por `pulumi -C infra/gcp stack output dnsRecords --stack edge --json`.
Mantê-los publicados no DNS autoritativo para emissão e renovação. O TTL proposto
é de 600 segundos. Não trocar o registro A durante essa etapa.

Após confirmar os CNAMEs, incluir o ambiente na lista `certificates` da stack.
Conferir que o certificado gerenciado está `ACTIVE`. Só então, com a web do ambiente
implantada, incluir o ambiente na lista `routes` para configurar o balanceador
global com IPv4 único, redirecionamento HTTP para HTTPS, certificado por host e
backend de Cloud Run por ambiente sem cache de CDN. Iniciar com staging.
A configuração `publicWeb=true` limita o ingresso da internet ao balanceador.
Antes de trocar o A, validar TLS, sessão e respostas com o domínio real e
resolução local para o IP global. A troca de DNS depende da janela de virada.

## Corte direto e recuperação

Agendar manutenção por ambiente. Congelar escritas, drenar tarefas e parar o
consumidor AWS. Concluir a cópia e validar dados e recuperação independente no
GCP conforme o item de migração. Até a troca do A, qualquer falha exige abortar
a virada e validar a origem antes de retomá-la.

Trocar o A diretamente pelo IPv4 global do GCP. Manter a origem sem atendimento
e suspender escritas durante a propagação. Não usar ponte, proxy ou encaminhamento
de tráfego entre nuvens. Clientes com o IP antigo em cache podem ficar sem acesso.
Conferir A e AAAA nos servidores autoritativos e em resolvedores públicos, TLS e
respostas por host. Após a troca não há fallback para a AWS. Em falha, suspender
escritas e consumo, preservar dados e recuperar a revisão, o banco e os arquivos
no GCP. Reconciliar tarefas e efeitos externos antes de liberar o atendimento.

Após os dois cortes e os backups finais, confirmar a retirada dos workflows AWS
`deploy.yml`, `infra-apply.yml`, `infra-preview.yml` e `image-check.yml` da branch
principal. Nos workflows antigos, `CD_TARGET_ENVIRONMENT=paused` ainda permitia
ações manuais e previews de PR com acesso ao S3. Remover as
credenciais e variáveis exclusivas da AWS das automações e do ambiente de
migração, preservando os acessos do proprietário e as chaves de recuperação.
Verificar a independência da AWS em CI, publicação e runtime antes de informar
ao proprietário que pode desligá-la pessoalmente. Não excluir recursos AWS.

## Segredos da origem

O script `node infra/migration/runtime-secrets.mjs staging --check` verifica o
perfil AWS `lazuli-migration` e as chaves permitidas. Usar `--copy` apenas após
confirmar o ambiente. A cópia compara os valores em memória e recusa sobrescrever
um segredo divergente. Banco, CA, chave de mapa e configurações de URL seguem
o destino. Preservar o segredo de autenticação durante a migração de sessões.
Ao usar `prod`, as chaves opcionais de OpenAI e Anthropic também entram na lista.

Ativar as APIs de Maps JavaScript, Places (New), Address Validation e API Keys.
A chave de navegador gerada por Pulumi fica limitada a Maps JavaScript e ao
domínio HTTPS do ambiente. A versão do Secret Manager fica disponível apenas
à web entre as contas de execução. Chamadas de servidor usam a identidade web.

## Monitoramento e ensaio privado

A stack administrativa `notifications` gerencia o canal de e-mail. O arquivo
`$HOME/.config/lazuli/Pulumi.notifications.yaml` fica fora do repositório,
com modo 0600. Usar `--stack notifications --config-file "$HOME/.config/lazuli/Pulumi.notifications.yaml"`
em todos os comandos dessa stack. Informar `operationsEmail` pelo prompt de
`pulumi config set --secret`. Nunca gravar o endereço em argumentos, Git ou logs.
As stacks de aplicação e a compartilhada recebem apenas o ID numérico
`notificationChannel`. Sem esse ID não há alertas operacionais provisionados.

Para testar a entrega, habilitar temporariamente `testNotifications=true` na
stack administrativa, revisar o preview e aplicar. Aguardar a propagação da
política antes de registrar um evento sintético sem dados pessoais.

```sh
gcloud logging write lazuli-notification-test \
  '{"message":"TESTE Lazuli. Nenhum serviço falhou.","test":"delivery"}' \
  --project=united-bebop-515312-q5 --payload-type=json \
  --monitored-resource-type=global --severity=NOTICE
```

Confirmar a abertura do incidente de teste e o recebimento com o destinatário.
Remover a configuração temporária e conferir que o preview exclui apenas a
política de teste antes de reaplicar.

A stack `shared` observa CPU média do PostgreSQL acima de
80% durante dez minutos. As stacks da aplicação acompanham falhas de migração,
respostas HTTP 5xx e, quando o consumidor deve estar ativo, ausência de instâncias
e mensagens de falha nas tarefas. Testar cada política e a entrega ao canal em
staging antes da virada. Um processo em execução não garante conexão com o Hatchet.

No ensaio privado de 26/12/2026, o job `lazuli-staging-migrate-k6r2d` terminou
com sucesso. O serviço e o pool foram implantados pelo mesmo digest em
`Pulumi.staging.yaml`. O Cloud Run confirmou ambos prontos, o pool com contagem
manual zero e sem token Hatchet. O teste HTTP buscou apenas `GET /login` na URL
do serviço, sem cookies e sem seguir redirecionamentos. Sem identidade recebeu 403. Com token de identidade no cabeçalho `X-Serverless-Authorization` recebeu
200 e o HTML de login. Não houve envio de formulário, disparo de tarefas,
teste de autenticação de usuário ou troca de DNS nesse ensaio.

## Uploads grandes e compatibilidade de revisão

O [limite HTTP/1 do Cloud Run](https://cloud.google.com/run/quotas) é 32 MiB.
Para arquivos de até 50 MiB, a imagem web deve aceitar HTTP/2 sem TLS interno
na porta 8080. Incluir seu endereço completo com digest em `h2cImages` da stack
após validar a imagem. A lista só admite imagens do repositório do ambiente.
O Pulumi seleciona a porta `h2c`, 2 GiB e concorrência 2 para essas revisões.
Voltar a um digest anterior fora da lista recupera HTTP/1 e seu limite menor.
Não ativar h2c para uma imagem anterior sem suporte ao protocolo.

O [balanceador com NEG serverless](https://cloud.google.com/run/docs/configuring/http2)
usa a configuração do Cloud Run. Antes da virada, testar em staging com TLS e
HTTP/2 negociado, preservando o domínio e a origem. Com um usuário de teste
autorizado, enviar arquivo sintético válido de 50 MiB pela rota real, comparar
o tamanho e hash do download e remover o arquivo. Conferir a rejeição de um
arquivo de 50 MiB mais um byte. Repetir duas transferências simultâneas e
acompanhar memória da revisão. Um teste de acesso sem sessão só valida a
barreira de autorização.

## VM de produção

A configuração versionada habilita a VM somente em `prod`. A opção `productionVm=true` prepara
`lazuli-prod-vm` em `us-central1-a` (e2-medium, Ubuntu 24.04, pd-balanced de 30 GiB),
um grupo de instâncias sem reposição automática e um backend global HTTP com timeout
de 600 s. Essa etapa mantém a rota, o pool e os dados existentes. A VM tem proteção
contra exclusão. Remover a configuração da VM após criá-la pede destruição de
recursos e não é o procedimento de rollback.

Antes de provisionar, conferir as APIs de IAP, OS Login e IAM Credentials e o canal
`notificationChannel`. Restringir [IAP para SSH](https://cloud.google.com/iap/docs/using-tcp-forwarding),
OS Admin Login e uso da conta da VM aos administradores responsáveis. Tratar qualquer
acesso ao host como acesso aos dois processos de produção. A conta do host pode
baixar imagens do repositório de produção, gravar entradas no Cloud Logging do projeto
e gerar tokens temporários das contas web e worker. A conta de migração permanece
exclusiva do Job. O script de inicialização instala Docker e Compose, sem iniciar
a aplicação ou ler segredos.

```sh
# O preview com --config também grava o YAML local.
pulumi -C infra/gcp preview --stack prod --config productionVm=true --diff
```

Revisar o plano antes da aplicação autorizada. Conferir as saídas
`productionVmName`, `productionVmZone` e `productionVmBackend`. Aguardar
`/var/lib/lazuli/host-ready` via SSH por IAP. Instalar o isolamento de metadados
antes de iniciar contêineres. O IPv4 externo efêmero serve para saída. Conferir as
[regras efetivas](https://cloud.google.com/load-balancing/docs/firewall-rules)
inclusive as de maior prioridade. Só aceitar TCP 22 do IAP e 8181 dos proxies e
verificadores do Google. Manter DNS, TLS e o IPv4 global do balanceador.

Validar a candidata por túnel com o Host de produção e conferir HTTP 200 em
`/login`. Acompanhar a saúde do backend com
`gcloud compute backend-services get-health lazuli-prod-vm --global --project=united-bebop-515312-q5`.
Com `monitorProductionVmLogin=true` em `prod`, uma verificação HTTPS acompanha a
rota pública da VM a cada cinco minutos e alerta se pelo menos duas de três
localidades falharem. Outra política alerta para erros em
`lazuli-vm-worker` (tarefa com falha ou worker indisponível). O host envia apenas o
tipo do erro, sem conteúdo da tarefa. Testar a entrega dos dois alertas e conferir
a conexão no Hatchet separadamente. Se o host parar, ele não enviará logs.

O [script de inicialização](production-vm.ts) gerenciado pelo Pulumi configura o
download diário às 04h e a instalação às 04h30, no fuso `America/Sao_Paulo`.
Os timers do APT não recuperam uma execução perdida durante o expediente. O horário
define o início, sem garantir uma duração máxima. As atualizações de segurança
continuam habilitadas e podem reiniciar a web e o worker. Reavaliar a janela ao
alterar os agendamentos. Conferir a saúde do backend e o registro no Hatchet após
reinícios. Para aplicar uma alteração do script sem reiniciar a VM, revisar o
preview, aplicar a stack e, via IAP, executar `sudo google_metadata_script_runner startup`.
Conferir com `systemctl list-timers apt-daily.timer apt-daily-upgrade.timer` em UTC.

A stack `edge` usa `routeProductionVm=true`. Manter a revisão de recuperação do
Cloud Run compatível. A opção `publicWeb` de `prod` controla a invocação da web
antiga pelo balanceador. Ela não direciona tráfego para a VM. Ao suspender o acesso
à origem com `publicWeb=false`, o ingresso continua restrito ao balanceador e à
rede interna. Pontos que ainda usam a configuração anterior podem responder 403
até a propagação. Conferir o destino efetivo na métrica de requisições HTTPS,
por `backend_target_name`, além de verificar o mapa de URLs e o login.
O destino de staging deve permanecer no Cloud Run. Para voltar a web ao backend
anterior, reaplicar `edge` com `routeProductionVm=false` após verificar a revisão
compatível. A rota não controla o worker. Drenar o consumidor ativo e confirmar
sua desconexão antes de reativar o outro em qualquer sentido.

## HTTPS direto nas VMs

A decisão de usar Caddy direto substitui a exigência de entrada pelo balanceador
acima. Cada ambiente mantém seu próprio IP regional e seu próprio serviço
`lazuli-direct`, independente dos reinícios do Compose. A VM de produção atende
a web local em 8181. Em staging, somente o proxy e o worker ficam na e2-micro.
O proxy usa o VIP privado do Google com TLS e o nome do serviço Cloud Run.
Conferir esse nome ao recriar o serviço. Manter o ingresso restrito e mínimo zero.

1. Confirmar que `directHttpsIp` ainda corresponde ao IP da VM em cada ambiente.
   Promover via Pulumi em staging e prod. Abortar em caso de troca de VM ou IP.
2. Aplicar edge com `prepareDirectHttps`. Apenas a validação ACME em HTTP segue
   para as VMs. Conferir o redirecionamento das demais URLs e o HTTPS anterior.
3. Na revisão aprovada, executar `bash infra/deploy/gcp/direct/deploy.sh staging`.
   Em produção, a instalação do proxy do host não atualiza o Caddy interno.
   Na primeira troca, seguir a [ativação da VM](../deploy/gcp/README.md) na
   janela de manutenção. Confirmar o mesmo digest no host e no Job, suspender
   despachos e drenar tarefas antes de reiniciar a aplicação com
   `node infra/deploy/gcp/deploy-vm.mjs "$image" --worker-after-drain`.
   Conferir a saúde e um único consumidor antes de reabrir os despachos.
4. Executar `bash infra/deploy/gcp/direct/deploy.sh prod`. A instalação exige
   que o Caddy interno já confie no gateway Docker. Repetir após reconstrução
   do host ou atualização do Caddy. O serviço usa o binário da imagem implantada
   e guarda as chaves em diretório privado persistente. A renovação exige TCP 80.
5. Verificar os backends de validação, certificado e login com curl --resolve,
   origem e redirecionamentos. Antes do corte, testar a cadeia de proxies
   com `bash infra/deploy/gcp/direct/test-http.sh` e confirmar que o IP de um
   cliente externo chega à aplicação mesmo com um X-Forwarded-For forjado.
   Interromper se chegar o IP do gateway ou o IP forjado.
6. Trocar os registros A na GoDaddy, um por
   vez. Restaurar o IP global anterior em caso de falha. Preservar o balanceador
   até passar o TTL observado e validar o acesso público nos dois ambientes.
