select turma,sum(previsto) previsto from financeiro where mes in ('2026-10','2026-11') group by turma;
