select round(100*sum(previsto-saldo)/nullif(sum(previsto),0),2) "parcela.taxa_recebimento"
from parcelas
where dia between '2026-10-03' and '2026-10-19';
