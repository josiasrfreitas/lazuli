# Migrar infraestrutura para Google Cloud

Status: Accepted
Decision date: 2026-12-26
Supersedes: [0025](0025-use-aws-for-managed-infrastructure.md)
Superseded by: [0036](0036-vm-unica-em-producao.md) apenas para web e worker de produção e [0038](0038-worker-staging-vm.md) para o worker de staging
Source: Decisão do proprietário em 2026-12-26, [item de migração](../work-items/migracao-aws-google-cloud.md)
Implementation evidence: Acompanhar pelo item de migração. A decisão por si só não comprova a transferência.

## Contexto

O proprietário decidiu migrar os recursos e integrações AWS do Lazuli para o Google Cloud.
O baixo volume da escola favorece reduzir custos fixos onde a carga permite. A web pode ficar
ociosa entre solicitações. O worker precisa continuar recebendo tarefas e executando agendamentos.

## Decisão

Usar Google Cloud para a infraestrutura gerenciada e manter Pulumi, conforme a
[ADR 0013](0013-use-gcp-and-pulumi-for-managed-infrastructure.md). A web usa Cloud Run com
mínimo zero. O worker consome tarefas do Hatchet Cloud em Cloud Run Worker Pools, preservando
a [ADR 0003](0003-background-work-boundary.md). Os processos continuam separados.

Usar Cloud SQL para PostgreSQL e Cloud Storage para objetos privados. Os registros de alunos,
as chaves e os metadados dos arquivos permanecem no PostgreSQL. A aplicação autoriza cada
acesso e concentra as operações de objetos em [packages/storage](../../packages/storage/).
As regras de acesso, retenção e remoção da [ADR 0034](0034-notas-e-arquivos-privados.md)
continuam válidas com o novo provedor.

## Consequências

Separar dados, credenciais e permissões de staging e produção. Manter o desenvolvimento local
isolado por workspace, sem credenciais de nuvem. O serviço local compatível com S3 pode continuar
atendendo esse contrato. Durante a transição, preservar a capacidade de voltar à AWS.
Região, capacidade, custos e critérios de virada pertencem ao item de migração.
