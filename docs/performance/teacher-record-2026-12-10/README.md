# Abertura da ficha administrativa de docentes

Medições de 10 de dezembro de 2026. O fluxo começa na página **Docentes** e termina na **Visão geral** da ficha. O benchmark considera três momentos independentes após o clique: a primeira indicação de abertura no DOM, a presença do cabeçalho com dados e o preenchimento dos indicadores.

## Produção

A sessão administrativa do navegador Orca percorreu os 11 docentes da página em ordem embaralhada, com um clique real por vez. Em duas rodadas, cada abertura partiu de uma nova carga da listagem. Nas outras duas, o navegador voltou à listagem entre as fichas e aguardou o preenchimento da coluna de scores por até 90 segundos. O cache de dados do aplicativo foi reiniciado no começo de cada rodada. Os tempos de clique excluem essa espera anterior.

As colunas de tempo de rede usam a Resource Timing API do navegador. O tempo até o primeiro byte inclui rede, fila e processamento no servidor. A observação do DOM identifica quando o React apresenta cada estado. O navegador de teste é remoto e tem cadência de quadros variável. O p95 corresponde à observação de posição ⌈0,95 × N⌉, em ordem crescente. As linhas individuais estão em [navegacoes.csv](navegacoes.csv).

| Produção, do clique ao estado da ficha | Listagem recém-aberta, p50 / p95 | Voltando à listagem, p50 / p95 |
| -------------------------------------- | -------------------------------: | -----------------------------: |
| Primeiro feedback no DOM               |                   2,85 / 10,28 s |                  0,29 / 1,46 s |
| Cabeçalho com dados                    |                   8,07 / 39,35 s |                  0,53 / 2,87 s |
| Indicadores preenchidos                |                  14,25 / 47,59 s |                  0,68 / 2,96 s |

Foram 44 cliques. O cabeçalho foi observado nos 44. O tempo dos indicadores foi observado em 21 das 22 aberturas com a lista recém-aberta e nas 22 aberturas da outra condição. Uma observação inicial encerrou antes dos indicadores. O pior tempo concluído foi 83,92 s. Em uma abertura da segunda condição, os scores da lista ainda estavam pendentes ao atingir o limite de espera. Ela foi incluída na tabela e identificada no CSV.

No cenário de lista recém-aberta, a requisição dos indicadores só começou **3,22 s** depois do clique na mediana das 21 navegações com o registro de rede completo. A espera mediana dessa requisição pelo primeiro byte foi **9,47 s**. O navegador concluiu uma mediana de **nove requisições de rota** entre o clique e a ficha pronta, incluindo prefetch. Na segunda condição, a mediana foi de uma requisição de rota.

Na observação direta da lista, três respostas de `teachers.listScores` transferiram 516 bytes cada. Demoraram **24,94 s, 38,00 s e 145,13 s**. O primeiro byte da resposta mais lenta chegou aos 145,125 s. O volume transferido explica menos de um centésimo de segundo desse caso. A chamada disputa recursos com a abertura da ficha no A/B local abaixo. O benchmark do navegador em produção observa o tempo agregado até o primeiro byte, sem separar fila HTTP, autenticação, pool e execução SQL.

Na última rodada também foi repetida a leitura HTTP de cabeçalho e indicadores já usada pela ficha, em sequência, com ordem alternada, sem nova navegação. Houve dez respostas válidas por endpoint. Para uma ficha, a URL de consulta não estava disponível para repetição. O tempo mediano dessas leituras foi **205 ms** no cabeçalho e **311 ms** nos indicadores. Os máximos foram **4,18 s** e **10,91 s**. A aplicação podia fazer atualizações de fundo durante esse teste. [Amostras HTTP](http-isolado.csv)

## Experimentos locais por operação

A comparação usa o commit `a2f43779` e o código otimizado contra o mesmo PostgreSQL. A listagem local contém 10 docentes. A maior ficha tem 38 alunos em cinco turmas. As versões foram alternadas para reduzir a influência da ordem e do aquecimento.

| Operação, em milissegundos                                   | HEAD p50 / p95 | Otimizada p50 / p95 |
| ------------------------------------------------------------ | -------------: | ------------------: |
| Score dos docentes na listagem                               |  627,5 / 674,0 |         63,5 / 73,7 |
| Ocorrências usadas nesse cálculo                             |  605,0 / 650,6 |           5,3 / 9,6 |
| Indicadores da maior ficha, sem cálculo da lista em paralelo |    58,6 / 78,6 |         33,6 / 43,2 |
| Indicadores da mesma ficha durante o cálculo da lista        |  137,9 / 180,9 |         55,1 / 80,6 |
| Indicadores pelo endpoint HTTP local autenticado             |   73,7 / 104,8 |         53,8 / 91,3 |
| Cabeçalho pelo endpoint HTTP local autenticado               |    13,2 / 20,4 |         11,9 / 19,7 |

O teste de contenção executou 25 repetições por versão e condição. O teste HTTP executou 31 repetições por versão e endpoint, em loopback, com o mesmo usuário e a mesma ficha. Os indicadores retornaram o mesmo JSON nas duas versões. Em outra execução com 25 aberturas de cada uma das 10 fichas, a mediana dos indicadores locais ficou em 26,7 ms, com p95 de 36,6 ms.

Na execução local com 222 alunos, o SQL de ocorrências efetivamente enviado pelo driver em HEAD tinha **222 JOINs e 221 ORs**. A candidata enviou **um JOIN**, retornou as mesmas 41 linhas e reduziu o tamanho da instrução de 70.368 para 1.674 bytes. Uma execução direta dessa instrução passou de 640 ms para 4 ms. Em 11 planos da candidata com dados em cache, as medianas de planejamento e execução do PostgreSQL foram 0,462 ms e 0,312 ms. O plano retornou 41 linhas em um loop de hash join, com 33 acessos a blocos em cache e zero leituras de disco. A coleta extensa do plano de HEAD foi interrompida, por isso a comparação de tempos internos é limitada à candidata.

A consulta de ocorrências repetia a associação com sessões para cada conjunto de alunos e datas. A versão atual consulta os candidatos do período uma vez, mantém a restrição de visibilidade no banco e confere a matrícula do aluno na turma e na data. O teste de regressão inclui troca de turma, rematrícula e data de saída exclusiva. A frequência reaproveita o cálculo SQL por matrícula da ficha individual.

No frontend, a lista fornece os dados já recebidos do docente ao cache do cadastro, com a idade original. A abertura direta usa o endpoint de perfil. O clique inicia as consultas e a navegação em paralelo. Os links da lista e os destinos da barra lateral nessas rotas aguardam intenção de navegação para iniciar o prefetch. A ficha carrega os diálogos de edição, saída e detalhamento de indicadores quando são usados.

O JavaScript inicial adicional para passar da lista à ficha caiu de 85.867 para 39.147 bytes gzip (seis para três arquivos). A comparação usa os manifests de dois builds Next em modo de produção e exclui os arquivos já compartilhados com a lista.

## Navegação local em builds de produção

Foram 80 aberturas com clique real, 20 por variante, nas mesmas dez fichas. O controle usa HEAD. As três variantes incluem as otimizações de banco, o cadastro abastecido pela lista, os diálogos sob demanda e o prefetch da barra lateral condicionado à intenção. A diferença entre elas é a navegação entre a lista e a ficha.

| Variante local, em milissegundos                         | Primeiro feedback no DOM p50 / p95 | Cabeçalho p50 / p95 | Indicadores p50 / p95 |
| -------------------------------------------------------- | ---------------------------------: | ------------------: | --------------------: |
| HEAD                                                     |                        277 / 2.626 |         535 / 4.926 |           668 / 4.649 |
| Links por intenção e fallback de rota Next               |                           12 / 192 |         669 / 1.663 |           669 / 1.663 |
| Prefetch padrão dos links da lista, sem fallback de rota |                            11 / 13 |           252 / 319 |             294 / 435 |
| **Final: links por intenção, sem fallback de rota**      |                        **12 / 30** |       **292 / 557** |         **385 / 754** |

O fallback de rota atrasou a exibição do conteúdo mesmo depois que as consultas começaram. No código final, a própria lista anuncia a abertura e a ficha apresenta seus estados de carregamento. Com a lista aberta em repouso por quatro segundos, o prefetch padrão gerou **30 requisições de rota para dez docentes**; o prefetch por intenção gerou **zero**. A versão final trocou 91 ms de mediana dos indicadores em relação à alternativa com prefetch padrão por essa redução de trabalho. Frente a HEAD, reduziu a mediana dos indicadores em 42% e evitou a requisição adicional de cabeçalho nas 20 aberturas.

As builds locais incluíram as duas páginas, autenticação, APIs e arquivos usados pelo fluxo. Tempos absolutos dependem da máquina, rede e dados. A coluna de feedback usa a mutação do texto no DOM. O CSV também inclui o primeiro callback de animação após essa mutação nos builds locais. Ele representa uma oportunidade de renderização e não certifica o instante de apresentação dos pixels. Fizemos um controle com a Event Timing API do próprio Chromium: seis cliques em um botão que apenas trocava seu texto, sem navegar nem consultar dados, levaram de 56 a 1.072 ms até o próximo paint no Orca. Em três cliques na versão final, o aviso já ocupava espaço visível após 6 a 17 ms, e o próximo paint registrado levou de 64 a 1.072 ms. Esse ambiente não sustenta uma garantia de tempo até o paint em um dispositivo real. A validação funcional incluiu abertura por teclado e pelo corpo da linha, largura de 390 px, acesso direto à aba de turmas, registro inexistente e abertura e fechamento dos diálogos de cadastro e scores.

A produção medida corresponde à versão publicada antes do patch. O efeito no domínio público ainda depende de uma publicação e de uma nova medição com as mesmas condições.

## Reprodução

Em uma sessão Orca já autenticada, as duas condições de navegação podem ser executadas com os comandos abaixo. A saída contém um JSON por clique, com número da ficha na listagem e tempos, sem dados pessoais. A execução é sequencial. Nos benchmarks locais, use a base de fixtures do workspace.

```sh
node scripts/benchmark-teacher-navigation.mjs <id-da-aba> 2 immediate
node scripts/benchmark-teacher-navigation.mjs <id-da-aba> 2 settled
node --env-file=.env --import tsx scripts/benchmark-teacher-record.ts
node --env-file=.env --import tsx scripts/benchmark-teacher-list-scores.ts
node --env-file=.env --import tsx scripts/benchmark-teacher-metrics.ts 31
node scripts/benchmark-teacher-record-bundle.mjs <build-controle> <build-otimizado>
```
