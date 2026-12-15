select * from (
select encode(sha256(convert_to(professor,'UTF8')),'hex') as "turma.professor", sum(presenca) as "chamada.presencas"
from chamadas
where mes between '2026-11' and '2026-11'
group by 1
) a full join (
select encode(sha256(convert_to(professor,'UTF8')),'hex') as "turma.professor", sum(previsto) as "parcela.previsto"
from cobrancas
where mes between '2026-11' and '2026-11'
group by 1
) b using ("turma.professor");
