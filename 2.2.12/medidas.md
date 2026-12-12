# 2.2.12 · medidas

Brutos: `before-*.txt` (código = main, medido antes da edição), `after-*.txt` (código final), `comparacao.txt` (diff por campo).
Estados: occ = /acompanhamento/ocorrencias/f3880d2f… (redireciona para /alunos/beffe6a1…?secao=pedagogico&registro=occurrence:…),
int = /acompanhamento/intervencoes/950da7ce…, emp = /alunos/52a73816…?secao=pedagogico (aluno sem registros).
Larguras 1440×900, 1366×768, 1024×768, 390×844 (claro); 1440 no escuro. Sufixo -T = com data-area="teacher".

## Paridade (admin)
Em todas as larguras e estados: scroll do documento e de cada rolável (main, listScroll, recordBody), caixa do desk,
trilho, detalhe, linhas do trilho, h2, ações do cabeçalho, ações da barra do registro, h4 e linhas relacionadas: IGUAIS.
Só mudaram: cor/largura/raio da borda do desk (fio → transparente 1px, raio 0 → 12px), fonte do h2 (18 → 17px, line-height 27px mantida),
fonte do h3 do registro (Newsreader 20px → Hanken 17px, line-height 25px mantida; largura do texto 334 → 304.35 / 320.07 → 295.18; altura 25 igual;
em 390 continua 2 linhas, 50px), fundo da linha selecionada no escuro (#1e2b66 → #1e2a62).

## Prova do professor (data-area="teacher", main × final)
occ/int/emp a 1440, claro e escuro: todas as propriedades medidas IGUAIS (comparacao.txt, linhas *-T):
desk fundo/cor e largura da borda/raio/sombra, h2 e h3 (família, tamanho, peso, line-height, letter-spacing), caixas de tudo, fundo da linha selecionada.
Hover sob teacher (código final): claro rgb(220,235,227), escuro rgb(30,58,48) = --accent do professor = valor da regra da main (.recordButton:hover → --accent).

## Hover × repouso sobre o fundo real (admin, código final)
claro: card #fff, repouso transparente, hover #f5f6fa (1.08:1), selecionado #e9edfb (1.17:1; 1.08:1 vs hover)
escuro: card #131a3a, hover #17204a (1.085:1), selecionado #1e2a62 (1.26:1; 1.165:1 vs hover)
Antes (main): hover = selecionado = --accent (claro 1.17:1, escuro 1.29:1).
Texto secundário: muted sobre hover 5.69 (claro) / 6.89 (escuro); sobre selecionado 5.26 / 5.92.
Selos (todos neutral): claro 5.11:1, escuro 6.53:1; small do registro 5.26 / 5.92.
