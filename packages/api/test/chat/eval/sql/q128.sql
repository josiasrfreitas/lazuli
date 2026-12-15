select sum(valor) "pagamento.recebido"
from caixa
where dia between '2026-12-01' and '2026-12-14';
