select situacao_turma, count(*) as "aluno.total"
from alunos
group by 1;
