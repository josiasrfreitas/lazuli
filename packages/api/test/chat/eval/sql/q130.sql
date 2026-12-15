select faixa_etaria, sum(previsto) "parcela.previsto"
from financeiro
where mes between '2026-09' and '2026-09'
group by 1;
