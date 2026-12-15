select encode(sha256(convert_to(professor,'UTF8')),'hex') "turma.professor", sum(saldo) "parcela.saldo"
from financeiro
where mes between '2026-12' and '2026-12'
group by 1;
