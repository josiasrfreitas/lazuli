select turma, round(100*sum(previsto-saldo)/nullif(sum(previsto),0),2) "parcela.taxa_recebimento"
from financeiro
where mes between '2026-11' and '2026-11'
group by 1;
