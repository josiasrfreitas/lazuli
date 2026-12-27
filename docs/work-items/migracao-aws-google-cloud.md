# Migrar o Lazuli da AWS para o Google Cloud

Em andamento desde 26/12/2026. O proprietário autorizou a migração completa.
A [ADR 0035](../decisions/0035-migrar-infraestrutura-para-google-cloud.md) define a arquitetura.

## Resultado esperado

Operar staging e produção sem depender da AWS, preservando dados, arquivos, domínios,
autorização e processamento assíncrono. Reduzir o custo recorrente para o volume da escola.
Cada etapa exige evidência por ambiente, com data, revisão, resultado e pendências, sem
segredos ou dados pessoais. Registrar separadamente o que foi implementado, aplicado e testado.

## Preparação e critérios de aceite

- [ ] Inventariar recursos e dados reais, configurações, filas, DNS, custos AWS e dependências
      externas. Registrar versões ativas, digests, TTL, backups e responsáveis pela virada.
      Confirmar projeto, faturamento, APIs, cotas, localização e orçamento antes de provisionar.
- [ ] Comparar o custo mensal total com a AWS para a mesma carga, incluindo banco, backups,
      tráfego, imagens, domínio, observabilidade, OCR e mapas. Separar franquias e créditos
      temporários do preço cheio. Prever os custos transitórios de cópia e operação simultânea.
- [ ] Provisionar com Pulumi TypeScript, estado GCS privado, versionado e recuperável, separado do
      estado AWS. Proteger segredos e dados contra exclusão. Verificar que o preview não altera a
      AWS, aplicar primeiro em staging e confirmar novo preview sem mudanças inesperadas.
- [ ] Configurar GitHub Actions com Workload Identity Federation, restrições de repositório,
      revisão e ambiente, permissões mínimas e credenciais temporárias. Publicar imagem
      Linux amd64 no Artifact Registry e usar o mesmo digest aprovado na web, no worker e nas
      migrações de cada versão. Serializar deploys e impedir publicação concorrente na AWS.
- [ ] Isolar contas de serviço, versões no Secret Manager, bancos, usuários, buckets e tenants
      Hatchet. Testar negação cruzada e ausência de acesso do runtime ao segredo de migração.
      Validar o ambiente remoto antes de migrar e manter o ambiente local sem acesso à nuvem.
- [ ] Preparar Cloud SQL PostgreSQL 16 com conexão privada e criptografada, bancos distintos,
      usuários de aplicação e de migração separados, extensões compatíveis, backups por pelo
      menos sete dias e restauração testada em destino isolado. Executar Prisma em Cloud Run Job
      com o usuário de migração, sem seed, mantendo compatibilidade com a versão anterior.
- [ ] Validar Cloud Storage privado com acesso público bloqueado, chaves e conteúdo preservados,
      upload, download autorizado, recusa de acesso indevido, expiração e remoção pelo worker.
      Verificar o vínculo entre registros e objetos, inclusive arquivos em retenção.
- [ ] Substituir Textract e Amazon Location. Testar OCR com documentos sintéticos, revisão humana,
      busca de endereços brasileiros e mapa da escola, incluindo falhas e limites dos serviços.
      Verificar que o fluxo implantado não exige credenciais nem chamadas AWS.
- [ ] Testar web em Cloud Run com mínimo zero, limite de instâncias e conexões compatível com o
      banco. Validar domínio e TLS, sessão, autorização, e-mail, uploads e respostas em streaming.
      Preservar Resend, Sentry e isolamento da entrega de e-mail de staging.
- [ ] Manter um consumidor ativo em produção no Worker Pool e permitir zerar staging fora
      dos testes. Verificar execução real no Hatchet Cloud, geração de artefato, agendamento,
      reconexão e recuperação de tarefa interrompida. Registrar apenas identificadores mínimos e
      status. Impedir consumo simultâneo pela origem e pelo destino durante a transferência.
- [ ] Configurar Cloud Logging, Monitoring e alertas de orçamento. Testar alertas de erro HTTP,
      worker indisponível, falhas de tarefas e saturação do banco. Verificar ausência de dados
      pessoais e segredos nos logs e na telemetria.

## Ensaio, virada e recuperação

Por decisão do proprietário, a transição de cada ambiente termina na troca do registro A
para o IP do balanceador do GCP. Só é possível abortar antes dessa troca. Não criar ponte,
proxy, encaminhamento de tráfego entre nuvens ou fallback para a AWS. Planejar manutenção
durante a propagação do DNS. Clientes com o IP antigo em cache podem ficar sem acesso.

1. Ensaiar em staging com seus próprios dados. Avaliar inicialmente `us-central1` e uma
   instância compartilhada `db-f1-micro`. Medir partida a frio, latência a partir do Brasil,
   memória, conexões, carga simultânea da web e worker, tempo de restauração e custo.
   Ajustar capacidade e região conforme os resultados antes de produção. Registrar janela,
   tolerância de indisponibilidade e critérios de desempenho. Ensaiar a interrupção da virada
   antes da troca de DNS e a recuperação no GCP.
2. Preparar o destino sem tráfego público de usuários nem consumidores ativos. Conferir o TTL
   com antecedência e aguardar a expiração do valor anterior se houver redução. Realizar a
   cópia inicial protegida e preservar a origem. Bloquear escritas, inclusive uploads pendentes,
   drenar tarefas e parar consumidores antes da cópia final.
   Registrar tarefas pendentes e efeitos externos para evitar reenvio de e-mails e duplicações.
3. Gerar backup consistente e sincronizar o delta final, incluindo exclusões. Comparar contagens
   por tabela, sequências, integridade referencial, migrações, permissões, chaves, tamanhos e
   hashes dos objetos. Resolver divergências antes de liberar a escrita. Guardar manifestos e
   cópias temporárias com acesso restrito e prazo de remoção.
4. Antes de trocar o A, testar o destino com o domínio real e resolução local. Se falhar,
   manter o DNS original, isolar o destino e confirmar a integridade da origem antes de
   retomar o atendimento e o consumidor AWS. Só avançar com recuperação independente
   comprovada no GCP e autorização do proprietário.
5. Trocar o A diretamente para o balanceador do GCP. Manter a origem fora de serviço e
   as escritas suspensas durante a propagação. Conferir os servidores autoritativos e
   resolvedores públicos, HTTPS, autenticação e arquivos. Ativar apenas o worker de destino
   e liberar escritas após validação. Monitorar erros, filas, latência e integridade.
   Repetir em produção após aceite de staging.
6. Em falha após a troca, manter ou retomar a manutenção, suspender escritas e o worker
   afetado e preservar os dados mais recentes. Recuperar no GCP com revisão compatível
   ou restauração isolada. Reconciliar alterações, arquivos, exclusões e efeitos das tarefas
   antes de reabrir. Não repontar DNS nem reativar serviços na AWS.

## Ensaio de dados em 26/12/2026

A base do ensaio foi a revisão `9bb36f79` com as alterações locais da migração.
O registro operacional detalhado fica fora do repositório público.

- O [ensaio PostgreSQL local](../../infra/migration/postgres/README.md) passou com servidores
  descartáveis, TLS, destino vazio e detecção de divergências de linhas, sequências e FKs.
  Também validamos papéis sem superusuário, extensões e operações do runtime.
- O job de bootstrap de staging validou os acessos de migração e aplicação. A senha
  administrativa foi trocada e removemos o job, a identidade efêmera e o segredo temporário.
- A [transferência de objetos](../../infra/migration/storage/README.md) de staging passou
  pela simulação, cópia e nova verificação de chaves, tamanho, SHA-256 e metadados.
  Os arquivos referenciados estavam presentes no bucket esperado. Preservamos objetos sem
  referência identificada para avaliar finalidade e retenção antes de qualquer exclusão.
- Restauramos o PostgreSQL em transação, usando leitura na origem, TLS e túneis temporários,
  sem persistir o dump. A verificação independente confirmou contagens, hashes, sequências,
  versões de extensões e referências. O [comparador](../../infra/migration/postgres/checks.sql)
  validou a equivalência de restrições CHECK reformatadas e rejeitou uma alteração de limite.
  A aplicação tinha acesso de leitura e escrita, sem permissão para criar objetos no schema
  público nem assumir o papel de migração.

Os serviços da AWS continuaram ativos durante o ensaio. Antes da virada, congelar as escritas,
drenar filas e recapturar o PostgreSQL em destino vazio. A ferramenta de arquivos aceita
incrementos por novas chaves e interrompe em divergências ou extras. Se houver alterações ou
exclusões, copiar o conjunto atual completo para outro bucket privado vazio, verificar e
repontar a configuração de forma coordenada com o banco. Manter a cópia anterior isolada
até validar a recuperação no GCP, respeitando retenção e obrigações de remoção. Revalidar
referências e permissões antes de liberar tráfego.

## Critérios antes de o proprietário desligar a AWS

- [ ] Após congelar a origem, criar backup independente no GCP de cada banco e conjunto de
      arquivos, separado dos buckets de aplicação e das contas de runtime. Restringir acesso,
      criptografar, aplicar retenção e registrar geração, horário e checksums do inventário.
      Restaurar em ambiente isolado usando apenas recursos do GCP. Comparar schema, hashes,
      contagens, sequências e referências de arquivos e testar login e download autorizado.
      Registrar tempo de recuperação e aprovação do proprietário. Uma cópia de trabalho ou
      o status de sucesso de um backup automático não comprovam recuperação.
- [ ] Para todas as stacks do backend Pulumi da AWS, congelar as alterações e exportar o
      checkpoint final com segredos cifrados, sem `--show-secrets`. Guardar cópias versionadas
      e privadas fora do S3 e do repositório, com permissões administrativas separadas. Conferir
      checksums e testar leitura do estado em backend isolado sem aplicar mudanças. Garantir que
      as chaves necessárias continuarão disponíveis sem a AWS. Se o provedor de segredos ainda
      depender de KMS na AWS, resolver essa dependência e repetir o teste antes da baixa.
- [ ] Após os dois cortes e a conferência final dos backups, retirar os workflows de
      implantação, aplicação e preview AWS, inclusive em PRs. Remover credenciais e variáveis
      exclusivas da AWS das automações e do ambiente de migração. Preservar os acessos
      administrativos do proprietário e as chaves de recuperação dos arquivos cifrados.
      Confirmar que CI, build, publicação e operação não fazem chamadas à AWS.
- [ ] Validar serviços, DNS, filas, integrações, acessos e custos no GCP. Só então entregar
      ao proprietário as evidências e o inventário de recursos, dependências e cobranças
      residuais. O proprietário fará pessoalmente o desligamento total da AWS. A equipe
      de migração não deve excluir nenhum recurso AWS.

## Preparação de produção em 26/12/2026

- O bootstrap de produção usou a imagem do ensaio de staging. A rotação administrativa
  e a remoção dos recursos temporários terminaram. Com TLS, os logins de aplicação e
  migração funcionaram somente nos bancos dos respectivos ambientes. A base nova estava vazia.
- A simulação do dump de produção em fluxo passou com acesso de leitura. Nenhum restore de
  produção ocorreu nesta etapa. A disponibilidade de snapshots não comprova restauração.
- A ordem, os nomes e os checksums das migrações aplicadas conferiam com os `migration.sql`
  da revisão `9bb36f7998d34f8acc994ad6bdd0970c715f943d`. Não havia migração pendente,
  alterada ou revertida. Repetir a conferência se o código ou o histórico mudar até o corte.
- A simulação, a cópia e a nova verificação dos objetos de produção passaram sem divergência
  de SHA-256 ou de metadados. As referências ativas estavam presentes. Preservamos o estado
  das exclusões lógicas. Repetir o inventário com escritas suspensas antes da virada.
- Copiamos os checkpoints Pulumi da AWS com segredos cifrados e o metadado do backend para
  armazenamento privado e versionado no GCP. Conferimos tamanhos e SHA-256 após leitura.
  A exportação em backend local isolado reproduziu os recursos. Falta comprovar a recuperação
  dos segredos com a passphrase correta e atualizar o backup após alterações finais.

## Verificação da virada em 26/12/2026 (horário de Brasília)

- **Recuperação nos dois ambientes.** Com as origens congeladas, conferimos a paridade
  antes de novas escritas e restauramos os backups em clones privados no GCP. Removemos
  os clones após a validação. Os detalhes de recuperação permanecem no registro restrito.
- **Workers.** Após a parada dos consumidores anteriores, confirmamos um único worker
  do GCP por ambiente no Hatchet. Cada worker concluiu uma única tarefa `table-export`
  com UUID sintético inexistente. O resultado `SKIPPED` confirmou a consulta sem gerar
  arquivo ou enviar e-mail. Em ambos os ambientes o pool chegou ao estado pronto.
- **DNS e HTTPS.** Antes da troca, a origem de produção estava em manutenção. Após
  a troca, os servidores autoritativos e três resolvedores públicos apontaram os dois
  domínios para o balanceador do GCP. Nos dois ambientes, sem resolução forçada, o login
  respondeu com HTTP 200 e TLS válido. O acesso anônimo à exportação retornou HTTP 403.
- **Conferência final.** Confirmamos o sucesso dos backups do Cloud SQL. A restauração
  isolada de produção preservou as 126 migrações e as permissões. Após a troca pública,
  cada ambiente manteve um consumidor ativo e nenhuma tarefa em fila ou em execução
  na janela consultada.
- **Acesso privado em staging.** Com dados sintéticos, uma conta temporária de professor
  sem turmas entrou por senha e baixou seu próprio anexo. O conteúdo conferiu por SHA-256
  e a resposta impediu cache compartilhado. Antes do login e após sair, a mesma URL
  retornou HTTP 401. A conferência final encontrou zero registros de teste e nenhum
  objeto ativo da prova. A política de recuperação de objetos excluídos foi preservada.
- **Recuperação do Pulumi.** Reciframos cópias isoladas das configurações e dos últimos
  checkpoints das cinco stacks de origem com Cloud KMS. A validação independente recuperou
  as cinco stacks sem a passphrase antiga. Os originais ficaram intactos. O histórico
  anterior ainda depende da passphrase original. Preservar a chave no GCP e os meios de
  recuperação do proprietário. A operação não autoriza a exclusão de recursos na AWS.
