-- Gross cash less cancellations in the original month and refunds in the refund month.
select (select sum(previsto) from parcelas where mes = '2026-11') as "parcela.previsto",
       ((select coalesce(sum(amount_cents),0) from "PaymentEntry"
         where deleted_at is null and date between '2026-11-01' and '2026-11-30')
        - (select coalesce(sum(r.amount_cents),0) from payment_reversals r
           join "PaymentEntry" p on p.id = r.payment_entry_id
           where p.deleted_at is null and r.deleted_at is null
             and (case when r.kind = 'CANCELLATION' then p.date else r.occurred_on end)
                 between '2026-11-01' and '2026-11-30')) / 100.0 as "pagamento.recebido";
