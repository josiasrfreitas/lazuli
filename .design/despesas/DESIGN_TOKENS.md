# Tokens de Despesas e Parcelas a pagar

As telas seguem o padrão operacional de Contratos e Recebíveis. Os temas claro e escuro usam os mesmos nomes de tokens. Os valores de cada tema vêm de [color.css](../../packages/ui/src/styles/tokens/color.css), carregado pelo aplicativo.

## Tabelas e formulários

| Onde                                   | Aplicação                                                                                                                                                                                                                                                 |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Título da listagem e filtros           | Usar `DataTablePage` e `TableFilters`. O título da página segue `--lz-text-h2`.                                                                                                                                                                           |
| Linhas, cabeçalhos e seleção           | Usar `DataTable` para a superfície, o cabeçalho, os separadores, o foco e a paginação. Manter a densidade dos [recebíveis](../../docs/frontend/data-tables.md).                                                                                           |
| Fornecedor e motivo                    | Tipografia de corpo do aplicativo, com `foreground` para o conteúdo e `muted-foreground` para informação complementar, como a vigência.                                                                                                                   |
| Competência, vencimento, valor e saldo | Usar `font-numeric` e `tabular-nums` nos dados, preservando a tipografia dos cabeçalhos. Nas colunas monetárias, usar o alinhamento numérico da tabela. Mostrar o saldo em reais inclusive quando houver pagamento parcial.                               |
| Cadastro e registro de pagamento       | Usar os campos e botões do design system, que já resolvem superfície `field`, foco `ring` e espaçamento pela escala `--lz-space-unit`. Destacar **Nova despesa** na listagem de despesas e **Registrar pagamento** no contexto das parcelas selecionadas. |
| Correção e reversão                    | Apresentar a entrada no fluxo de reversão como ação secundária. Reservar o botão `destructive` para a confirmação que reabre os valores. Fechar o diálogo usa uma ação comum.                                                                             |

## Situação da parcela

Usar o componente `Badge` com texto explícito nos dois temas. O saldo restante fica visível junto ao estado. A combinação de pagamento parcial e atraso mantém as duas informações no rótulo, conforme a [apresentação de Recebíveis](../../apps/web/src/features/installments/view-model.ts).

| Situação na tela  | Variante de Badge |
| ----------------- | ----------------- |
| A vencer          | `neutral`         |
| Vence hoje        | `warning`         |
| Parcial           | `warning`         |
| Vencida           | `destructive`     |
| Parcial · Vencida | `destructive`     |
| Paga              | `success`         |

Os componentes compartilhados também controlam arredondamento, sombras, movimento de carregamento e preferência por movimento reduzido. A checagem visual na implementação deve cobrir a leitura dos valores, a seleção por teclado e as situações de parcela nos dois temas.
