select mes, round(100*sum(previsto-saldo)/nullif(sum(previsto),0),2) "parcela.taxa_recebimento"
from parcelas
where mes between '2026-09' and '2026-10'
group by 1;
