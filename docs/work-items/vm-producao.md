# VM única de produção

Produção transferida em 27/12/2026 conforme a [ADR 0036](../decisions/0036-vm-unica-em-producao.md).
Web e worker de produção rodam na VM. Staging continua no Cloud Run.

## Capacidade e custo

Na consulta ao Monitoring após a migração, a janela de 12 horas tinha somente três
intervalos horários com requisições da web de produção (171 requisições, incluindo
testes). O maior p99 horário de memória foi 25,6% na web e 35% no worker. A amostra
não representa um mês letivo nem determina o pico de duas transferências autenticadas.

Estimativa em USD para 730 h em us-central1, sem descontos, franquias ou créditos.

| Recurso                                                                               | Mensal |
| ------------------------------------------------------------------------------------- | -----: |
| [Worker Pool](https://cloud.google.com/run/pricing) de produção, 1 vCPU e 1 GiB       |  32,79 |
| [e2-medium](https://cloud.google.com/products/compute/pricing/general-purpose), 4 GiB |  24,46 |
| [Disco balanceado](https://cloud.google.com/compute/disks-image-pricing) de 30 GiB    |   3,00 |
| [IPv4 externo em uso](https://cloud.google.com/vpc/network-pricing)                   |   3,65 |
| Total da VM                                                                           |  31,11 |

A diferença bruta de US$ 1,69 por mês soma-se ao consumo evitado da web. Conferir
tráfego, logs e custo operacional antes da virada. Durante o ensaio, a VM acrescenta
cerca de US$ 1,02 por dia. Banco, arquivos, staging e balanceador continuam cobrados.
Usar o balanceador existente mantém os certificados e permite trocar apenas a rota de
produção. Desligar o pool de staging fora dos testes reduziria mais o custo fixo, mas
interromperia tarefas agendadas. Manter sua escala até uma decisão separada.

## Aceite e reversão

- [x] Revisar o [preview de produção](../../infra/gcp/README.md#vm-de-produção).
      Confirmar APIs, IAM e capacidade do host. Provisionar sem alterar a rota nem o pool.
- [ ] Executar o [deploy da candidata](../../infra/deploy/gcp/README.md#vm-de-produção-atrás-do-balanceador)
      sem worker. Validar por IAP, inclusive após reboot. Testar negação de acesso à
      metadata da VM, à outra identidade, a staging e ao segredo de migração.
      Comprovar renovação de credenciais, TLS do banco e recuperação após falha.
- [ ] Ensaiar com dados e integrações isolados. Verificar login, cookies, SSE,
      dois uploads simultâneos de 50 MiB, download privado e hashes, rejeição de
      50 MiB + 1 byte, OCR e mapas. Medir memória conjunta, CPU, disco, conexões e
      tempo de recuperação. Testar alertas de 5xx, HTTPS e worker.
- [x] Na janela acordada, confirmar backup e compatibilidade da revisão anterior.
      Suspender despachos, drenar e zerar o pool de produção. Exigir zero consumidores
      no Hatchet antes de ativar o worker na VM. Validar um único consumidor, tarefa
      sintética, agendamentos, reconexão e efeito de interrupção sem duplicidade.
- [ ] Confirmar backend HEALTHY. Revisar o preview de edge com routeProductionVm=true.
      Alterar apenas o destino de produção. Confirmar TLS e login nos dois domínios,
      sessão, streaming e arquivos no destino. Manter DNS e a origem recuperável.
- [ ] Ensaiar retorno de edge ao backend anterior com routeProductionVm=false.
      Para devolver o worker, impedir reinício na VM e confirmar sua desconexão antes
      de restaurar workerCount=1. Preservar banco e objetos, reconciliar efeitos externos.
      Só avaliar remoção da origem após observar custos e estabilidade.

## Evidência da preparação em 26/12/2026

- Base `9503fb2a`. Sem aplicar alterações. As APIs de IAP, OS Login e IAM Credentials
  estavam habilitadas. Os dois domínios retornaram 200 em `/login` no IPv4 global e os
  dois pools tinham escala manual 1. Não houve acesso a dados de alunos.
- Previews sem a opção da VM mantiveram os recursos de prod, staging e edge. Com a
  opção habilitada em configuração temporária, o preview propôs 18 criações e
  manteve 55 recursos. O teste de troca e reversão usa mocks do Pulumi.
- O smoke Docker local usou a imagem de ensaio `lazuli-gcp:h2c-trial`, sem rede
  externa. O login retornou 200 e dois envios simultâneos de 50 MiB em base64 sem
  sessão retornaram 401. Pico de memória da web de 964 MiB, sem worker. O cliente
  Google Auth obteve um token sintético do broker em loopback. Isso não testa IAM
  nem as regras de rede da VM.

## Ensaio na candidata em 27/12/2026 (Brasília)

Provisionamos 16 recursos da candidata a partir de `9efa918c` com `productionVm=true`.
A verificação periódica do domínio público e seu alerta ficaram para a virada.
O preview seguinte manteve 71 recursos. Nenhuma troca de rota, DNS, banco, bucket
ou escala dos pools. Imagem de produção por digest `sha256:2607b6ce…`.

- O host iniciou com Docker e Compose e aceitou administração por IAP e OS Login.
  A API de permissões confirmou o isolamento entre as contas web e worker para
  segredos específicos e a negação do segredo de migração e da conexão de staging.
  A verificação não leu o conteúdo dos segredos.
- Em rede Docker interna sem rota externa, aplicamos as 126 migrações num PostgreSQL
  16 descartável. Usamos dados sintéticos, Hatchet Lite local, credenciais de teste e
  fake-gcs-server com TLS. A aplicação e o worker rodaram com limites de 2 GiB e 1 GiB.
- O login por senha retornou cookie Secure, HttpOnly e SameSite=Lax. Um anexo de
  50 MiB ficou inacessível antes do vínculo. Depois de criar a nota, o download
  privado sem cache conferiu por SHA-256. Sem sessão e após logout, recebemos 401.
  Dois uploads autenticados simultâneos de 50 MiB também passaram, com hashes
  conferidos no download. A aplicação rejeitou 50 MiB mais um byte com 400.
  Os picos dos contêineres nessa rodada foram 1.012 MiB na web e 481 MiB no worker.
- O PostgreSQL auxiliar do Hatchet Lite esgotou o limite inicial de 160 MiB.
  Aumentamos para 420 MiB. O primeiro tenant selecionado era interno e não tinha
  agendador. Descartamos suas duas tarefas sintéticas sem execução. No tenant
  `default`, confirmamos seis expressões cron e um consumidor com heartbeat recente.
  Duas solicitações da web produziram duas conclusões distintas e duas planilhas
  privadas. A segunda ficou em fila com o worker parado e terminou após sua volta.
  Acesso anônimo ou com cookie revogado retornou 403. Isso testa retomada da fila,
  sem comprovar recuperação de uma tarefa interrompida no meio da execução.
- Em ensaio separado, usamos o bootstrap do host, systemd, Compose e Caddy com
  configurações sintéticas, novas conexões externas da web bloqueadas e sem worker.
  A metadata direta ficou bloqueada e o SDK obteve uma credencial web temporária
  pelo broker. O backend isolado atingiu HEALTHY sem receber tráfego público.
- Após reiniciar a VM, o systemd subiu a web e o broker automaticamente. Confirmamos
  HTTP 200 em `/login`, o bloqueio da metadata, a emissão de credencial pelo SDK e a
  recusa de token ao worker desativado. Retiramos os serviços de teste, os dados,
  os contêineres e os volumes temporários. A VM ficou ligada, com Docker e a imagem
  por digest em cache. Sem aplicação ativa, o backend fica sem saúde até o deploy.
  As rotas públicas continuaram nos dois serviços Cloud Run com os pools em escala 1.

Antes da virada, validar a implantação pelo comando de promoção com Secret Manager,
Cloud SQL e GCS reais, sob autorização. Testar SSE, OCR, mapas, alertas e o tenant
Hatchet de destino separadamente. As provas com dados sintéticos não cobrem esses
serviços reais. Não usar a VM como destino da rota enquanto estiver sem aplicação.

## Validação das integrações reais em 27/12/2026

- Executamos o deploy da revisão `611cc36c` por IAP com a imagem da última migração
  de produção, sem alterar o Job ou o schema. A VM iniciou apenas a web. O serviço
  carregou a configuração do Secret Manager e respondeu 200 em `/login` localmente.
- No contêiner, o Prisma abriu uma transação somente leitura no Cloud SQL por IP
  privado. Conferimos a CA configurada, TLS 1.3, banco e papel de runtime de produção,
  sem consultar registros escolares.
- A API do Hatchet Cloud mostrou um consumidor ativo e nenhuma tarefa pendente ou
  em execução na consulta das últimas 24 horas. As rotas do balanceador continuavam
  nos backends Cloud Run. Os dois domínios responderam 200 em `/login` com TLS válido.
- A web enviou 50 MiB sintéticos ao bucket privado real e leu o objeto com o
  mesmo SHA-256. Conferimos `private, no-store`, acesso anônimo 403 e remoção.
  A consulta final encontrou zero objetos ativos no prefixo de prova. Mantivemos
  a política normal de recuperação de objetos excluídos.
- A partir da VM, Places, Address Validation e a consulta de coordenadas responderam
  para uma via pública brasileira. Vision reconheceu o texto sintético com credencial
  temporária da conta do worker. Esses testes não cobrem a interface do navegador.
- Confirmamos em transação somente leitura que o UUID sintético não existia na
  tabela de artefatos. A VM despachou uma única tarefa `table-export` no Hatchet
  Cloud. O consumidor existente devolveu `SKIPPED`, sem gerar arquivo. A nova
  consulta confirmou um consumidor e nenhuma tarefa em fila ou em execução.
- Durante a atualização automática do Ubuntu, o systemd parou e iniciou a web
  entre 03:24:54 e 03:25:05 de Brasília. A candidata se recuperou sem intervenção.
  O intervalo de 11 segundos entre eventos não mede indisponibilidade pública.
- Ao final, a candidata estava `HEALTHY`, com web ativa e worker desativado.
  Confirmamos as mesmas revisões do Cloud Run e escala manual 1 nos dois pools.
  Sem mudança de DNS ou rota. Continuam pendentes a validação do consumidor na
  VM após drenagem, SSE, entrega de alertas e recuperação de tarefa em execução.

## Virada em 27/12/2026 (horário de Brasília)

- A configuração do host no Pulumi passou a agendar o download às 04h e a instalação
  das atualizações às 04h30. Conferimos os dois timers na VM. O preview não substituiu
  a instância nem o disco.
- Em contêiner isolado na VM, o [teste de SSE](../../infra/deploy/gcp/smoke-vm-sse.sh)
  exigiu a leitura de cada trecho pelo cliente para liberar o próximo. O AI SDK, o
  transporte do Next e o Caddy entregaram os dois trechos antes do fim da resposta.
  O teste não usou uma conta real ou um provedor de IA.
- No [ensaio de recuperação](../../infra/deploy/gcp/smoke-vm-recovery.sh), interrompemos
  o worker isolado depois do upload e antes da publicação. Antecipamos o vencimento
  da reserva no banco de teste. O reenvio explícito marcou `EXPORT_INTERRUPTED`,
  removeu o objeto órfão e uma nova solicitação publicou uma única planilha.
- A política temporária do Pulumi abriu o incidente de teste às 11h56. O proprietário
  confirmou o recebimento por e-mail. Removemos a política de teste. A política
  permanente de HTTPS também detectou a indisponibilidade durante a manutenção.
- Conferimos backup bem-sucedido, mesma imagem por digest e filas vazias. Durante
  a suspensão da web antiga, o login de produção respondeu 403. Zeramos o pool
  pelo Pulumi e confirmamos ausência do token no modelo e zero consumidores no
  Hatchet. Só então ativamos o worker via deploy por IAP. Uma tarefa sintética
  retornou `SKIPPED` e o contêiner da VM registrou sua conclusão.
- A atualização de `edge` alterou apenas o mapa de URLs. Mantivemos DNS e certificados.
  Durante a propagação, restauramos `publicWeb=true` no backend anterior, com ingresso
  ainda limitado ao balanceador e à rede interna. O login público voltou a responder
  200 às 12h03. O acesso anônimo ao anexo retornou 401 e à exportação, 403.
- O Hatchet indicou um consumidor ativo, 14 ações registradas incluindo as seis
  periódicas, heartbeat recente e filas vazias. A VM confirmou PostgreSQL por TLS
  e OCR sintético com a identidade do worker. O pool de produção permanece em
  zero, disponível para reversão coordenada. Não reativar o pool enquanto o worker
  da VM estiver habilitado. Os previews finais de prod, edge e staging mostraram
  respectivamente 71, 19 e 55 recursos sem mudança.
- Às 12h06, a métrica HTTPS do balanceador já registrava respostas 200 de
  `lazuli-prod-vm`. No minuto encerrado às 12h07, as 12 respostas de produção
  vieram da VM, todas 200. Os dois domínios responderam 200 em `/login`.
  O Monitoring encerrou o incidente de HTTPS às 12h07min22s após a recuperação.
- Não induzimos erros 5xx nem parada do worker em produção. Não testamos a reversão
  ao vivo, uma sessão autenticada no domínio após a troca ou a execução de cada
  agendamento real. Os testes de sessão e streaming ocorreram em ambiente isolado.
- Após os ensaios, removemos da VM as imagens de PostgreSQL, Hatchet Lite e
  fake-gcs-server. Não restaram volumes ou redes dos testes. Os contêineres da web
  e do worker continuaram saudáveis.
