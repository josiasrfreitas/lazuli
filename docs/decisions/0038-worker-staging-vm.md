# Worker de staging em VM

Status: Accepted
Decision date: 2026-12-28
Supersedes: [0035](0035-migrar-infraestrutura-para-google-cloud.md) e [0036](0036-vm-unica-em-producao.md) apenas para o worker de staging
Superseded by: None
Source: Decisão do proprietário de usar a e2-micro para o worker e manter a web com mínimo zero
Implementation evidence: [Operação](../../infra/deploy/gcp/README.md#worker-de-staging-na-vm)

## Decisão

Executar somente o consumidor Hatchet de staging em uma e2-micro com 30 GB de
pd-standard em us-central1-a. Manter a web no Cloud Run com mínimo zero e o
Job de migração separado. Preservar a rota HTTPS, o banco, o bucket e o tenant.

## Consequências

O worker recebe tarefas agendadas mesmo quando não há tráfego HTTP. A franquia
compartilhada da conta pode cobrir a VM e o disco. O IPv4 de saída é cobrado.
A memória de 1 GiB e a CPU compartilhada limitam a capacidade. A web isolada
evita competição durante uploads. O worker tem limite de 640 MiB de RAM e o
host usa zram para comprimir páginas em memória. Conferir falhas, consumo e
tempo de execução de trabalhos pesados antes de ampliar a concorrência.
