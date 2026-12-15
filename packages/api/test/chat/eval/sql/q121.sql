select turma, sum(previsto) "parcela.previsto"
from financeiro
where mes between '2026-11' and '2026-11'
group by 1;
