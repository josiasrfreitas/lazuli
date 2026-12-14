select trilha, estagio, count(*) as "aluno.total"
from alunos
group by 1, 2;
