select campanha, count(distinct student_id) "rematricula.alunos"
from renovacoes
where situacao_rematricula='Confirmou'
group by 1;
