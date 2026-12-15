select metodo, sum(valor) "pagamento.recebido"
from caixa
where dia between '2026-10-05' and '2026-10-23'
group by 1;
