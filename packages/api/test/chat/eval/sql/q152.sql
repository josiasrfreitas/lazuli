select encode(sha256(convert_to(professor,'UTF8')),'hex') "turma.professor", round(sum(previsto)/count(distinct (pagador,mes)),2) "parcela.ticket"
from financeiro
where mes between '2026-11' and '2026-11'
group by 1;
