select encode(sha256(convert_to(docente_responsavel,'UTF8')),'hex') as "docente_responsavel", count(*) as "pendencia.total"
from pendencias
where grupo='Aulas sem registro'
group by 1;
