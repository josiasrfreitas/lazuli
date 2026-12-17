select mes,sum(previsto) previsto from parcelas where mes like '2026-%' group by mes order by previsto,mes limit 3;
