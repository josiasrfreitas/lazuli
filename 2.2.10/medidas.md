# 2.2.10 · medidas (antes = main emulada por estilo inline no h1; depois = código final)

## /avaliacoes (tema claro; escuro idêntico em caixas)
Formato da caixa: x,y,largura,altura. "rolagem" = contêiner `overflow-y-auto` da página (scrollHeight/clientHeight).

| largura | doc antes/depois | rolagem antes | rolagem depois | header antes | header depois | h1 antes | h1 depois | select antes = depois | cartão antes | cartão depois |
|---|---|---|---|---|---|---|---|---|---|---|
| 1024×768 | 768/768 = | 712/712 | 712/712 | 71,80,929,54 | 71,80,929,54 | 71,87,381,25 | 71,86,381,26 | 712,102,288,32 | 71,150,929,456 | 71,150,929,456 |
| 1366×768 | 768/768 = | 712/712 | 712/712 | 91,80,1232,54 | 91,80,1232,54 | 91,87,381,25 | 91,86,381,26 | 1035,102,288,32 | 91,150,1232,438 | = |
| 1440×900 | 900/900 = | 844/844 | 844/844 | 128,80,1232,54 | = | 128,87,381,25 | 128,86,381,26 | 1072,102,288,32 | 128,150,1232,438 | = |
| 390×844 | 844/844 = | 850/788 (já rolava) | 851/788 | 16,72,358,131 | 16,72,358,132 | 16,72,358,25 | 16,72,358,26 | 16,171 → 16,172 | 16,219,358,609 | 16,220,358,608 |

h1 antes: Newsreader 17px / 600 / 24.7px / tracking normal. Depois: Newsreader 22px / 500 / 26.4px / -0.44px.
Nenhum limiar cruzado: header desktop continua 54px (a altura vem do bloco do select), select na mesma linha; a 390 o select já ia para a linha de baixo (w-full) e desce 1px; a página já rolava a 390.
Hierarquia: "Desempenho da turma" 18px Hanken; "Essentials 1" (aluno comparado) 16px — ambos < 22px.

## /avaliacoes/lancar
Sem mudança (arquivos do professor). Só observação.

## Contrastes (cor computada)
- h1 claro rgb(20,24,43) / fundo rgb(242,243,246): 15,83:1
- h1 escuro rgb(233,236,248) / fundo rgb(11,16,38): 15,96:1
- lançar · borda do campo de nota em repouso: claro rgb(125,131,154) / branco 3,76:1; escuro rgb(119,130,179) / rgb(14,20,49) 4,84:1
- lançar · anel de foco: claro rgb(39,64,168) / cartão branco 8,8:1; escuro rgb(143,164,255) / cartão rgb(19,26,58) 7,22:1
- lançar · gap do foco = fundo da página, não o cartão: claro rgb(242,243,246) sobre cartão branco; escuro rgb(11,16,38) sobre cartão rgb(19,26,58) (1,11:1 entre gap e cartão — o anel aparece com uma moldura do tom da página)
