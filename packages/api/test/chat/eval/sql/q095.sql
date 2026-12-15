select * from (
select round(avg(presenca)*100,2) as "chamada.frequencia"
from chamadas
where mes between '2026-11' and '2026-11'
) a cross join (
select round(sum(previsto)/count(distinct (pagador,mes)),2) as "parcela.ticket"
from cobrancas
where mes between '2026-11' and '2026-11'
) b;
