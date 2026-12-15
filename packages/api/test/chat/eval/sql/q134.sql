select tipo_cobranca, sum(previsto) "parcela.previsto"
from parcelas
where mes between '2027-01' and '2027-01'
group by 1;
