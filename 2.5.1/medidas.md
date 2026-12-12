# 2.5.1 · Medidas (antes = main, medido antes de editar; depois = estado final)

Script: /tmp/claude-1000/s/851467408191/scratchpad/c251/m.js (caixas x,y,w,h; área que rola scrollHeight/clientHeight; documento).

## /atividades
| largura | h1 antes | h1 depois | área que rola antes → depois | controles | conteúdo |
|---|---|---|---|---|---|
| 1024×768 | 71,69,211.16,29.99 · Newsreader 28/30 600 | 71,69,152.31,30 · 22/30 500 | 5288/611 → 5288/611 | Atualizar 899.69,68; busca 71,112,320; Período 399,112; Área 520.53,112 — iguais | Ontem 431.2,173; itens 221.7 e 412.39 — iguais |
| 1366×768 | 154.5,69,211.16,29.99 | 154.5,69,152.31,30 | 5288/611 → 5288/611 | iguais | iguais |
| 1440×900 | 191.5,69,211.16,29.99 | 191.5,69,152.31,30 | 5288/743 → 5288/743 | iguais | iguais |
| 390×844 | 16,68,211.16,29.99 | 16,68,152.31,30 | 5644/575 → 5644/575 | Atualizar y 71.99→72; busca 131.99→132 (arredondamento de 0,01 px) | Ontem 284.99→285 |
Documento 768/768, 900/900, 844/844: a página não rola. Teste intermediário com a altura do padrão (26,4 px) movia a 390 tudo 3,6 px para cima; por isso a altura de linha de hoje (30 px) foi mantida.

## /ajustes (aba Localização, perfil ADMIN)
| largura | h1 antes | h1 depois | título do cartão antes → depois | controles e conteúdo |
|---|---|---|---|---|
| 1024×768 | 71,72,50.59,24.7 · Newsreader 17/24.7 400 | 71,72,63.34,24.7 · 22/24.7 500 | h2 118,132.7,140.05,18 Newsreader 500 → 148×18 Hanken 600 | campo de endereço 90,199.7,596,32; Raio 90,301.7; 50 m 90,345.7; form 71,112.7,672,460.3 — iguais |
| 1366×768 | igual | igual | igual | iguais |
| 1440×900 | igual | igual | igual | iguais |
| 390×844 | 16,72,50.59,24.7 | 16,72,63.34,24.7 | 63,132.7 → largura 148 | endereço 35,203.7,282; form 16,112.7,358,532.3 — iguais |
Nada rola dentro (sem mapa neste ambiente); documento = viewport nas quatro.

## Financeiro (não renderiza para ADMIN): cabeçalho simulado com as mesmas classes
Nas quatro larguras: cabeçalho 24.70 de altura antes e depois; h2 139.5 → 144.4 de largura, sem quebra.

## Contrastes (cor computada)
- /ajustes claro: h1 15.83:1; h2 do cartão 17.57:1. Escuro: h1 15.96:1; h2 14.41:1.
- /atividades claro: h1 15.83:1; contagem 5.54:1. Escuro: h1 15.96:1; contagem 8.28:1.
- Trilho de abas (turma), claro: selecionado texto 7.33:1, fundo vs cartão 1.20:1; com --row-selected seria 7.54:1 e 1.17:1. Hover --muted 1.20:1 vs --row-hover 1.08:1.
- Trilho, escuro: selecionado 5.96:1, fundo 1.21:1; com --row-selected 5.71:1 e 1.26:1. Hover --muted 1.06:1 vs --row-hover 1.09:1. Fio do trilho vs fundo: 1.17 (claro), 1.41 (escuro).
- Cartão de ajustes (passada mecânica): borda rgba(0,0,0,0) 1px; --focus-gap = --card (#131a3a no escuro); anel do campo focado = 2px card + 2px --ring.
