select * from (
select mes, sum(presenca) as "chamada.presencas"
from chamadas
where mes between '2026-08' and '2026-12'
group by 1
) a full join (
select mes, sum(saldo) as "parcela.saldo"
from cobrancas
where mes between '2026-08' and '2026-12'
group by 1
) b using ("mes");
