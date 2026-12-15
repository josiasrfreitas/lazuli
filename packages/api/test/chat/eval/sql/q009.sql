select situacao, count(*) as "interessado.total"
from fila
group by 1;
