select mes, sum(previsto) as "parcela.previsto", sum(previsto)/lag(sum(previsto)) over (order by mes)-1 as variacao
from cobrancas
where mes between '2026-08' and '2026-12'
group by 1;
