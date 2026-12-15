select count(*) as "pendencia.total"
from pendencias
where grupo='Aulas sem registro' and dias>10;
