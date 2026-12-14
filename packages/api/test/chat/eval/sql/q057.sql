-- Meses letivos completos encerrados antes da data de referência.
select mes, sum(previsto) as "parcela.previsto"
from cobrancas
join "Semester" s on date '2026-12-14' between s.start_date and s.end_date
where s.deleted_at is null
  and to_date(mes,'YYYY-MM') >= s.start_date
  and to_date(mes,'YYYY-MM') + interval '1 month' <= date '2026-12-14'
group by 1;
