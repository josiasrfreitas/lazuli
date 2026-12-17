select mes,sum(saldo) saldo from parcelas where mes like '2026-%' group by mes having sum(saldo)>0 order by saldo desc,mes limit 2;
