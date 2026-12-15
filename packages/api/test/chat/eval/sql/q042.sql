-- Explicit default interpretation: forecast by due month, independently of the tool.
select mes, sum(previsto) as "parcela.previsto"
from cobrancas
group by mes
order by mes;
