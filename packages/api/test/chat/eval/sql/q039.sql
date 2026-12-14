select mes, sum(saldo) as "parcela.saldo"
from cobrancas
where mes between '2026-08' and '2026-12' and saldo>0 and dia<'2026-12-14'
group by 1;
