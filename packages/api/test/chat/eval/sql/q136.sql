select semana, round(100.0*avg(presenca),2) "chamada.frequencia"
from chamadas
where mes between '2026-11' and '2026-11'
group by 1;
