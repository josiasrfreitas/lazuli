select turma,sum(previsto) previsto from financeiro where mes='2026-11' group by turma having sum(previsto)>3000;
