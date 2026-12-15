select mes, metodo, sum(valor) "pagamento.recebido"
from caixa
where mes between '2026-09' and '2026-10'
group by 1,2;
