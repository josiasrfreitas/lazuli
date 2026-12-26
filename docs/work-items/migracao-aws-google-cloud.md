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

## Ensaio, virada e reversão

1. Ensaiar em staging com seus próprios dados. Avaliar inicialmente `us-central1` e uma
   instância compartilhada `db-f1-micro`. Medir partida a frio, latência a partir do Brasil,
   memória, conexões, carga simultânea da web e worker, tempo de restauração e custo.
   Ajustar capacidade e região conforme os resultados antes de produção. Registrar janela,
   tolerância de indisponibilidade e critérios de desempenho. Ensaiar a reversão.
2. Preparar o destino sem tráfego público de usuários nem consumidores ativos. Reduzir o TTL
   com antecedência, realizar cópia inicial protegida e preservar a origem. Bloquear escritas,
   inclusive uploads pendentes, drenar tarefas e parar consumidores antes da cópia final.
   Registrar tarefas pendentes e efeitos externos para evitar reenvio de e-mails e duplicações.
3. Gerar backup consistente e sincronizar o delta final, incluindo exclusões. Comparar contagens
   por tabela, sequências, integridade referencial, migrações, permissões, chaves, tamanhos e
   hashes dos objetos. Resolver divergências antes de liberar a escrita. Guardar manifestos e
   cópias temporárias com acesso restrito e prazo de remoção.
4. Repetir em produção após aceite de staging. Validar em manutenção o destino, trocar DNS,
   conferir HTTPS e autenticação, ativar apenas o worker de destino e liberar escritas.
   Manter a origem sem escritas durante a propagação. Monitorar erros, filas, latência,
   conexões e integridade. Preservar imagens, segredos, estados e recursos AWS para retorno.
5. Em falha de integridade, isolamento, autenticação, processamento ou desempenho fora do
   acordado, suspender a virada. Antes da primeira escrita no destino, restaurar o roteamento e
   retomar a origem. Após qualquer escrita, congelar ambos os lados, parar o worker, preservar
   o destino e reconciliar banco, arquivos, exclusões e tarefas de volta à AWS. Validar os dados
   e a compatibilidade do schema antes de reativar a origem. Se a reconciliação falhar, manter
   manutenção até recuperar os dados. Uma troca de DNS sozinha perderia alterações.
6. Encerrar a janela de reversão após validar os critérios nos dois ambientes e a restauração.
   Registrar custos medidos e evidências. Só então desativar os recursos AWS em ordem de
   dependência, preservando backups exigidos e o estado até concluir a baixa. Revogar acessos,
   retirar automações antigas, conferir cobranças residuais e atualizar os guias operacionais.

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
durante a janela de retorno, respeitando retenção e obrigações de remoção. Revalidar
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
- [ ] Validar serviços, DNS, filas, integrações, acessos e custos no GCP e encerrar a janela
      de retorno com o proprietário. Entregar o inventário final de recursos, dependências
      e cobranças. A desativação da AWS fica a cargo do proprietário.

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
