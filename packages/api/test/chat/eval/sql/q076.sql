select campanha, count(distinct student_id) as "rematricula.alunos"
from renovacoes
group by 1;
