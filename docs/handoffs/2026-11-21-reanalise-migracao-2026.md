# Handoff | Reanálise da migração de 2026

**Comece pelo [documento de pendências](./pendencias-revisao-relatorio-migracao.md).** Ele reúne as perguntas da escola, a ordem de prioridade e o formato da entrega. A tarefa é responder a cada pergunta com os arquivos disponíveis e transformar apenas as dúvidas restantes em pedidos objetivos à escola. O recorte vai de **1º de janeiro a 31 de dezembro de 2026**. Registre até que data cada fonte contém fatos realizados e quais datas futuras são previsões.

## Onde estão os dados

A [pasta da migração no Drive](https://drive.google.com/drive/folders/1xfgO22aGquuuUUiN8Xggko7fn-oX_Xth) tem três pastas de fontes. Os documentos de relatório e conferência na raiz são entregas da análise.

| Pasta                                                                                           | O que usar                                                                                                                                                                                                                                                                                       |
| ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [Pedagógico](https://drive.google.com/drive/folders/1waCAOgujwsANgPjvqYK8MQJCCXZ4ly71)          | A nova [CONTROLE PEDAGÓGICO 2026.xlsx](https://drive.google.com/open?id=107pMyTIwTx84SKVvmvTMv_WwOMf6fEC9), o [Registro de Aula](https://drive.google.com/open?id=1o3o-QgUXo4ZKwkocFt__ofwI89oF7pNw) e a [lista Alunos PPT](https://drive.google.com/open?id=1P-aTmuxF1jUV5aZj_91nM9c0_3GMUINE). |
| [Financeiro](https://drive.google.com/drive/folders/1R_3zBVk1yAHXWyBvWDiQAm0bkHGzNx1l)          | Em Recebíveis estão os lançamentos a receber por aluno e ContasRecebidas.xls. Em Despesas estão a planilha a pagar e o PDF de despesas já pagas.                                                                                                                                                 |
| [Comercial e Pessoas](https://drive.google.com/drive/folders/1bn1a_IN8OIwHQlqwMoegY0y7cL-DxwOo) | Acesso dos Colaboradores e o CRM. Conferir a quem pertence cada dado cadastral antes de aproveitá-lo.                                                                                                                                                                                            |

Em 21/11/2026, o download da nova planilha funcionou. O XLSX contém 46 abas, entre elas `ALUNOS`, `TURMAS` e `FÓRMULAS`. O diário consultava esses nomes de aba. **Falta testar quais linhas e códigos da cópia resolvem os vínculos do diário.** Comece pela cópia disponível na pasta antes de pedir acesso à planilha antiga.

A [análise anterior](./2026-11-21-analise-reconstrucao-dados-migracao.md) documenta os testes de sequência de parcelas, os totais por seção e exemplos localizáveis por linha. Foi feita antes dessa nova fonte e usou exportações que contêm vários anos. Os 236 nomes com sequência provável e os R$ 2.019.300,88 recebidos no histórico inteiro servem de referência para reproduzir o método. Recalcule a cobertura e os valores de 2026 antes de usá-los no relatório.

## Leitura com o gws

Execute a partir da raiz do repositório. A listagem do Drive, o download do XLSX, a consulta das abas de uma planilha Google e a leitura do título do relatório foram testados com `gws 0.22.5`. Use a conta com acesso à pasta. Neste ambiente, o `gws` sem token retornou 401 por uma configuração vazia de credenciais. A sessão já autenticada do `gcloud` funcionou. Se precisar dessa alternativa, execute na sessão de trabalho:

```sh
export GOOGLE_WORKSPACE_CLI_TOKEN="$(gcloud auth print-access-token)"
```

Para listar as fontes, execute o bloco abaixo. A função também serve para as subpastas de Financeiro e Comercial e Pessoas. A consulta inclui arquivos de drives compartilhados.

```sh
listar_pasta() {
  gws drive files list --page-all --params "$(jq -nc --arg id "$1" \
    '{q: ("\u0027" + $id + "\u0027 in parents and trashed = false"), supportsAllDrives: true, includeItemsFromAllDrives: true, pageSize: 100, fields: "nextPageToken,files(id,name,mimeType,modifiedTime,shortcutDetails)"}')"
}
listar_pasta 1xfgO22aGquuuUUiN8Xggko7fn-oX_Xth
listar_pasta 1waCAOgujwsANgPjvqYK8MQJCCXZ4ly71
```

Para baixar o novo XLSX, mantenha o diretório atual na raiz. `--output` grava o binário. Use o mesmo método com o ID de cada XLS, XLSX ou PDF. As cópias de trabalho contêm dados privados; a pasta local `tmp/` é ignorada pelo Git.

```sh
umask 077
mkdir -p tmp
pasta_analise="$(mktemp -d tmp/migracao-2026.XXXXXXXX)"
gws drive files get \
  --params '{"fileId":"107pMyTIwTx84SKVvmvTMv_WwOMf6fEC9","alt":"media","supportsAllDrives":true}' \
  --output "$pasta_analise/controle-pedagogico-2026.xlsx"
```

Leia XLSX com um leitor que permita inspecionar fórmulas e valores armazenados, XLS com um leitor do formato antigo e o PDF por página. Para um arquivo nativo do Google Sheets, use `sheets`. Este exemplo lista as abas de Acesso dos Colaboradores e lê somente o cabeçalho. Para conferir a revisão do Google Doc, use `docs`.

```sh
gws sheets spreadsheets get --params '{"spreadsheetId":"1rRY2BQW6bK5M_Miu_YU-m5TexwX18INb19I2sUj6u7k","fields":"sheets(properties(title))"}'
gws sheets spreadsheets values get --params '{"spreadsheetId":"1rRY2BQW6bK5M_Miu_YU-m5TexwX18INb19I2sUj6u7k","range":"Página1!A1:AC1"}'
gws docs documents get --params '{"documentId":"1KWEWnU8dfR_QJeTer1OMMmcApSmicFH9h7e4VEKKtXs","fields":"title,revisionId"}'
```

## Ordem de trabalho

1. **Mapear as novas fontes para os campos do Lazuli.** Inventarie as abas e verifique se cada campo está preenchido e a quem pertence. Use os nomes da interface e confira as exigências no fluxo de cadastro. O schema sozinho não basta para dizer à escola o que é obrigatório. [Vocabulário](../../CONTEXT.md) · [Modelo de dados](../../packages/db/prisma/schema.prisma) · [Cadastro de aluno](../../packages/validators/src/student.ts) · [Cadastro de interessado](../../packages/validators/src/leads.ts)
2. **Fazer o caminho de volta do diário.** Parta de uma chamada regular e de um registro PPT. Siga código de aluno, turma e docente até as respectivas linhas no Controle Pedagógico. Depois aplique o cruzamento ao período inteiro. Conte vínculos comprovados, ambíguos e sem identificação. Apure a turma e o horário habitual, a aula efetivamente registrada e a matrícula na data. Para cada modalidade, indique quantos registros estão completos ou parciais, com numerador e denominador. Conte frequência, reposições, notas numéricas e relatos separadamente. Uma linha individual PPT e uma aula da turma têm unidades diferentes.
3. **Priorizar contratos e histórico de pagamentos de 2026.** Reúna os dois relatórios em **Recebíveis**. Use a data de pagamento para recebimentos, o vencimento para classificar parcelas e as datas do contrato para saber quando começou e terminou. Onde a fonte não permite situar uma linha no ano, quantifique a incerteza. Confira mensalidades e materiais, parcelas quitadas, em atraso e a vencer em uma data explícita. Para contratos anteriores, recupere apenas os termos ou saldo inicial que afetam 2026. Separe recebidos de provisionados e valide as somas com os totais da respectiva seção antes de filtrar o ano.
4. **Testar a baixa individual.** Verifique se os relatórios abrangem títulos em situações diferentes. Procure a parcela de cada pagamento e os pagamentos de cada parcela. Teste valores repetidos, baixas parciais e pagamentos divididos. Numeração consecutiva pode revelar uma sequência contratual; documente a evidência adicional que comprova uma baixa. Responda por aluno quantos têm reconstrução completa, parcial e sem dados suficientes. Declare quais campos definem “completa”, o universo usado e como evitou contar um nome duas vezes. Para o pagador, use o responsável cadastrado como premissa da migração e peça à escola só as exceções.
5. **Responder às demais pendências.** Para alunos, equipe e turmas, levante colunas e relações aproveitáveis, inclusive quem lecionava em cada período. Para despesas, verifique em cada arquivo motivo, autoria e meio de pagamento. Para o CRM, teste origem e obrigatórios no cadastro real do Lazuli. Para anexos e fotos, examine se nomes ou códigos identificam uma única pessoa; deixe os casos ambíguos para vínculo manual. Verifique o efeito da nova fonte em cada resposta. Deixe a revisão detalhada de acordos, cancelamentos, renegociações e renovações para o fim.

## O que entregar e como conferir

Para **cada pergunta** das pendências, registre a resposta, a fonte (arquivo, aba e linha ou página), a quantidade e o período. Separe o que foi lido diretamente, o que foi recuperado por cruzamento e o que permanece incerto. Guarde exemplos individuais na área privada. Faça a reconstrução em leitura, sem gerar contratos, importar alunos ou efetuar baixas.

O relatório para a escola abre com **o que já temos** por área do Lazuli. Em seguida vem **o que precisamos da escola**, em checklist: uma ação por caixa, os casos afetados e uma frase explicando por que o arquivo não resolveu a dúvida. Preserve as informações úteis; leve o método, as contas e as amostras aos guias. Antes da entrega, releia o rascunho e retire pedidos de dados já encontrados, inclusive o de acesso à base do diário se a cópia resolver o vínculo. Confira a primeira página, os links, o Word e o negrito reservado a grandes números escritos em algarismos.

| Entrega a revisar     | Referências atuais                                                                                                                                                                                                                                                                                                                                      |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Relatório da gerência | [Google Docs](https://docs.google.com/document/d/1KWEWnU8dfR_QJeTer1OMMmcApSmicFH9h7e4VEKKtXs/edit) · [Markdown](./relatorio-migracao-gerencia.md) · [HTML](./relatorio-migracao-gerencia.html) · [PDF](./relatorio-migracao-gerencia.pdf)                                                                                                              |
| Guias de conferência  | [Financeiro no Drive](https://docs.google.com/document/d/1nYedvaXYnFRtlGNv1pS3pB22M_hThp8b45Sa_9zfEMY/edit) · [Turmas e diários no Drive](https://docs.google.com/document/d/1KBn2yQLh1MoEifFkl42VFrLnhEYtbod8FQK1SCyy0H4/edit) · [Financeiro local](./migracao-conferencia-financeira.md) · [Turmas e diários local](./migracao-conferencia-turmas.md) |
