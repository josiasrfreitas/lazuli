select mes, sum(presenca) as "chamada.presencas", count(*) as "chamada.marcacoes"
from chamadas
where mes between '2026-08' and '2026-12'
group by 1;
