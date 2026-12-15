select turma, frequencia, atraso from
(select turma,100.0*avg(presenca) frequencia from chamadas where mes='2026-11' group by turma) a
join (select turma,sum(saldo) atraso from financeiro where mes='2026-11' and saldo>0 group by turma) b using(turma);
