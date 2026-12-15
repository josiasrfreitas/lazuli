select mes,sum(previsto)-sum(saldo) diferenca from parcelas where mes like '2026-%' group by mes;
