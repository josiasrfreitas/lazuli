select mes, round(avg(presenca)*100,2) as "chamada.frequencia"
from chamadas
where mes between '2026-08' and '2026-12'
group by 1;
