select idade_faixa, count(*) as "pendencia.total"
from pendencias
where grupo='Parcelas em atraso'
group by 1;
