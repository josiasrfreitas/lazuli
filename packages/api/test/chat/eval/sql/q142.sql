select count(*) "pendencia.total"
from pendencias
where grupo='Parcelas em atraso'
and urgencia='Crítica';
