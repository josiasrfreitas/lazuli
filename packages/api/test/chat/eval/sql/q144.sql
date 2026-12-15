select turma, count(distinct student_id) "rematricula.alunos"
from renovacoes
where situacao_rematricula='Pendente'
group by 1;
