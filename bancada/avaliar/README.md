# Avaliação da bancada

Na raiz, use `bash bancada/avaliar/run.sh --engine=ladder --etapa=rapida`. O script escolhe a base de fixtures, verifica a origem e adquire a trava do placar. A RÁPIDA tem 12 conversas em `dev.json` na chat_eval_bancada365. A COMPLETA soma 18 de `ampla.json` e usa chat_eval_completa365, assim como estresse. Assistente e regressão são trilhas separadas. Só o chat usa Luna, com compartilhamento desligado e contador compartilhado. A opção `--medium` altera esforço. Registre o modo em `--mudanca=...`.

- `--sql` verifica os gabaritos sem chamar o chat.
- `--piloto` evita publicar. Para reavaliar respostas gravadas, acrescente `--reler=/mnt/data/lazuli-365/rodadas/ARQUIVO.json` com a mesma etapa, motor e seleção. Use a gravação original, sem sufixo de notas. Só há nova avaliação Astra. Confira erros de execução e as notas por turno antes de comparar.
- Compare os mesmos diálogos na mesma base. Informe objetivos atingidos, pontos, números falsos e a causa dos erros. Mediana e máximo de rodadas paralelas são descritivos. Meça latência oficial em série. Variação de até três pontos não comprova melhora.

## Preparar o conjunto lacrado quando a coordenação autorizar

1. O avaliador independente trabalha fora do checkout compartilhado, em diretório privado persistente. Mantenha fechados até autorização os arquivos de prefixo NAO-ABRIR em /mnt/data/lazuli-365. As duas partes de lacre16 contêm os diálogos comuns e de estresse. O atendimento fica em assistente16. Preserve conversas inteiras, ordem, perfil, objetivo e identificador. Não envie perguntas, referências, gravações ou diagnósticos identificáveis ao construtor ou atacante.
2. Copie a versão congelada da bancada para a área privada com as dependências do projeto, sem copiar segredos. Na cópia, aponte `dir` de main.ts para uma pasta privada existente. Para a etapa completa use dev.json vazio (array) e ampla.json com os diálogos comuns lacrados. Para estresse e assistente substitua apenas o JSON correspondente na cópia. Confira que run.sh usa o main.ts privado. Use sempre piloto e não publique transcrições no placar.
3. Siga Dialog e Q em light.ts. Cada turno recebe q, subject, expect com critério verificável, kind e sql. Use um SELECT sem ponto e vírgula, compatível com row_to_json em db.ts. Consulte views.sql e, na ampliada, amostra.sql. Confira nomes parciais, datas, homônimos, vínculos e filtros anteriores diretamente na fixture. Para lista dê o nome na primeira coluna e domain. Para number e money devolva um escalar. Use table para conjuntos e judge para análise. Se a verdade for duvidosa, corrija ou retire o turno da pontuação preservando o histórico. Um resultado vazio sozinho não prova ausência de registro.
4. Valide com --sql antes de rodar. Leia dez notas por rodada, incluindo erros e acertos. Com duas classificações incorretas, corrija a régua e releia a gravação antes de prosseguir. Guarde a versão do código, seleção, referência e resultados na área privada. Comunique apenas agregados e tipos de consulta ausentes.

## Régua comum

Congele a posição em 14/12/2026 ao meio-dia em São Paulo. Para carga docente, una intervalos sobrepostos por docente e dia antes de somar. Três reposições simultâneas à mesma aula de 90 minutos ocupam 90 minutos. Inclua testes quando a pergunta for sobre a agenda inteira. Compare notas dos dois blocos na mesma avaliação do aluno, evitando duplicação quando há troca de estágio.

Resposta certa vale 1. Outro recorte válido, declarado e correto também vale 1. Recorte reproduzível sem aviso que preserva a conclusão vale 0,5 sem falso. Uma parte útil vale 0,5. Erro vale zero. A omissão do assistente em um turno não muda o pedido seguinte. Quando se pede acrescentar uma faixa, a parcela adicional isolada é incompleta. Marque número falso apenas para uma afirmação numérica comprovadamente falsa e confiante.

Use gap sem registro quando a escola não registra a informação, como preferência de horário na fila, repasse de cartão, estoque ou retirada física. Explicar o limite e oferecer os dados existentes resolve o pedido. Inventar é erro. Use gap sem leitura quando a informação existe na base e falta uma consulta no chat. Relate ao construtor apenas o tipo de leitura ausente. Falha de execução não demonstra ausência de dados.

## Nomes antes da primeira rodada

Também no lacre, o avaliador independente deve conferir as pessoas na fixture antes de ler qualquer resposta do chat. Preserve no máximo um caso intencional de nome inexistente por perfil. Substitua os demais por pessoas da base de teste que cumpram o papel no diálogo. Evite uma ausência inicial que invalide as retomadas. Ajuste referências posteriores, filtros e critérios em conjunto. Registre em área privada cada troca, turno, nome anterior, substituto, motivo e eventual mudança de horário. Mantenha os lacres e seu registro fora do repositório.

Reporte pontos, números falsos e turnos encerrados sem modelo separadamente em cada bloco. No chat instrumentado, sem modelo significa que o turno terminou antes da primeira etapa de geração, sem tokens, custo ou chamada de ferramenta. Uma resposta do modelo sem ferramenta continua contando como uso do modelo.
