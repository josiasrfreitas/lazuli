select turma, sum(previsto) as "parcela.previsto"
from cobrancas
where mes between '2026-11' and '2026-11'
group by 1;
