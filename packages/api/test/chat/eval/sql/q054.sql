select * from (
select count(*) as "chamada.marcacoes"
from chamadas
where mes between '2026-11' and '2026-11'
) a cross join (
select count(*) as "parcela.parcelas"
from cobrancas
where mes between '2026-11' and '2026-11'
) b;
