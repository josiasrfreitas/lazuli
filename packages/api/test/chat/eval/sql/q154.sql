select turma, count(*) "parcela.parcelas"
from financeiro
where saldo>0 and dia<'2026-12-14'
group by 1;
