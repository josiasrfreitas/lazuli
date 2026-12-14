select campanha, situacao_rematricula, count(distinct student_id) as "rematricula.alunos"
from renovacoes
group by 1, 2;
