# 2.2.14 · overlays da ficha do aluno — segurança e medidas

## Tabela de segurança

| Overlay | Gatilho | Abre com segurança? | Aberto? |
|---|---|---|---|
| Como o score é calculado (health score) | Visão geral, ícone (i) de Saúde do vínculo | sim (só leitura) | sim |
| Anotações sobre o aluno | Visão geral, "Adicionar anotação" | sim (grava só ao salvar) | sim |
| Popover Sobre frequência | Pedagógico, (i) de Frequência | sim | sim |
| Histórico de frequência (aulas e presenças) | Pedagógico, "Ver aulas e presenças" | sim | sim |
| Avaliações e notas (gráfico) | Pedagógico, "Ver avaliações e notas" | sim | sim |
| Avaliações · editar notas (assessment-entry) | idem, "Editar notas" | sim (efeitos só avisam estado local) | sim |
| Editar uma competência (assessment-dialog) | idem, lápis da linha | sim | sim |
| Concluir avaliação do estágio (confirmation-dialog) | idem, "Concluir avaliação" | sim (mutate só no envio) | sim |
| Registrar intervenção | Pedagógico, "Registrar intervenção" | sim | sim |
| Registrar ocorrência (Dia e Semana) | Pedagógico, "Registrar ocorrência" | sim | sim |
| Relacionar ocorrência (link-form) | Pedagógico, detalhe da ocorrência | sim (sem efeito de montagem) | sim: **quebra em runtime** (Base UI: FieldRootContext is missing), igual na main |
| Agenda do aluno | cabeçalho, "Agenda" | sim | sim |
| Agenda · Novo atendimento (painel lateral, etapa 1) | Agenda, "Novo atendimento" | sim (useScheduleModel sem efeitos) | sim |
| Dados do aluno | Cadastro, lápis | sim (efeito só foca) | sim |
| Situação acadêmica | Cadastro, lápis | sim | sim |
| Responsável pelo aluno | Cadastro, lápis | sim | sim |
| Endereço do aluno | Cadastro, lápis | sim | sim |
| Foto do aluno | cabeçalho, avatar | sim (sessão só ao enviar arquivo) | sim |
| Excluir anexo? | Cadastro, lixeira do documento | sim (mutate só ao confirmar) | sim |
| Enviar documento / nova versão (registration-document-upload) | Cadastro, "Enviar nova versão" / Adicionar → Continuar | **não**: cria sessão `studentDocuments.create` ao montar | não (por segurança) |
| Ajustar aulas (Agendar atendimento) | Planejamento (aluno PPT), "Ajustar aulas" | sim | sim |
| Explore a programação | Planejamento, "Explorar programação" | sim | sim |
| Como essa comparação funciona | Planejamento | é `<details>` inline, não overlay | aberto e fechado por script |
| Formação (student-formation-dialog) | só via `?revisarVinculo=<semestre>:<vínculo>:<tarefa>` vindo da revisão de turmas | sim (só query) | não (sem vínculo de teste à mão; falta de tempo) |

## Medidas — Agenda · Novo atendimento (h2 "Novo atendimento")

Antes = regra da main reaplicada por estilo inline na mesma página.

1440×900:
- antes: dialog 112,34 1216×832; h2 158×30 (Newsreader 20px/30px); header 331×110; p y=200; chip y=264; checkbox y=474; rodapé "Escolher horário" 1156,809 147×32; corpo do painel sh=541 ch=541; calendário sh=673 ch=673
- depois: dialog 112,34 1216×832; h2 140×26 (Hanken 17px/25.5px); header 331×105; p y=195; chip y=259; checkbox y=470; rodapé 1156,809 147×32; corpo do painel sh=545 ch=545; calendário sh=673 ch=673

390×844:
- antes: dialog 16,32 358×780; h2 158×30; header 324×110; chip y=254; checkbox y=482; rodapé 210,763 147×32; painel sh=505 ch=505
- depois: dialog 16,32 358×780; h2 140×26; header 324×105; chip y=249; checkbox y=478; rodapé 210,763 147×32; painel sh=509 ch=509

Sem rolagem nova, sem quebra de linha nova; o conteúdo sobe 4–5 px; rodapé e caixa do diálogo iguais.

## Medidas — gatilho da foto (hover/foco)

Só a sombra mudou: 0 4px 18px rgb(0 0 0/.2) → var(--lz-shadow-md). Caixa 62,60 73.9×73.9 (scale 1.848) igual antes e depois.
Claro: rgba(20,24,43,.118) 0 5.75 15.3 + rgba(20,24,43,.075) 0 .96 2.87. Escuro: rgba(0,0,0,.45) 0 8 20 + rgba(0,0,0,.4) 0 1 3.

## Contrastes

- h2 "Novo atendimento": claro 17,57:1 (rgb(20,24,43)/branco); escuro 12,59:1 (rgb(233,236,248)/rgb(27,36,80)); subtítulo escuro 6,53:1.
- Checkbox da falta de origem (escuro): borda 3,98:1.
- Média 47 (warning) em branco: 5,42:1; média 69 (success) 8,95:1.
