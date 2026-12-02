# Despesas e parcelas a pagar

## Problem and intended outcome

School staff need to know what the school has committed to pay, which installments are due, and what has actually been paid. The person who enters an expense may differ from the person who records its payment. Staff must be able to trace both actions, including when a supplier receives one transfer covering several installments.

## Two operational tables

- **Despesas** shows one row per expense or recurring commitment. Staff can record a purchase already paid in one flow, enter a purchase payable in installments, or set up a recurring expense. A recurring rent agreement appears once here.
- **Parcelas a pagar** shows one row per installment. Staff can filter by due period, supplier, reason and payment status, inspect the remaining balance and record a payment against one or more installments from the same supplier.

The two tables follow the relationship between the existing contract and receivables screens. Expense entry and payment recording open in dialogs over their respective lists. See the [information architecture](INFORMATION_ARCHITECTURE.md) for navigation and list behavior.

## Experience principles

1. **Make the dates explicit.** Label the reference month **Competência**, the installment deadline **Vencimento** and the date money left **Data do pagamento**. A R$ 3.000 purchase with October competence can have three R$ 1.000 installments due in October, November and December. For a monthly commitment, each occurrence has its own competence month.
2. **Let staff work in payments and installments.** Show the amount assigned to each selected installment and the balance that will remain. The interface handles the many-to-many allocation records.
3. **Keep a readable history.** Attribute expense entry and payment entry separately. A reversal records its author, date and reason, preserves the original payment and reopens the corresponding amounts.

## Core interactions

| Staff action               | Expected result                                                                                                                                                                                                                                                                                                       |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Enter an expense           | Choose or create a supplier using only a name. Select a reusable reason or choose **Outro** and enter text for this expense. Record the amount and competence. If already paid, capture the payment date and method in the same flow.                                                                                 |
| Create a reusable reason   | Block a duplicate after normalizing case, accents and whitespace. For a similar name, show the existing reason and let staff reuse it or confirm creation. One-off text entered under **Outro** stays local to the expense.                                                                                           |
| Schedule monthly rent      | Choose **Até uma data** or **Até cancelar**. For a fixed term, show the due dates through the last month. For an open-ended term, create the initial 12-month forecast. A recurring worker fills missing months and maintains the window, with one occurrence per recurrence and competence month even after a retry. |
| Change or end the schedule | Offer **Só este mês** and **Este mês e os seguintes**. When ending the series, select the last month owed. Earlier unpaid balances remain payable. Preserve recorded payments, partial payments and their history.                                                                                                    |
| Record a payment           | Pay one installment in parts or settle multiple installments for the same supplier with one payment. Record the payment method, actual date and author. Attach an optional private receipt once to the payment, including a grouped payment.                                                                          |
| Undo a mistaken payment    | Identify the payment being reversed and show the affected installments. For example, reversing the R$ 400 payment on an installment paid with R$ 400 and R$ 600 reopens R$ 400.                                                                                                                                       |

## Visual direction and component inventory

Use the compact, calm presentation of the authenticated Lazuli finance screens. Use the existing Cambria body and display stack, numeric typography, spacing conventions and semantic status colors. Give the current task one primary action. Keep dates and amounts compact and reserve flexible width for supplier names and reasons. Use Brazilian Portuguese labels, BRL amounts and São Paulo business dates.

| Element                                     | Starting point                                                                                                                                                                                                                                                                                                                                                                                             |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Listings, filters, empty and loading states | Reuse the shared [DataTable patterns](../../docs/frontend/data-tables.md).                                                                                                                                                                                                                                                                                                                                 |
| Expense entry and payment recording         | Compose shared [form controls](../../docs/frontend/forms.md). Adapt the interaction of the existing [installment picker](../../apps/web/src/features/installments/payment/payment-picker.tsx), [method field](../../apps/web/src/features/installments/payment/payment-method-field.tsx) and [payment summary](../../apps/web/src/features/installments/payment/payment-summary.tsx) to outgoing payments. |
| Payment receipt                             | Reuse the shared [file attachment components](../../docs/frontend/file-attachments.md).                                                                                                                                                                                                                                                                                                                    |
| Recurrence scope and similar-reason choices | New expense-specific interactions built with the existing controls and dialogs.                                                                                                                                                                                                                                                                                                                            |

## Responsive behavior and accessibility

On desktop, keep due dates, amounts and balances easy to compare across rows. At narrow widths, keep the installment identifiable and its balance and payment action accessible. Check that staff can review multiple selected installments and confirm the payment in the dialog on a small screen.

Use labeled controls, visible keyboard focus, keyboard-operable row selection and text for payment status. When a dialog closes, return focus to its trigger. Make the selected total, remaining balance and validation feedback available to screen readers. Exercise the same entry, selection and payment scenarios at desktop and narrow widths under the [frontend guide](../../docs/frontend/README.md).

## Scope boundary

The first release covers operational entry, lookup, payment and correction. Approval workflows, analytics dashboards and cost-center reporting are outside this scope. The permission policy is a deferred product decision.
