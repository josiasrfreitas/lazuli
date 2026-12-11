# 2.2.5 medidas
Turmas: Connect 1 (2b77518f, regular) e Individual (50904cfc, PPT; sem aba Planejamento, a URL cai na visão geral).
Script: ../measure.js (doc scroll, cada contêiner rolável, sticky, caixas de section/[data-show-list]/gráficos/h1-h3/botões/inputs/li).
Arquivos crus: ../m/antes-*.txt e ../m/depois-*.txt (tema claro).
## Geometria antes x depois (linhas diferentes no diff)
Todas as 24 combinações (2 turmas x 3 abas x 1024x768, 1366x768, 1440x900, 390x844): 0 linhas diferentes.
Tentativa intermediária com `border: 1px solid transparent` no .surface: deslocava 1 px e, em 390 Desempenho, o rolável crescia 737 -> 757 (nova quebra). Borda retirada.
## Contraste depois (cor computada; ../c/depois-*.txt)
Claro: muted 6.15 sobre card; horário na aula selecionada 5.26; Presença registrada 8.95 (7.66 selecionada); Presente 8.95; Falta 5.42; placeholder 6.15; borda do campo 3.76; eixos 6.15; barra turma 5.18.
Escuro: muted 7.48 (5.92 selecionada); Presença registrada 8.97 (7.10); Falta 7.21; placeholder 7.95; eixos 7.48; barra 7.94.
Antes (claro, diagnóstico do pedido + capturas antes-*): muted 2.05, Presença registrada 1.71, falta 2.12; painel transparente; campo azul-marinho.
## Seleção da lista
Claro: selecionada #e9edfb + fio inset 1px #2740a8 (8.8:1) x repouso transparente (#fff); hover --row-hover #f5f6fa.
Escuro: selecionada #1e2a62 + fio #8fa4ff x repouso #131a3a; hover #17204a.
