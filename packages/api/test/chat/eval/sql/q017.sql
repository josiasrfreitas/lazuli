select urgencia, count(*) as "pendencia.total"
from pendencias
where grupo='Parcelas em atraso'
group by 1;
