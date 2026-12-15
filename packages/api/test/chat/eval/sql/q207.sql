select turma,sum(previsto) previsto,rank() over(order by sum(previsto)) posicao
from financeiro where mes='2026-11' group by turma order by previsto,turma;
