select turma, count(*) "chamada.marcacoes"
from chamadas
where mes between '2026-09' and '2026-09'
group by 1;
