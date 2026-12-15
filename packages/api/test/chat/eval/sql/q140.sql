select estagio, turma, count(distinct student_id) "matricula.ativos"
from vinculos
where entry_date<='2026-12-14'
group by 1,2;
