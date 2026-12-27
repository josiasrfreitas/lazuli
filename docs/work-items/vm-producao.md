# VM única de produção

Em preparação conforme a [ADR 0036](../decisions/0036-vm-unica-em-producao.md).
O código habilita uma candidata opcional. A produção continua no Cloud Run.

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

- [ ] Revisar o [preview de produção](../../infra/gcp/README.md#vm-candidata-de-produção).
      Confirmar APIs, IAM e capacidade do host. Provisionar sem alterar a rota nem o pool.
- [ ] Executar o [deploy da candidata](../../infra/deploy/gcp/README.md#vm-de-produção-atrás-do-balanceador)
      sem worker. Validar por IAP, inclusive após reboot. Testar negação de acesso à
      metadata da VM, à outra identidade, a staging e ao segredo de migração.
      Comprovar renovação de credenciais, TLS do banco e recuperação após falha.
- [ ] Ensaiar com dados e integrações isolados. Verificar login, cookies, SSE,
      dois uploads simultâneos de 50 MiB, download privado e hashes, rejeição de
      50 MiB + 1 byte, OCR e mapas. Medir memória conjunta, CPU, disco, conexões e
      tempo de recuperação. Testar alertas de 5xx, HTTPS e worker.
- [ ] Na janela acordada, confirmar backup e compatibilidade da revisão anterior.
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
