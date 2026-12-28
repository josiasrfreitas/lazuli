# Executar a aplicação de produção em uma VM

Status: Accepted
Decision date: 2026-12-26
Supersedes: [0035](0035-migrar-infraestrutura-para-google-cloud.md) somente quanto à execução da web e do worker de produção
Superseded by: [0038](0038-worker-staging-vm.md) para o worker de staging
Source: Decisão do proprietário em 26/12/2026
Implementation evidence: [Item de trabalho](../work-items/vm-producao.md)

## Decisão

Concentrar a web e o consumidor Hatchet de produção em uma VM do Compute Engine,
sem Tailscale. Manter os processos, permissões e credenciais separados. A
[fronteira do worker](0003-background-work-boundary.md) continua válida.
Staging mantém a web e o Worker Pool no Cloud Run.

Preservar Pulumi, Cloud SQL, Cloud Storage privado e o isolamento entre ambientes
da ADR 0035. O disco da VM deve ser descartável sem perda de dados da escola.

## Consequências

O baixo volume permite avaliar a consolidação, mas a economia depende do uso.
Produção perde a escala automática da web. Falha, atualização ou falta de memória
no host pode interromper os dois processos. A operação passa a incluir correções do
sistema, controle de capacidade, monitoramento e ensaio de reconstrução do host.
