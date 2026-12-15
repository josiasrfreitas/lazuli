select tipo_cobranca, count(*) "parcela.parcelas"
from parcelas
where saldo>0 and dia<'2026-12-14'
group by 1;
