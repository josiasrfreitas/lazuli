select tipo_cobranca, sum(previsto) as "parcela.previsto"
from cobrancas
where mes between '2026-08' and '2026-12'
group by 1;
