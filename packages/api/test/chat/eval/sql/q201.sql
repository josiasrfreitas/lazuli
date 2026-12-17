select sum(previsto) filter (where mes<'2026-07') primeiro,
       sum(previsto) filter (where mes>='2026-07') segundo
from parcelas where mes like '2026-%';
