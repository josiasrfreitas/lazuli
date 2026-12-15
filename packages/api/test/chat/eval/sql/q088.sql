select mes, round(sum(previsto)/count(distinct (pagador,mes)),2) as "parcela.ticket"
from cobrancas
where mes between '2026-08' and '2026-12'
group by 1;
