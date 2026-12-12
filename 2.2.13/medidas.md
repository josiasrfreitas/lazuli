# 2.2.13 medidas (antes = main emulada por estilo inline na mesma página)

## Pedagógico (turma selecionada + hover), claro, antes == depois em todas as larguras
w=1024 dialog 16,16,992,736 corpo 305/305 grade 404/271 (rola, igual) opções 132x107 rodapé Voltar@41,707 Ir@840,707
w=1366 dialog 43,16,1280,736 corpo 517/517 grade 483/483 opções 180x90 rodapé Voltar@68,707 Ir@1155,707
w=1440 dialog 80,18,1280,864 corpo 645/645 grade 611/611 opções 180x90 rodapé Voltar@105,837 Ir@1192,837
w=390  dialog 16,16,358,812 corpo 277/277 grade 380/243 opções 282x113 rodapé Voltar@41,783 Ir@206,783

## Cores da opção de turma (fundo real = célula da grade: claro #fff, escuro #131a3a)
claro  repouso transp. + fio #dfe2ea | hover #f5f6fa (1,08:1) | selecionado #e9edfb (1,15:1) + fio #2740a8 (9,1:1 s/ #fff) + check
escuro repouso transp. + fio #232c5a | hover #17204a (~1,07:1) | selecionado #1e2a62 + fio #8fa4ff (~7,6:1 s/ #131a3a) + check
main   claro: tinta 12%/20%/26% do grupo sobre --popover, selecionado fio --primary

## Ficha, título da matrícula ("Transitions 1"), h1 do aluno 28px
antes 30px/36px  depois 22px/36px (--lz-text-page-title, leading-9 mantém a linha)
1024 h2 158->114 px larg., linha 36, grade 58 igual, artigo 266 igual
1366 linha 36, grade 58, artigo 230 iguais
1440 linha 36, grade 58, artigo 230 iguais
390  ANTES a trilha "Adultos / English Main" quebrava p/ 2ª linha (row 64, artigo 700); DEPOIS cabe na 1ª (row 36, artigo 672): limiar cruzado para menos quebra
