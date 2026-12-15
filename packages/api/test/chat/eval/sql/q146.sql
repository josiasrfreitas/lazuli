select idade_faixa, count(*) "pendencia.total"
from pendencias
where grupo='Aulas sem registro'
and urgencia='Atenção'
group by 1;
