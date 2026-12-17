select turma,sum(saldo) atraso from financeiro where mes='2026-11' and saldo>0
group by turma order by atraso desc,turma limit 5;
