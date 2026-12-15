select case when dia>='2026-11-14' then '1–30 dias' when dia>='2026-10-15' then '31–60 dias'
            when dia>='2026-09-15' then '61–90 dias' else 'Mais de 90 dias' end faixa_atraso, sum(saldo) "parcela.saldo"
from parcelas
where saldo>0 and dia<'2026-12-14'
group by 1;
