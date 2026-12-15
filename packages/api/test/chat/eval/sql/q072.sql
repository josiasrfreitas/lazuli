select urgencia, count(*) as "pendencia.total"
from pendencias
where grupo='Aulas sem registro'
group by 1;
