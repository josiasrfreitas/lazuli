# 2.2.3 · ficha do aluno: medidas (browser, Orca)

Alunos: 9dec47fd (Alice Correia, em dia, PPT, com Planejamento), b91a4c44 (Ana Beatriz, R$ 1.000 vencido),
b974fe63 (Isadora Ferreira, 1 linha de pendência).
"Antes" = minhas regras desfeitas por estilo inline (tools/antes.js): borda --border, sem fundo em
.enrollment, raio 0 no resumo financeiro e na Matrícula vigente, linha de pendência em --secondary.
Dados brutos: /tmp/claude-1000/s/851467408191/scratchpad/medidas.jsonl (40 linhas: 2 alunos x 5 abas x 4 larguras).

## Paridade (antes x depois): 40/40 IGUAIS
Medido: scrollHeight/innerHeight do documento, contêineres roláveis (scrollHeight/clientHeight),
caixa do detail-header, do tablist, do painel, dos cartões, posição de cada ação do cabeçalho, altura de cada h2.
- Documento nunca rola (doc = viewport) em nenhuma aba/largura, antes e depois.
- Exemplos (9dec): visão 1440 sem rolagem interna; 1366/1024 scrollViewport 762/646; 390 tabs-panel 1187/607.
  Financeiro b91a 1366: tabs-panel 639/623 (já rolava 16px antes; igual).
- Cabeçalho 1440 79,76,1329x49; 1024 9dec 913x97 (quebra que já existia); 390 358x141.
Tipografia (h2 de seção Newsreader -> Hanken, mesma escala): alturas dos h2 iguais (26/32 px),
larguras +2..5 px, sem quebra nova em 1440/1366/1024/390; medição completa da visão geral repetida
depois da troca: IGUAL nas 4 larguras.

## Contrastes (cor computada)
| par | claro | escuro |
| --- | --- | --- |
| texto / cartão (enrollment, health, notes, pendências) | 17.57 | 14.41 |
| secundário / cartão (pendências) | 6.15 | 7.48 |
| texto / linha de pendência (surface-sunken) | 14.61 | 15.32 |
| identidade (muted) / linha de pendência | 5.11 | 7.95 |
| ícone / linha de pendência | 7.32 | 7.67 |
| degrau linha x cartão | 1.20 | 1.06 (antes, --secondary: 1.14, mais clara que o cartão) |
| degrau cartão x fundo | 1.11 | 1.11 |
| enrollment: degrau vs. fundo | 1.11 (antes 1.00, sem fundo) | 1.11 (antes 1.00) |
