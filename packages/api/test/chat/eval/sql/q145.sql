select semana, sum(presenca) "chamada.presencas"
from chamadas
where mes between '2026-10' and '2026-10'
group by 1;
