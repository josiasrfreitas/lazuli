# Avaliar a bancada

Na raiz de avaliacao-chat, com a base de fixtures marcada, execute

```sh
bash bancada/avaliar/run.sh --engine=steps
bash bancada/avaliar/run.sh --engine=sql --etapa=relampago
bash bancada/avaliar/run.sh --engine=prod --etapa=relampago
```

O primeiro comando passa de relampago para rapida e completa se alcançar pelo menos 90% em cada etapa sem erro de execução. A primeira etapa tem 20 turnos curtos. As outras usam conversas DEV conforme a curadoria. Nenhum comando abre a amostra selada.

- Use `--etapa=relampago --id=L01` para a terça ou `--etapa=relampago --tema=atraso` para uma área. Sempre preserva a conversa inteira.
- Use `--etapa=relampago --falhas` para repetir conversas com falhas. Histórico separado por motor e etapa.
- Use `--sql` para conferir apenas referências sem modelo. `--reler=/caminho/da/gravação.json` evita novas chamadas de chat, mas pode cobrar pelo juiz.
- A saída mostra regressões, consertos, falhas, tempo e custo acumulado. Gravações privadas em `/mnt/data/lazuli-365/rodadas`. Só fixtures. O custo usa o contador compartilhado.
