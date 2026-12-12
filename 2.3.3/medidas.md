# 2.3.3 /financeiro — medidas

Caixas [x, y, largura, altura]; "doc" = scrollHeight/clientHeight do documento; MAIN = área que rola.
Antes = medido antes de editar (mesmo PR, sem as mudanças desta fatia). Depois = estado final.

| Aba | Largura | MAIN antes | MAIN depois | h1 | Ano anterior | Recebíveis | Abas | 1º bloco | 1º h2 |
|---|---|---|---|---|---|---|---|---|---|
| Caixa | 1024 | 1072/712 | 1072/712 | 79,88,331.5,28 = | 733.2,93 = | 869.6,89 = | 79,160 = | dl 79,212,913,275 = | 100.5,528.5 = |
| Caixa | 1366 | 961/712 | 961/712 | = | = | = | = | dl 98.5,212,1216,156 = | 123.5,413 = |
| Caixa | 1440 | 961/844 | 961/844 | = | = | = | = | = | = |
| Caixa | 390 | 1434/788 | 1434/788 | 16,72,…,28 = | 21,145 = | 157.4,141 = | 16,202 = | dl 16,254,358,517 = | 33,808 = |
| Turmas | 1024/1366/1440/390 | 1501/1508/1508/2403 | idênticos | = | = | = | = | — | idênticos |
| Cobrança | 1024/1366/1440/390 | 1418/1426/1426/2042 | idênticos | = | = | = | = | dl aging idêntico | "Tempo de atraso" h=28 antes e depois |

Título: Newsreader 22px/500, tracking -0.44px, line-height 28px (mantida de main). Largura do texto 136.8 → 142.1px (+5.3); altura e y iguais.
Títulos dos ChartPanel: 18px → 17px, altura 28 mantida (leading-7); sem quebra nova nas 4 larguras.

## Contrastes (cor computada sobre --card)
Gráfico Caixa · barras (0,65 de opacidade) × linha:
- antes: --info@.65 × --success — claro barra/card 3.63, barra/linha 2.46; escuro 3.83, 2.35
- depois: --chart-1@.65 × --success — claro barra/card 3.15, barra/linha 2.84; escuro 3.05, 2.94
- rejeitados: --chart-2@.65 × --chart-1 (barra 2.11 claro, falha 3:1; escuro par 1.91); --chart-2 × --chart-1 (escuro par 1.09).
Pizza meios de pagamento, pares adjacentes (ordem Pix, Crédito, Débito, Dinheiro, circular):
- antes info/success/warning/muted: claro [1.02, 1.65, 1.13, 1.44] mín 1.02; escuro [1.24, 1.24, 1.04, 1.04]
- depois chart-1/chart-gold/chart-3/muted-foreground: claro [1.29, 1.54, 1.82, 1.09] mín 1.09; escuro [1.47, 1.55, 1.46, 1.39]
- marcas/card depois: claro mín 3.36 (chart-3); escuro mín 5.13.
Barras de atraso: --warning mantido (5.42 claro / 7.21 escuro sobre card).
Grade: --chart-grid (#e6e8ee / #1f2852).
