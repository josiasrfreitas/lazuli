# Home docente com pendências e Analytics

**Para implementar.** Use a versão que contém os Analytics do [PR #317](https://github.com/josiasrfreitas/lazuli/pull/317), publicados em `feat/catalogo-estagios`. A rota `/professor` já exibe a frequência e o atalho para o painel. Ela ainda distribui avaliações, provas, planejamento e parte dos atendimentos em seções avulsas, e abre formulários de aulas, notas e encontros dentro da home.

## Como a home deve funcionar

- Use a home administrativa como referência. No desktop, proponho o painel **Pendências** e os gráficos lado a lado. Em telas estreitas, empilhe as pendências primeiro e os gráficos em seguida. Mantenha o cabeçalho compacto com o acesso à agenda.
- Reúna o trabalho docente em **um único painel Pendências**. Cada grupo começa recolhido e mostra o nome e a quantidade de itens. Ao expandir, mostre uma lista enxuta com contexto suficiente para identificar o item, como turma, aluno e data, e uma ação com destino claro. Reaproveite o padrão visual, os controles e a expansão usados no painel administrativo.
- Use o painel como ponto de triagem. Clicar no item leva à página responsável e abre ou destaca o registro correto. Os formulários e a confirmação ficam no destino, inclusive quando essa página já usa um diálogo. Voltar à home deve permitir retomar a lista com os dados atualizados.
- Mostre uma única mensagem de vazio quando as consultas terminarem e o conjunto estiver vazio. Use carregamento e erro com nova tentativa dentro do painel. Identifique avisos de calendário e de planejamento pelo que exigem do professor. Quando servirem para consulta, use ações como **Consultar planejamento**.

## Grupos e destinos

Os caminhos abaixo apontam para páginas já existentes. A seleção de um item por URL precisa ser integrada em cada destino que hoje depende de estado local. Valide a seleção no servidor com o escopo docente existente.

| Grupo                          | Clique no item                                                                                                                                                                                                                                                                                        |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Aulas sem registro             | Abra a aba **Aulas** da turma em `/professor/turmas/[id]?secao=aulas`, com o diário da sessão selecionado. O dado da pendência já traz o ID da sessão e da turma.                                                                                                                                     |
| Avaliações por fazer           | Para notas, abra a aba **Notas** em `/professor/alunos/[id]?secao=notas` e selecione o progresso correspondente. Hoje a pendência traz o ID do progresso. Inclua o ID do aluno na resposta se necessário para montar o link. Para um encontro de avaliação, abra o encontro em **Meus atendimentos**. |
| Atendimentos                   | Abra `/professor/atendimentos` com o encontro selecionado. A seleção deve funcionar mesmo para um encontro anterior ao intervalo padrão da lista. Agrupe os registros atrasados com prioridade visual sobre os próximos encontros.                                                                    |
| Experimentais e nivelamentos   | Abra `/professor/experimentais` com o encontro selecionado. Use **Corrigir nivelamento** quando houver prova por corrigir e a ação apropriada para o estado dos demais encontros. Cada correção aparece uma vez no painel.                                                                            |
| Provas próximas e planejamento | Use os links de planejamento já devolvidos pela API para a turma ou o aluno em `?secao=planejamento`. Abra o plano no contexto da prova ou do ponto de atenção quando houver um item identificável.                                                                                                   |

## Gráficos

- Reuse o **gráfico de frequência semanal** que já existe na home, com o percentual e a base de chamadas confirmadas dos últimos 30 dias. Como segunda visualização, proponho **frequência por turma** no mesmo recorte quando houver duas ou mais turmas com chamadas, usando os mesmos totais por semana e turma.
- Calcule a taxa dividindo o total de presenças pelo total de marcações do recorte. Exiba a base junto do percentual. Turmas sem chamadas confirmadas têm estado sem dados. As consultas devem manter a atribuição ao professor que ministrou a aula e incluir chamadas avulsas pelo titular fixado na sessão.
- Deixe **Ver Analytics** visível junto dos gráficos. O detalhamento por aluno e os filtros por turma e período ficam no painel existente em `/professor/analytics`.

## Critérios de aceite

- [ ] As pendências aparecem no mesmo painel. Cada grupo expande e recolhe por toque e teclado. Apenas itens do professor autenticado entram nas listas e nos gráficos.
- [ ] Cada tipo de item navega para a página responsável, com o registro certo selecionado. Abrir a URL diretamente, recarregar e voltar funcionam com o mesmo contexto.
- [ ] Registrar uma aula, lançar uma nota, concluir um atendimento ou corrigir um nivelamento no destino atualiza a pendência correspondente ao voltar. A contagem reflete a regra vigente do grupo.
- [ ] Os gráficos mostram valores reais e um estado claro sem dados. O link abre o Analytics docente.
- [ ] Valide no navegador Orca em desktop e celular, nos temas claro e escuro. Cubra uma home populada, vazia, em carregamento e com falha de consulta, além de um caso resolvido do clique até o retorno.

## Referências no código

- [Home docente e diálogos atuais](../../apps/web/src/features/teacher-workspace/home.tsx) e [painel docente existente](../../apps/web/src/features/teacher-workspace/home-pending.tsx).
- [Painel administrativo](../../apps/web/src/features/admin-home/home-pending.tsx) e [controle de expansão compartilhado](../../apps/web/src/features/admin-home/home-pending-disclosure.tsx).
- [Visão docente na API](../../packages/api/src/teacher-workspace/home.ts), [destinos de planejamento](../../packages/api/src/teacher-workspace/home-planning.ts) e [gráfico atual da home](../../apps/web/src/features/teacher-workspace/home-attendance.tsx).
