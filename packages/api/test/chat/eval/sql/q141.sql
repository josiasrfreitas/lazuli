select idade_faixa, urgencia, count(*) "pendencia.total"
from pendencias
where grupo='Aulas sem registro'
group by 1,2;
