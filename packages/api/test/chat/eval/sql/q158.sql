select idade_faixa, urgencia, count(*) "pendencia.total"
from pendencias
where grupo='Parcelas em atraso'
group by 1,2;
