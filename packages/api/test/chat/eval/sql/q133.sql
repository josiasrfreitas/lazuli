select mes, round(sum(previsto)/count(distinct (pagador,mes)),2) "parcela.ticket"
from parcelas
where mes between '2026-08' and '2026-11'
group by 1;
