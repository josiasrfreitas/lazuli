select sum(valor) "pagamento.recebido"
from caixa
where dia between '2026-11-09' and '2026-11-15';
