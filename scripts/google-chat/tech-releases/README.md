# Publicar no Tech Releases

O workflow [`Tech Releases`](../../../.github/workflows/tech-releases.yml) publica no Google Chat o
texto que você aprovou em uma issue ou PR. Ele só roda à mão, a partir de `main`, e não usa IA.

## Escrever a novidade

Coloque esta seção na descrição da issue ou do PR, nesta ordem:

```markdown
## Novidade

Encontre qualquer turma pelo nome

Antes: era preciso decorar o código da turma para achá-la na busca.

- A busca aceita o nome, o dia e o horário da turma.
- Turmas com o mesmo nome mostram o semestre.

Onde encontrar: Turmas > Buscar
Vídeo: https://example.com/video
```

- Título: o ganho para a equipe, em uma linha de texto simples.
- `Antes:` a dor, em uma frase. É opcional.
- De um a três itens com `- `.
- `Vídeo:` é opcional e aceita só um link `https`.
- Não use negrito, `<` nem links em Markdown: o Google Chat os mostra de outro jeito.

Para só demonstrar algo, deixe `Antes:` de fora:

```markdown
## Novidade

Conheça a agenda da semana

- Veja as aulas de todas as turmas em uma tela.
- Clique em uma aula para abrir a turma.

Onde encontrar: Início > Agenda
Vídeo: https://example.com/demo
```

O bot põe em negrito o título, `Antes:` e `Onde encontrar:`. As palavras não mudam. A seção termina
no próximo título `#` ou `##`.

O autor da issue ou do PR precisa ser dono, membro ou colaborador do repositório. Um PR precisa estar
mergeado em `main`, inclusive para a prévia.

## Ver a prévia e publicar

```sh
# Prévia: o texto aparece no resumo da execução e nada é enviado.
gh workflow run tech-releases.yml --ref main -f numero=123

# Publicação.
gh workflow run tech-releases.yml --ref main -f numero=123 -f publicar=true

# Abrir a execução mais recente.
gh run view --web "$(gh run list --workflow tech-releases.yml --limit 1 --json databaseId --jq '.[0].databaseId')"
```

A publicação usa a descrição do momento em que roda. Se você editar o texto, veja a prévia de novo.

## Repetições

Antes de enviar, o bot comenta "Enviando" na issue ou no PR; depois, troca por "Publicada". Enquanto
um desses comentários existir, uma nova execução não envia nada.

Se o Google recusar a mensagem, o bot apaga o comentário e você pode tentar de novo. Se a resposta
não chegar, o comentário "Enviando" fica. Confira o espaço e apague o comentário só se a mensagem não
estiver lá. Para corrigir um texto já publicado, edite a mensagem no Google Chat.

## Publicar um texto livre

Quando a mensagem não couber no modelo `## Novidade`, use o workflow
[`Tech Releases (texto livre)`](../../../.github/workflows/tech-releases-text.yml). Escreva o texto em
um arquivo fora do repositório e rode:

```sh
gh workflow run tech-releases-text.yml --ref main -F mensagem=@/tmp/mensagem.txt
```

O `-F` com `@` lê o arquivo e preserva as linhas. O formulário do GitHub só aceita uma linha.

- **O texto fica público** no histórico de execuções, porque o repositório é público. Não inclua nomes,
  telefones, valores nem outros dados de pessoas.
- O envio é imediato: não há prévia nem proteção contra repetição. Cada execução publica de novo.
- O texto vai como está, com a formatação do Google Chat (`*negrito*`).
- Se a execução falhar, confira o espaço antes de tentar de novo.

## Cadastrar ou trocar o webhook

1. No espaço do Google Chat, abra **Apps e integrações** > **Webhooks** e crie ou copie o webhook.
2. Rode o comando abaixo e cole o endereço quando ele pedir. Assim, o valor não fica no histórico do
   terminal.

```sh
gh secret set MURAL_TECH_RELEASES_WEBHOOK
```

O endereço funciona como senha: não o coloque em issue, PR ou arquivo. Se ele vazar, exclua o webhook
no espaço, crie outro e rode o mesmo comando.
