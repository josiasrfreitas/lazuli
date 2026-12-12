# 2.4.2 · medidas

## Segurança (abrir grava?)
- Novo contrato: não (readContractOffer é query; createMonthlyContract só no submit). Aberto, só etapa 1 (oferta não configurada → "Continuar" desabilitado; resumo não pula etapa).
- Registrar pagamento: não (confirmPayments só no botão; createPaymentMethod só em "Criar método"). Aberto.
- Negociar (tratativa): não (confirmTreatment só na confirmação). Aberto.
- Contrato e detalhes / Recebimentos / Histórico financeiro: só queries. Abertos.
- Renegociação: previewRenegotiation é query (utils.fetch); confirmRenegotiation só na confirmação. Não aberto (tempo).
- Encerramento: preview é query; confirmTermination só no envio. Não aberto (tempo).
- Estorno: reversePayment só no envio. Não aberto (tempo).
- Nova despesa: createExpense/createExpenseReason só em ação. Aberto.
- Supplier payment / reversal / recorrência: mutations só no envio. Não abertos (sem dados em /despesas e tempo).
- Exportar: não clicado.

## Novo contrato (alterado) — antes (estilo inline = main) × depois
| viewport | caixa diálogo | h2 seção | rolagem (painel/resumo) | 3 elementos | rodapé |
|---|---|---|---|---|---|
| 1440×900 antes | 144,66,1152,768 | 22px, 342×28 | 669/669, 669/669 | 1251,75,32,32 · 153,165,326,93 · 153,264,326,93 | 145,784,1150,49 |
| 1440×900 depois | igual | 17px, 342×25 | 669/669, 669/669 | igual | igual |
| 1024×768 antes | 16,32,992,704 | 22px, 342×28 | 605/605, 605/605 | 963,41 · 25,131,278,93 · 25,230,278,93 | 17,686,990,49 |
| 1024×768 depois | igual | 17px, 342×25 | 605/605, 605/605 | igual | igual |
| 390×844 antes | 16,38,358,768 | 20px, 308×25 | layout 939/657 | 329,47 · 41,99,308,21 · 41,336,308,32 | 17,744,356,61 |
| 390×844 depois | igual | 17px, 308×25 | layout 939/657 | igual | igual |
Uma linha em todos; nenhum limiar cruzado.

## Histórico financeiro · Detalhes das tratativas (alterado)
| viewport | diálogo | h2 | dialog-body |
|---|---|---|---|
| 1440 antes | 336,130,768,640 | Newsreader 20px, 718×28 | 475/475 |
| 1440 depois | igual | Hanken 17px, 718×25 | 475/475 |
| 390 antes | 16,102,358,640 | Newsreader 20px, 308×28 | 457/457 |
| 390 depois | igual | Hanken 17px, 308×25 | 457/457 |

## Contrastes (WCAG, cores dos tokens/computadas)
Item do resumo do contrato, hover hoje (--muted) × --row-hover:
- claro: muted-fg 5.11 → 5.69; fg 14.61 → 16.27; fundo vs superfície 1.20 → 1.08
- escuro: muted-fg 7.95 → 6.89; fg 15.32 → 13.28; fundo vs superfície 1.06 → 1.09
→ resultado misto; hover NÃO trocado.
Item selecionado --accent → --row-selected: claro idêntico (#e9edfb); escuro #1e2b66 → #1e2a62, muted-fg 5.80 → 5.92.
