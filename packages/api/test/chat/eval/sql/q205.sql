select mes,sum(saldo) saldo,sum(previsto) previsto from parcelas where mes like '2026-%' group by mes;
