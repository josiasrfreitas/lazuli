# Comparação privada de modelos em 94947977a

Terra e Sol ficam desligados. Somente após autorização expressa do dono para os dois, a opção do lançador comparar.sh é `--autorizado-pelo-dono`. Sem ela o lançador termina antes de carregar a bancada. A opção não constitui autorização. Usar a conta local que executa a bancada. Não publicar no PLACAR.

A pasta luna contém a base com o chat de 94947977a. A pasta privado traz a mesma revisão de chat, calcular e listas, com seleção e custo adaptados. Em ambas, o avaliador e as 24 abertas (201 turnos) vêm da comparação E. A execução usa a base de fixtures chat_eval_completa365, esforço low, gate com shareTraffic falso e store falso. Dependências, scripts e pacotes comuns seguem vinculados ao worktree. As tarifas são cópia de packages/api/src/chat/models.ts de 94947977a conferida pelo lançador.

O lançador faz uma rodada Terra seguida de uma Sol, sob o lock da bancada, sem retentativa automática nem sobrescrita. Cada fita fica em privado/rodadas no diretório do modelo. Interrupção exige inspeção antes de qualquer retomada. A trava interna aceita apenas os argumentos fixos da rodada e o modelo autorizado. O contador em bancada-custo.db é o mesmo das outras bancadas. A transação imediata soma os dois modelos, incluindo reservas abertas, antes de aceitar nova chamada e também verifica o total geral. Limites de US$ 5 para a dupla e US$ 15 para o conjunto. Reserva sem desconto de cache com um token por byte do corpo, margem de 8192 mais 128 por item e ferramenta e 4500 tokens de saída. Essa margem conservadora pode barrar uma rodada antes de esgotar o saldo. Sem uso confirmado a reserva fica pendente, salvo erro HTTP 4xx sem cobrança. Não há garantia de que as duas rodadas caibam.

O teste local em privado é `node --import tsx simular.ts`. Usa transporte em memória com eventos SSE simulados, rede bloqueada, SQLite em memória e nenhuma credencial real. O resumo local é `python3 apurar.py` nesta pasta. Confere as perguntas, modelo, esforço, armazenamento e turnos sem chamada, aplica as mesmas adjudicações anteriores em cópia e mantém as notas brutas.

## Base Luna de 16 de dezembro

147/201 (73,1%), 130 certas, 34 parciais, 37 erradas, 5 números falsos, nenhum turno sem chamada, 11/24 objetivos. Mesmo resultado bruto e auditado. Zero erros finais. Um 503 em P5 exigiu refazer essa conversa. Conferi que as outras 23 permaneceram idênticas. A fita completa em luna/rodadas/ladder-completa-1797453933697.json soma 593 chamadas e US$ 0,169254 de uso registrado, sem contar a tentativa interrompida.

Com os mesmos 6.848.035 tokens de entrada, 6.227.314 em cache e 89.817 de saída, a dupla custaria US$ 4,14 (Terra 1,38 e Sol 2,76). É uma simulação aritmética. Cada modelo pode ter outro uso e outra taxa de cache. Ao conferir o contador geral, US$ 4,93436 liquidados e US$ 5,83436 incluindo reservas, zero linhas reais da dupla. Nenhum teste remoto de Terra ou Sol foi executado.
