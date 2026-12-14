select turma, round(avg(presenca)*100,2) as "chamada.frequencia"
from chamadas
where mes between '2026-11' and '2026-11'
group by 1;
