select turma,sum(previsto) previsto,case when sum(previsto)<3000 then '< 3000' else '≥ 3000' end faixa
from financeiro where mes='2026-11' group by turma;
