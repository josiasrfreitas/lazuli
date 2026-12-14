select * from (
select mes, round(avg(presenca)*100,2) as "chamada.frequencia"
from chamadas
where mes between '2026-08' and '2026-12'
group by 1
) a full join (
select mes, sum(previsto) as "parcela.previsto"
from cobrancas
where mes between '2026-08' and '2026-12'
group by 1
) b using ("mes");
