# Notas com dono tipado e arquivos privados

Status: Accepted
Decision date: 2026-12-17
Supersedes: None
Superseded by: None
Implementation evidence: [schema](../../packages/db/prisma/schema.prisma), [acesso](../../packages/auth/src/capabilities.ts), [notas](../../packages/api/src/notes/router.ts), [arquivos](../../packages/api/src/files/store.ts), [limpeza](../../packages/worker-handlers/src/file-cleanup.ts)

## Contexto

Alunos, turmas e planos de turma precisam de anotações com histórico. O acesso ao texto, aos anexos e à própria existência da nota deve acompanhar a permissão atual. Uma referência livre por tipo e identificador deixaria a integridade a cargo de cada consumidor.

## Decisão

Uma nota tem exatamente um dono. Chaves estrangeiras e uma restrição no PostgreSQL garantem essa regra. A publicação da turma preserva as notas do plano por referência. Um sinal de risco pode apontar para uma revisão do mesmo aluno. A retirada do sinal e a exclusão lógica da nota são independentes.

A autorização usa o assunto atual inclusive para versões anteriores, contagens, referências e downloads. O mapa fica em `@lazuli/auth/capabilities`. A mudança de assunto exige acesso a ambos. Só o autor com acesso ou a administração pode alterar ou excluir. Docentes, chat e CLI ficam fora. Nenhum texto, nome de arquivo ou anexo entra no catálogo de agentes da [ADR 0033](0033-camada-de-dados-para-agentes.md).

Cada escrita compara a versão esperada e registra a revisão na mesma transação. A primeira revisão importada conserva o texto literal, sem autoria ou data do fato. A interface deve tratá-la como texto simples. A data de criação técnica segue a [ADR 0011](0011-use-a-common-domain-record-lifecycle.md).

O servidor guarda a nota sem aparar espaços ou interpretar a sintaxe. Recusa apenas texto vazio ou composto só de espaços em branco, mais de 20.000 caracteres ou presença do caractere nulo. O editor antigo envia `null` para limpar o campo.

A exibição é responsável pela segurança. Somente negrito, itálico, listas e quebras de linha recebem formatação. Todo o restante, inclusive HTML, links, imagens, títulos e blocos de código, aparece como texto literal escapado. A tela deve construir nós de texto e elementos permitidos, sem injetar HTML, executar scripts, abrir links ou carregar recursos do corpo da nota. O contrato vale também para prévias e histórico.

O registro de arquivo controla a chave privada, o remetente, o hash e o prazo. Cada consumidor define uma relação tipada e autoriza cada leitura. O vínculo é confirmado na transação do consumidor. O worker reserva as remoções vencidas, repete falhas e apaga os bytes no armazenamento da [ADR 0025](0025-use-aws-for-managed-infrastructure.md). Arquivos desvinculados podem ser recuperados por 30 dias. Depois da remoção ficam apenas registros técnicos sem nome original ou hash.

## Consequências

Um novo dono requer uma FK e a revisão da restrição. Um novo assunto requer decisão de permissão no código. As tabelas de documentos e comprovantes continuam independentes.

O editor antigo só alcança a nota Geral vinculada ao perfil. Exclusão ou mudança de assunto desfaz esse vínculo na mesma transação. A marca de importação permanece mesmo após exclusão para impedir que o texto congelado reapareça. Durante a transição, apenas `students.updateNotes` mantém a permissão anterior e aceita chamadas sem versão. A retirada dessa compatibilidade depende do encerramento das sessões antigas.
