select encode(sha256(convert_to(professor,'UTF8')),'hex') as "turma.professor", count(distinct student_id) as "rematricula.alunos"
from renovacoes
group by 1;
