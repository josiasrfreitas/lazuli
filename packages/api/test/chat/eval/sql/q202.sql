select trilha, count(*) ativos, 100.0*count(*)/sum(count(*)) over () participacao
from alunos group by trilha;
