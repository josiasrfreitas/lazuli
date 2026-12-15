select estagio, round(sum(previsto)/count(distinct (pagador,mes)),2) "parcela.ticket"
from financeiro
where mes between '2026-10' and '2026-10'
group by 1;
