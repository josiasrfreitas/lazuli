with pix as (
  select id, date, amount_cents from "PaymentEntry" where method = 'PIX' and deleted_at is null
)
select ((select coalesce(sum(amount_cents),0) from pix where date = '2026-12-13')
        - (select coalesce(sum(r.amount_cents),0) from payment_reversals r
           join pix on pix.id = r.payment_entry_id
           where r.deleted_at is null
             and (case when r.kind = 'CANCELLATION' then pix.date else r.occurred_on end)
                 = '2026-12-13')) / 100.0 as "pagamento.recebido";
