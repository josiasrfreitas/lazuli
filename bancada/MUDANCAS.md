# Rodadas da bancada

- 15/12, conversa inicial, SQL, sete respostas. Uma leitura de turma retornou as 12 turmas da terça. O modelo dividiu por 100 um saldo já em reais.
- RELÂMPAGO 1, SQL, 15/20, 7/10 conversas. Primeira medição com 151 consultas, indicadores e cálculo. Falharam a identificação entre aluno e pagador homônimos e a publicação da rematrícula. Uma contagem igual à referência teve avaliação parcial. Sem base anterior da bancada para medir regressão.

## Cálculo 1 · Relâmpago L05 e L08

SQL acertou 3 de 4 e errou a conversão do saldo de R$ 10.120,00 para R$ 101,20. Passos acertaram 2 de 4 e recusaram ambos os turnos de frequência antes de calcular. As seis chamadas de cálculo concluíram sem erro. Para evitar a conversão em dobro, somas simples preservam a unidade mesmo com nome novo. A regressão passou nos dois motores. Pivôs informam rótulos também nos filtros. Ainda falta medir o efeito no chat e possíveis regressões.

- 18:32:11 UTC · prod relampago · Produção, corrigir recorte e só nomes · 3/20. Corrigidas nenhuma. Regressões L05.1, L10.1.

- 18:32:49 UTC · sql relampago · Referência SQL c4b03a3d0 · 17/20. Corrigidas L05.2. Regressões nenhuma.

- 18:33:24 UTC · steps relampago · Referência passos c4b03a3d0 · 14/20. Corrigidas L08.1, L08.2. Regressões nenhuma.

- 18:34:07 UTC · ladder relampago · Cálculo com passos e SQL por motivo, exemplos curtos · 15/20. Corrigidas nenhuma. Regressões nenhuma.

- 18:34:31 UTC · prod relampago · Releitura corrigida, ignorar dígitos de data e turma · 3/20. Corrigidas nenhuma. Regressões L05.1, L10.1.

- 18:34:36 UTC · steps relampago · Releitura corrigida, ignorar dígitos de data e turma · 15/20. Corrigidas L03.2. Regressões nenhuma.

- 18:34:42 UTC · sql relampago · Releitura corrigida, ignorar dígitos de data e turma · 18/20. Corrigidas L03.2. Regressões nenhuma.

- 18:34:59 UTC · sql relampago · Leituras completas e referências de pessoas e valores · 16/20. Corrigidas L04.1, L04.2. Regressões L05.1, L09.1, L09.2.

- 18:34:59 UTC · ladder relampago · Releitura corrigida, ignorar dígitos de data e turma · 16/20. Corrigidas L03.2. Regressões nenhuma.

- 18:35:30 UTC · prod rapida · Primeiras 12 cegas, produção · 1/105. Corrigidas nenhuma. Regressões nenhuma.

- 18h38 UTC · Recálculo sem modelo das dez gravações do RELÂMPAGO. A comparação local separa datas, códigos e bases de cálculo de quantidades, além de conferir listas em qualquer ordem. Concordância com leitura manual em 48/48. A rodada SQL 1797359640240 passou de 16 para 19/20, corrigindo L03.2, L09.1 e L09.2. Só L05.1 regrediu. Os tempos antigos não eram exclusivos e foram retirados do placar.

- 18:01:20 UTC · sql relampago · Nomes exibíveis por papel e distinção de datas contratuais · 13/20. Corrigidas nenhuma. Regressões L01.1, L01.2, L01.3, L05.2, L09.1, L09.2.

- 18:02:28 UTC · sql relampago · Nomes por papel e datas de contratos sem limite de bytes de produção · 20/20. Corrigidas L01.1, L01.2, L01.3, L05.1, L05.2, L09.1, L09.2. Regressões nenhuma.

- 18:02:38 UTC · sql relampago · Nomes por papel e datas de contratos sem limite de bytes de produção · 18/20. Corrigidas nenhuma. Regressões L02.1, L02.2.

- 18:02:48 UTC · sql relampago · Nomes por papel e datas de contratos sem limite de bytes de produção · 20/20. Corrigidas L02.1, L02.2. Regressões nenhuma.

- 18:04:56 UTC · sql relampago · Normalizar hora da grade antes de comparar · 20/20. Corrigidas nenhuma. Regressões nenhuma.

- 18:05:11 UTC · sql relampago · Normalizar hora da grade antes de comparar · 20/20. Corrigidas nenhuma. Regressões nenhuma.

- 18:05:20 UTC · sql relampago · Normalizar hora da grade antes de comparar · 20/20. Corrigidas nenhuma. Regressões nenhuma.

- 18:09:26 UTC · ladder rapida · Significado das leituras e relatórios, filtros e corte · 14/105. Corrigidas nenhuma. Regressões nenhuma.

- 18:14:51 UTC · ladder rapida · Assistente com memória de pessoas, esclarecimento de filtros e leituras simultâneas · 41/105. Corrigidas A7.1, A7.2, A7.6, A7.7, C1.3, D1.3, D2.1, D2.2, D2.7, F1.1, F1.2, F1.5, F2.1, F2.2, S1.1, S1.7, S1.9, S3.1, S3.2, S3.3. Regressões P3.9, C8.7, F1.3, F2.4.

- 18:17:22 UTC · ladder rapida · Categorias explícitas e listas financeiras. Despesas só em fixtures, produção requer aval do dono · 41/105. Corrigidas A6.1, P3.1, P3.3, C8.1, C8.2, C8.3, C8.4, C8.7, D1.1, D2.5, F1.6. Regressões A7.6, A7.8, P3.6, C1.4, D1.7, D2.2, D2.6, D2.7, F1.5, S1.9, S3.1.

- 18:21:03 UTC · ladder rapida (paralelo) · Cálculo com filtros e nomes de tabelas explícitos · 43/105. Corrigidas A6.7, A6.9, C1.1, D1.7, D2.2, F1.3, F1.7, F2.3, S1.8, S1.9, S3.1, S3.8. Regressões A6.1, P3.1, C1.5, C8.2, C8.3, C8.4, C8.7, D1.8, D2.5, F1.6, S3.3.

- 18:26:51 UTC · ladder rapida (paralelo) · Esquemas das 25 listas, SQL sem justificativa obrigatória e datas intactas · 66.5/105. Corrigidas A7.3, A7.5, A7.6, A6.1, A6.6, A6.8, P3.6, P7.1, P7.2, P7.5, C1.2, C1.4, C1.5, C1.6, C1.7, C1.8, C8.2, C8.3, C8.4, C8.6, C8.7, C8.8, D1.2, D1.6, D1.8, D1.9, D2.5, D2.6, D2.7, F1.4, F1.5, F1.6, F1.8, F1.9, F2.4, F2.5, F2.9, S1.2, S3.3, S3.4. Regressões A7.7, A6.9, P3.3, P3.5, C8.1, D1.5, S1.7, S1.9, S3.8.

- 18:29:06 UTC · ladder rapida (paralelo) · Vocabulário da escola e retomada de filtros, low · 80/105. Corrigidas A7.8, A6.5, P3.1, P3.8, P3.9, C8.1, C8.5, D1.4, D1.5, D2.4, F2.6, F2.7, F2.8, S1.5, S1.6, S1.7, S1.9, S3.5, S3.6, S3.7, S3.8. Regressões A6.7, P7.1, P7.2, D1.2, D1.9, F1.8, F2.4, F2.5, F2.9.

- 18:33:16 UTC · ladder rapida (paralelo) · Mesmo glossário, raciocínio medium · 95/105. Corrigidas A7.7, A6.4, A6.7, A6.9, P3.2, P3.3, P3.4, P3.5, P7.1, P7.2, P7.4, P7.6, P7.8, P7.9, D1.2, D1.9, D2.3, F1.8, F2.4, F2.5, S1.3, S1.4. Regressões A7.5, A7.6, P3.8, D1.6, S3.8.

- 18:37:23 UTC · ladder rapida (paralelo) · Só voz Lápis sobre 18720fcf6, low · 79.5/105. Corrigidas D1.6, F2.9. Regressões A7.3, A7.7, A6.4, P7.1, P7.2, P7.4, P7.5, P7.6, P7.8, P7.9, C1.4, D1.9, D2.3, F2.4, F2.5, S1.3, S1.4, S1.5, S1.6, S3.6.

## Régua Astra de 16/12

Carga docente passou a contar a união dos intervalos por dia. Em 15/12 as três reposições de Lucas coincidem com uma aula das 19h às 20h30, portanto a noite soma 1h30. A semana de Juliana inclui um teste de 45 minutos. Na escrita, nove dos 187 alunos avançaram de estágio e têm outra nota do primeiro bloco. Parear a mesma avaliação dá média 72,61. Misturar por aluno dá 72,55 e recebe meio ponto se a conclusão se mantiver e o recorte não for informado. As releituras usam os registros salvos, com amostras das chamadas a partir de 1797445161399.

- 18:44:48 UTC · ladder rapida (paralelo) · c1f0f04e9 Lápis com correções agrupadas, medium · 92.5/105. Corrigidas A7.3, A7.9, A6.2, A6.4, P7.1, P7.2, P7.4, P7.6, P7.7, P7.8, P7.9, C1.4, D1.9, D2.3, F2.4, F2.5, S1.3, S1.4, S1.5, S1.6, S3.6. Regressões A6.7, A6.9, P3.9, F2.8, F2.9.

- 18:48:28 UTC · ladder rapida (paralelo) · c1f0f04e9 Lápis com correções agrupadas, medium · 87/105. Corrigidas A7.7, A6.3, P3.7, F2.8, F2.9. Regressões A7.9, A6.4, A6.8, P7.4, P7.6, P7.8, P7.9, C1.7, F1.7, F1.8, S3.2, S3.7.

- 18:52:40 UTC · ladder rapida (paralelo) · c1f0f04e9 Lápis com correções agrupadas, medium · 92/105. Corrigidas A7.5, A7.6, A6.8, P3.9, F1.7, F1.8. Regressões P3.7, P7.1, P7.2.

- 18:54:07 UTC · ladder rapida (paralelo) · c1f0f04e9 Lápis com correções agrupadas, low · 82.5/105. Corrigidas A6.7, A6.9, P7.1, P7.2, C1.7, S3.2, S3.7, S3.8, S3.9. Regressões A7.5, A7.6, A6.3, P3.2, P3.9, C1.1, C1.4, D1.5, D1.9, D2.3, D2.4, D2.5, F1.7, F1.8, F2.4, F2.5, S1.4.

- 18:55:44 UTC · ladder rapida (paralelo) · c1f0f04e9 Lápis com correções agrupadas, low · 80.5/105. Corrigidas A7.4, P3.2, P3.7, C1.1, D1.5, D1.9, D2.3, D2.4, D2.5, S1.4. Regressões A6.2, A6.9, P7.1, P7.2, C1.7, C8.2, D1.7, F2.6, S3.5, S3.6, S3.7, S3.8, S3.9.

- 18:57:11 UTC · ladder rapida (paralelo) · c1f0f04e9 Lápis com correções agrupadas, low · 85.5/105. Corrigidas A6.2, A6.3, P7.6, C1.4, C1.7, C8.2, D1.7, F2.6, S3.5, S3.6, S3.8. Regressões A7.4, A6.6, P3.7, C1.1, D2.5, F1.9, F2.8.

- 18:57:36 UTC · ladder relampago (paralelo) · c1f0f04e9 Lápis com correções agrupadas, medium · 18/20. Corrigidas L04.1, L04.2, L09.2. Regressões L02.1.

- 18:58:00 UTC · ladder relampago (paralelo) · c1f0f04e9 Lápis com correções agrupadas, medium · 18/20. Corrigidas nenhuma. Regressões nenhuma.

- 19:02:46 UTC · ladder relampago (paralelo) · dc10e2fed low, estados explícitos e identidades separadas · 18/20. Corrigidas L02.1, L09.1. Regressões L04.1, L04.2.

- 19:03:07 UTC · ladder relampago (paralelo) · dc10e2fed low, estados explícitos e identidades separadas · 18/20. Corrigidas nenhuma. Regressões nenhuma.

- 19:03:29 UTC · ladder relampago (paralelo) · dc10e2fed low, estados explícitos e identidades separadas · 17.5/20. Corrigidas nenhuma. Regressões L01.2.

- 19:11:14 UTC · ladder relampago (paralelo) · 3cc34bada low, resolução isolada de nomes e vínculos · 20/20. Corrigidas L01.2, L04.1, L04.2. Regressões nenhuma.

- 19:11:24 UTC · ladder relampago (paralelo) · 3cc34bada low, resolução isolada de nomes e vínculos · 20/20. Corrigidas nenhuma. Regressões nenhuma.

- 19:11:41 UTC · ladder relampago (paralelo) · 3cc34bada low, resolução isolada de nomes e vínculos · 19/20. Corrigidas nenhuma. Regressões L08.2.

- 19:17:22 UTC · ladder relampago (paralelo) · 7464e4b5e low, cobertura herdada nos dois motores · 19.5/20. Corrigidas L08.2. Regressões L01.2.

- 19:17:38 UTC · ladder relampago (paralelo) · 7464e4b5e low, cobertura herdada nos dois motores · 19.5/20. Corrigidas nenhuma. Regressões nenhuma.

- 19:17:50 UTC · ladder relampago (paralelo) · 7464e4b5e low, cobertura herdada nos dois motores · 20/20. Corrigidas L01.2. Regressões nenhuma.

- 19:23:31 UTC · ladder relampago (paralelo) · 3f8df6250 low, lista preservada ao restringir recorte · 19/20. Corrigidas nenhuma. Regressões L01.2.

- 19:23:45 UTC · ladder relampago (paralelo) · 3f8df6250 low, lista preservada ao restringir recorte · 20/20. Corrigidas L01.2. Regressões nenhuma.

- 19:23:54 UTC · ladder relampago (paralelo) · 3f8df6250 low, lista preservada ao restringir recorte · 20/20. Corrigidas nenhuma. Regressões nenhuma.

- 19:35:00 UTC · ladder relampago (paralelo) · a67a4c1c4 low, saldos exclusivos, matrícula, entrada, parcelas, totais, transcrição · 20/20. Corrigidas nenhuma. Regressões nenhuma.

- 19:35:12 UTC · ladder relampago (paralelo) · a67a4c1c4 low, saldos exclusivos, matrícula, entrada, parcelas, totais, transcrição · 20/20. Corrigidas nenhuma. Regressões nenhuma.

- 19:35:22 UTC · ladder relampago (paralelo) · a67a4c1c4 low, saldos exclusivos, matrícula, entrada, parcelas, totais, transcrição · 20/20. Corrigidas nenhuma. Regressões nenhuma.

- 19:57:47 UTC · ladder relampago (paralelo) · 12c01be65 low, contexto com primeiro quadro, colunas de nome, bloqueio de duplicação e divisão real · 19/20. Corrigidas nenhuma. Regressões L09.1.

- 19:57:58 UTC · ladder relampago (paralelo) · 12c01be65 low, contexto com primeiro quadro, colunas de nome, bloqueio de duplicação e divisão real · 20/20. Corrigidas L09.1. Regressões nenhuma.

- 19:58:15 UTC · ladder relampago (paralelo) · 12c01be65 low, contexto com primeiro quadro, colunas de nome, bloqueio de duplicação e divisão real · 19/20. Corrigidas nenhuma. Regressões L09.1.

- 20:10:26 UTC · ladder relampago (paralelo) · 0f7c97371 low, separa registro e dias da grade e inclui estágio da origem · 20/20. Corrigidas L09.1. Regressões nenhuma.

- 20:10:36 UTC · ladder relampago (paralelo) · 0f7c97371 low, separa registro e dias da grade e inclui estágio da origem · 20/20. Corrigidas nenhuma. Regressões nenhuma.

- 20:10:50 UTC · ladder relampago (paralelo) · 0f7c97371 low, separa registro e dias da grade e inclui estágio da origem · 20/20. Corrigidas nenhuma. Regressões nenhuma.

- 20:34:54 UTC · ladder relampago (paralelo) · 5158d0c72 low, vocabulário escolar, grupos e filtros de nomes na turma atual · 20/20. Corrigidas nenhuma. Regressões nenhuma.

- 20:35:05 UTC · ladder relampago (paralelo) · 5158d0c72 low, vocabulário escolar, grupos e filtros de nomes na turma atual · 20/20. Corrigidas nenhuma. Regressões nenhuma.

- 20:35:19 UTC · ladder relampago (paralelo) · 5158d0c72 low, vocabulário escolar, grupos e filtros de nomes na turma atual · 18/20. Corrigidas nenhuma. Regressões L09.1, L09.2.

- 20:36:46 UTC · ladder relampago (paralelo) · 94947977a low, dias da turma sem dia do registro · 20/20. Corrigidas L09.1, L09.2. Regressões nenhuma.

- 20:37:46 UTC · ladder relampago (paralelo) · 94947977a low, dias da turma sem dia do registro · 20/20. Corrigidas nenhuma. Regressões nenhuma.

- 20:37:55 UTC · ladder relampago (paralelo) · 94947977a low, dias da turma sem dia do registro · 20/20. Corrigidas nenhuma. Regressões nenhuma.

- 20:53:37 UTC · ladder relampago (paralelo) · f01977ca6 low, referências e colunas de estágio · 20/20. Corrigidas nenhuma. Regressões nenhuma.

- 20:53:51 UTC · ladder relampago (paralelo) · f01977ca6 low, referências e colunas de estágio · 20/20. Corrigidas nenhuma. Regressões nenhuma.

- 20:54:07 UTC · ladder relampago (paralelo) · f01977ca6 low, referências e colunas de estágio · 20/20. Corrigidas nenhuma. Regressões nenhuma.

- 21:07:54 UTC · ladder relampago (paralelo) · e2fcf0deb low, entrega de referências, nomes, reposições, aulas e interseção de grupos · 20/20. Corrigidas nenhuma. Regressões nenhuma.

- 21:08:05 UTC · ladder relampago (paralelo) · e2fcf0deb low, entrega de referências, nomes, reposições, aulas e interseção de grupos · 20/20. Corrigidas nenhuma. Regressões nenhuma.

- 21:08:23 UTC · ladder relampago (paralelo) · e2fcf0deb low, entrega de referências, nomes, reposições, aulas e interseção de grupos · 20/20. Corrigidas nenhuma. Regressões nenhuma.

- 22:26:12 UTC · ladder relampago (paralelo) · e2148b33b low, falhas por turno e significados de aulas e finanças · 20/20. Corrigidas nenhuma. Regressões nenhuma.

- 22:26:27 UTC · ladder relampago (paralelo) · e2148b33b low, falhas por turno e significados de aulas e finanças · 20/20. Corrigidas nenhuma. Regressões nenhuma.

- 22:26:41 UTC · ladder relampago (paralelo) · e2148b33b low, falhas por turno e significados de aulas e finanças · 20/20. Corrigidas nenhuma. Regressões nenhuma.

## 16/12 · Falhas por turno e significado das consultas

A prova local em `chat/prova-falha.ts` simulou interrupção após uma consulta e referência sem tradução. Os dois turnos receberam zero por execução. A resposta anterior continuou no histórico e a conversa prosseguiu. O limite de gasto continuou fatal. O diagnóstico local em `/mnt/data/lazuli-365/chat-falhas.jsonl` guarda tempos, etapas e posições da pilha. Mensagens externas desconhecidas ficam ocultas por privacidade. A causa das três falhas antigas segue desconhecida.

As descrições distinguem aula dada de agenda, próxima aula pelo início, adiamento de parcelamento, meio de pagamento de tipo de cobrança e estado atual de situação histórica. A régua curta passou três vezes. As 201 perguntas de médio e alto ainda não foram medidas com essas mudanças.

- 22:42:17 UTC · ladder relampago (paralelo) · cd6de97f4 low, códigos cadastrados e uma reescrita sem ferramentas · 20/20. Corrigidas nenhuma. Regressões nenhuma.

- 22:42:25 UTC · ladder relampago (paralelo) · cd6de97f4 low, códigos cadastrados e uma reescrita sem ferramentas · 20/20. Corrigidas nenhuma. Regressões nenhuma.

- 22:42:34 UTC · ladder relampago (paralelo) · cd6de97f4 low, códigos cadastrados e uma reescrita sem ferramentas · 20/20. Corrigidas nenhuma. Regressões nenhuma.

## 16/12 · Entrega de referências

As pilhas de L2 mostram duas buscas sem tradução em N12.2 e N11.8, antes da verificação do texto traduzido. O formato original não foi salvo. Cinco reproduções com Luna low de cada sequência até o turno afetado custaram US$ 0,037724. Nos 50 turnos, 17 marcadores de aluno, três de professor e dois de turma tinham tradução. Nenhuma referência inventada, id de resultado, colisão com código escolar ou máscara perdida apareceu na entrega. Os dois casos originais permanecem sem classificação.

Códigos de estágio e turma cadastrados passam fora dos formatos reservados. Uma referência sem tradução permite só uma reescrita, sem ferramentas e sem adivinhar novas identidades. A fita registra a categoria em `referenceIssue`. A prova local cobriu máscara anterior, recuperação e segunda falha. Passaram 63 testes. Nas três rodadas acima, 60 turnos sem reescrita, erro de execução ou número falso, por US$ 0,021225.

- 22:48:26 UTC · ladder relampago (paralelo) · f5569445d low, comprovantes, bases de alunos ativos e papéis na conversa · 20/20. Corrigidas nenhuma. Regressões nenhuma.

- 22:48:34 UTC · ladder relampago (paralelo) · f5569445d low, comprovantes, bases de alunos ativos e papéis na conversa · 20/20. Corrigidas nenhuma. Regressões nenhuma.

- 22:48:46 UTC · ladder relampago (paralelo) · f5569445d low, comprovantes, bases de alunos ativos e papéis na conversa · 20/20. Corrigidas nenhuma. Regressões nenhuma.

## 16/12 · Comprovantes, alunos ativos e papel da pessoa

- `d63e6438c` acrescenta presença e quantidade de comprovantes dos pagamentos vinculados à parcela ou ao pagamento. A consulta de contagem deve virar leitura do produto. Não lê arquivos, nomes nem links. Usa as permissões de `paymentProofStaff`. Na base ampliada de novembro, ADMIN leu as cinco listas, COORDINATOR leu parcelas, pagamentos e recebimentos, e SECRETARY não leu nenhuma das cinco. O período não tinha comprovantes. Teste local com duas alocações verificou o caso positivo com contagens simuladas.
- `6a42273bc` mantém as duas definições do produto. O Início usa `dashboard.activeStudentCount` e `cadastro_ativo` retornou os mesmos 232 alunos. O gráfico de Análises usa `dashboard.activeStudents` e `matriculado_no_semestre_atual` retornou os mesmos 222 alunos na data de corte. Dez cadastros ativos estavam fora da segunda base.
- `f5569445d` respeita o papel explícito antes da proximidade com outras pessoas. Para turmas e aulas, considera o quadro anterior de docentes. A prova local com nomes de alunos sem professor correspondente verificou a distinção de papéis sem oferecer o identificador de aluno como resposta à busca de professor.

Passaram 70 testes e 8.697 frases de nomes. RELÂMPAGO low com 20/20 nas três rodadas, sem erros de execução nem números falsos, por US$ 0,027234. Não houve nova medição das 201 perguntas.

## 16/12 · Memória de grupos na bancada

Ative com `--group-memory` no CLI ou `conversar(perguntas, { groupMemory: true })`.
O motor já guardava as linhas por conversa e aceitava os IDs em calcular. Agora
os mesmos resultados registram a unidade, a sequência dos filtros e a hora das
leituras. O modelo escolhe o ID e pode revê-lo em consultar pelo campo nome.
A lista dos cinco últimos resultados principais aparece só na pergunta atual.

Em seis conversas próprias de `chat/group-memory.jsonl`, Luna 6 low respondeu
17 perguntas por configuração por US$ 0,014831 no total. A lista acrescentou
em média 121 tokens por pergunta (zero na abertura, 187 nas continuações,
máximo 258), estimados em `promptTokens.grupos` por bytes ÷ 3,5. Com as repetições
da lista nos passos da mesma pergunta, a média foi 296. Isso exclui os horários
nas respostas das ferramentas e as variações nas chamadas escolhidas pelo modelo.

Exemplo na base fictícia, semestre 2026.2

| Pergunta                                              | Desligado       | Ligado          |
| ----------------------------------------------------- | --------------- | --------------- |
| Quantas turmas ativas são presenciais neste semestre? | 22              | 22              |
| Dessas, quantas são VIP?                              | 0               | 0               |
| E só as com vagas?                                    | 21 (perdeu VIP) | 0 (manteve VIP) |

A amostra não mede acurácia. Houve divergência de 45 para 44 aulas na primeira
pergunta de outra conversa e uma resposta contraditória sobre sábado com memória.
Uma leitura vazia pode vir sem colunas, o que limita cálculos posteriores.
Depois da amostra, consultar passou a aceitar também esquema com ID, verificado
sem modelo. A prova com `node --experimental-test-module-mocks --import tsx bancada/chat/prova-memoria.ts`
compara os corpos HTTP simulados com a assinatura da base 3706e3d28.
