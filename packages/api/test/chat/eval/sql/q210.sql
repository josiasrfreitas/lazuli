select turma,100*(novembro-outubro)/outubro variacao
from (select turma,sum(previsto) filter(where mes='2026-10') outubro,
      sum(previsto) filter(where mes='2026-11') novembro from financeiro
      where mes in ('2026-10','2026-11') group by turma) p where outubro>0 and novembro is not null;
