# Contrato da bancada

Tipos compartilhados em `bancada/chat/contract.ts`. O chat atribui r1, r2 etc. em ordem por conversa. A chave de results é o id. Os valores são as tabelas mascaradas. Datas são ISO, horas HH:mm, dinheiro em reais salvo unidade explícita. Nomes de coluna são as chaves das linhas. Nenhum acesso à API em calcular.

```ts
import { calcular } from "../calcular/index.js";
const resultado = await calcular(input, results, engine); // devolve Result sem id
// exportar schema (JSON Schema ou função (engine: Engine) => JSON Schema)
// e description (string ou função (engine: Engine) => string).
```

Falhas de cálculo lançam Error com mensagem em português sem dados sensíveis. O chat só adiciona o resultado em caso de sucesso. total indica o tamanho antes do corte, cut indica dados incompletos. O modelo recebe uma amostra quando necessário e o cálculo usa todas as linhas disponíveis.

`bancada/chat/index.ts` exporta `conversar(questions: string[], options?: { engine?: Engine; role?: string }): Promise<Turn[]>`. CLI com arquivo JSON de perguntas (array de strings), JSONL (um array por linha) ou texto (uma pergunta por linha). Usar somente fixture marcada.
