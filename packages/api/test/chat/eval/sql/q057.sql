select mes, sum(previsto) as "parcela.previsto"
from cobrancas
where mes between '2026-01' and '2026-06'
group by 1;
