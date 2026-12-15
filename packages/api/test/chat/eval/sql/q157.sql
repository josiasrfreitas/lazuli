select encode(sha256(convert_to(professor,'UTF8')),'hex') "turma.professor", count(distinct student_id) "matricula.ativos"
from vinculos
where entry_date<='2026-12-14'
group by 1;
