/* Dados fictícios compartilhados pelas três direções do workshop.
   Nenhum dado real. Carregue com <script src="../dados.js"></script>; expõe window.LZ. */
(function () {
  const hoje = "quinta-feira, 10 de dezembro de 2026";

  const usuario = {
    nome: "Clara Rezende",
    primeiroNome: "Clara",
    iniciais: "CR",
    papel: "Coordenação",
  };

  /* Áreas e páginas do admin (navegação). `pendencias` = quantas pendências moram na área. */
  const areas = [
    { id: "inicio", rotulo: "Início", curto: "Início", icone: "home", pendencias: 0 },
    {
      id: "pedagogico",
      rotulo: "Pedagógico",
      curto: "Pedag.",
      icone: "book",
      pendencias: 4,
      paginas: ["Alunos", "Turmas", "Docentes", "Ocorrências", "Aulas", "Análises"],
    },
    {
      id: "comercial",
      rotulo: "Comercial",
      curto: "Comerc.",
      icone: "users",
      pendencias: 1,
      paginas: ["Leads", "Atendimentos", "Matrículas"],
    },
    {
      id: "financeiro",
      rotulo: "Financeiro",
      curto: "Financ.",
      icone: "wallet",
      pendencias: 2,
      paginas: ["Recebíveis", "Contratos", "Livros", "Relatórios"],
    },
    { id: "agenda", rotulo: "Agenda", curto: "Agenda", icone: "calendar", pendencias: 0 },
    {
      id: "secretaria",
      rotulo: "Secretaria",
      curto: "Secret.",
      icone: "folder",
      pendencias: 1,
      paginas: ["Documentos", "Anexos", "Comunicados"],
    },
    { id: "config", rotulo: "Configurações", curto: "Config.", icone: "settings", pendencias: 0 },
  ];

  /* Pendências da home: os 14 grupos da home real (screenshots/atual/inicio/home/01-home-full.png),
     na ordem de home-pending-rows.ts. area = onde se resolve; mais_antiga em dias; tom = legado.
     destino = para onde o app leva (tela do protótipo ou "fora" do recorte).
     nivel = o nível que o app daria ao grupo (o pior caso), pelas regras de
     apps/web/src/lib/pending-urgency.ts: critical | attention | info | calm. */
  const pendencias = [
    {
      id: "parcelas",
      nivel: "critical", // overdue: mais antiga 132 dias ≥ 90
      titulo: "Parcelas em atraso",
      qtd: 141,
      detalhe: "R$ 40.700,00",
      alerta: "8 há 90+ dias",
      maisAntiga: 132,
      area: "financeiro",
      tom: "critico",
      icone: "money",
      destino: {
        tela: "alunos",
        rotulo: "alunos com parcelas em atraso",
        filtro: "Parcela em atraso",
      },
    },
    {
      id: "ocorrencias",
      nivel: "critical", // occurrenceTone: aberta há 91 dias ≥ 7
      titulo: "Ocorrências pendentes",
      qtd: 38,
      detalhe: "Mais antiga há 91 dias",
      maisAntiga: 91,
      area: "pedagogico",
      tom: "critico",
      icone: "alert",
      destino: { tela: "alunos", rotulo: "alunos com ocorrências pendentes" },
    },
    {
      id: "score",
      nivel: "attention", // healthTone: menor score 56, entre 50 e 69
      titulo: "Score baixo",
      qtd: 8,
      detalhe: "Menor score 56",
      maisAntiga: 0,
      area: "pedagogico",
      tom: "atencao",
      icone: "trend",
      destino: { tela: "alunos", rotulo: "alunos com score baixo", filtro: "Score baixo" },
    },
    {
      id: "turmas",
      nivel: "attention", // formationRow: sempre attention
      titulo: "Turmas em risco",
      qtd: 3,
      detalhe: "Abaixo do mínimo de alunos",
      maisAntiga: 0,
      area: "pedagogico",
      tom: "atencao",
      icone: "target",
      destino: { fora: "Formação de turmas" },
    },
    {
      id: "aulas",
      nivel: "critical", // lessons: 31 dias ≥ 14
      titulo: "Aulas sem registro",
      qtd: 120,
      detalhe: "7 docentes · mais antiga há 31 dias",
      maisAntiga: 31,
      area: "pedagogico",
      tom: "critico",
      icone: "edit",
      destino: { fora: "Agenda de aulas" },
    },
    {
      id: "atendimentos",
      nivel: "critical", // appointments: 20 dias ≥ 14
      titulo: "Atendimentos sem registro",
      qtd: 6,
      detalhe: "Mais antigo há 20 dias",
      maisAntiga: 20,
      area: "comercial",
      tom: "critico",
      icone: "clock",
      destino: { tela: "alunos", rotulo: "alunos com atendimentos sem registro" },
    },
    {
      id: "contratos",
      nivel: "critical", // contractWaiting: 22 dias ≥ 14
      titulo: "Contratos a criar",
      qtd: 12,
      detalhe: "Mais antigo há 22 dias",
      maisAntiga: 22,
      area: "financeiro",
      tom: "critico",
      icone: "file",
      destino: { tela: "alunos", rotulo: "alunos sem contrato" },
    },
    {
      id: "livros",
      nivel: "calm", // materials: plainRow, sempre calm
      titulo: "Próximos livros a adquirir",
      qtd: 39,
      detalhe: "Fim do estágio",
      maisAntiga: 0,
      area: "financeiro",
      tom: "neutro",
      icone: "book",
      destino: { tela: "alunos", rotulo: "alunos com livro a adquirir" },
    },
    {
      id: "semturma",
      nivel: "attention", // classWaiting: 22 dias entre 14 e 29
      titulo: "Alunos sem turma",
      qtd: 10,
      detalhe: "Mais antigo há 22 dias",
      maisAntiga: 22,
      area: "secretaria",
      tom: "atencao",
      icone: "userplus",
      destino: { tela: "alunos", rotulo: "alunos sem turma", filtro: "Sem turma" },
    },
    {
      id: "anexos",
      nivel: "info", // documents: o pior caso da fixture tem 1 anexo faltando (o app pinta info)
      titulo: "Anexos cadastrais incompletos",
      qtd: 13,
      detalhe: "Anexos do cadastro a completar",
      maisAntiga: 0,
      area: "secretaria",
      tom: "neutro",
      icone: "clip",
      destino: {
        tela: "alunos",
        rotulo: "alunos com anexos incompletos",
        filtro: "Anexo incompleto",
      },
    },
    {
      id: "proxsemestre",
      nivel: "attention", // nextClassRow, classWaiting: 22 dias entre 14 e 29
      titulo: "Sem turma no próximo semestre",
      qtd: 2,
      detalhe: "Mais antigo há 22 dias",
      maisAntiga: 22,
      area: "secretaria",
      tom: "atencao",
      icone: "calx",
      destino: { tela: "alunos", rotulo: "alunos sem turma no próximo semestre" },
    },
    {
      id: "entradas",
      nivel: "calm", // semester: plainRow, sempre calm
      titulo: "Entradas em turma por confirmar",
      qtd: 221,
      detalhe: "Primeira entrada 23 nov",
      maisAntiga: 0,
      area: "secretaria",
      tom: "neutro",
      icone: "door",
      destino: {
        tela: "alunos",
        rotulo: "alunos com entrada por confirmar",
        filtro: "Confirmar turma proposta",
      },
    },
    {
      id: "nivelamentos",
      nivel: "calm", // placement: plainRow, sempre calm
      titulo: "Nivelamentos pendentes",
      qtd: 1,
      detalhe: "Aplicação ou correção pendente",
      maisAntiga: 0,
      area: "secretaria",
      tom: "neutro",
      icone: "grad",
      destino: { tela: "alunos", rotulo: "alunos com nivelamento pendente" },
    },
    {
      id: "interessados",
      nivel: "attention", // allocation, classWaiting: 22 dias entre 14 e 29
      titulo: "Interessados aguardando turma",
      qtd: 6,
      detalhe: "Mais antigo há 22 dias",
      maisAntiga: 22,
      area: "comercial",
      tom: "atencao",
      icone: "usersearch",
      destino: { tela: "alunos", rotulo: "alunos aguardando alocação" },
    },
  ];

  /* Recebimentos jul–dez 2026, em reais. Dezembro está em curso (recebido até 10/12). */
  const financeiro = {
    meses: ["jul", "ago", "set", "out", "nov", "dez"],
    recebido: [61200, 60800, 61900, 64300, 58700, 21400],
    previsto: [65400, 63100, 63600, 65900, 63200, 51700],
    recebidoMes: 21400,
    previstoMes: 51700,
    emAberto: 40700,
    corte: "Recebido até 10/12",
  };

  /* Faixa etária: 233 ativos. */
  const faixas = [
    { id: "criancas", rotulo: "Crianças", qtd: 54 },
    { id: "adolescentes", rotulo: "Adolescentes", qtd: 110 },
    { id: "adultos", rotulo: "Adultos", qtd: 69 },
  ];

  /* Conversão de leads em dezembro (funil). */
  const leads = {
    periodo: "dezembro",
    etapas: [
      { rotulo: "Leads", qtd: 46 },
      { rotulo: "Aula experimental", qtd: 21 },
      { rotulo: "Matriculados", qtd: 9 },
    ],
    taxa: 19.6,
    taxaAnterior: 15.2,
  };

  /* Estágios (famílias) — usados pela direção B como lombadas; as outras podem ignorar. */
  const estagios = [
    { id: "kids", rotulo: "Kids", prefixo: "TC", alunos: 54 },
    { id: "teens", rotulo: "Teens", prefixo: "T · S", alunos: 71 },
    { id: "adultos", rotulo: "Adultos", prefixo: "E · REG", alunos: 52 },
    { id: "connect", rotulo: "Connect", prefixo: "CN", alunos: 28 },
    { id: "transitions", rotulo: "Transitions", prefixo: "TR", alunos: 17 },
    { id: "personalizado", rotulo: "Personalizado", prefixo: "PPT", alunos: 11 },
  ];

  const turmas = {
    "TC1-SEG/QUA-14:00": { estagio: "kids", docente: "Beatriz Albuquerque" },
    "TC4-TER/QUI-16:00": { estagio: "kids", docente: "Camila Duarte" },
    "T1-SEG/QUA-19:00": { estagio: "teens", docente: "Renata Cavalcanti" },
    "S1-TER/QUI-19:00": { estagio: "teens", docente: "Beatriz Albuquerque" },
    "S3-SEG/QUA-17:00": { estagio: "teens", docente: "Thiago Moreira" },
    "E1-TER/QUI-19:00": { estagio: "adultos", docente: "Lucas Monteiro" },
    "REG2-SÁB-09:00": { estagio: "adultos", docente: "Lucas Monteiro" },
    "CN1-SEG/QUA-14:00": { estagio: "connect", docente: "Beatriz Albuquerque" },
    "TR2-SEX-18:00": { estagio: "transitions", docente: "Juliana Prado" },
    "PPT/RAFAEL-TER/QUI-17:00": { estagio: "personalizado", docente: "Rafael Mendes" },
  };

  /* Alunos da tabela (página 1). score null = sem dados; financeiro 0 = em dia.
     situacao: ativo | trancado | pre. pendencia: texto curto ou null.
     nivel e fato: nível da pendência pelas regras do app (pending-urgency.ts) e o fato que o decide. */
  const alunos = [
    {
      id: 1,
      nome: "Helena Martins Prado",
      menor: false,
      turma: "CN1-SEG/QUA-14:00",
      score: 86,
      freq: 89.7,
      aberto: 0,
      situacao: "ativo",
      pendencia: "Confirmar turma proposta",
      nivel: "calm", // semester com turma proposta: plain
      fato: "CN2 · 2027.1",
    },
    {
      id: 2,
      nome: "Arthur Nogueira Lima",
      menor: true,
      turma: "TC1-SEG/QUA-14:00",
      score: 84,
      freq: 92,
      aberto: 250,
      situacao: "ativo",
      pendencia: "Parcela em atraso",
      nivel: "info", // overdue: 12 dias < 30
      fato: "Há 12 dias",
    },
    {
      id: 3,
      nome: "Beatriz Sampaio",
      menor: true,
      turma: "S1-TER/QUI-19:00",
      score: 58,
      freq: 50,
      aberto: 230,
      situacao: "ativo",
      pendencia: "Score baixo",
      nivel: "attention", // healthTone: score 58 entre 50 e 69
      fato: "Score 58",
    },
    {
      id: 4,
      nome: "Caio Henrique Ramos",
      menor: false,
      turma: "E1-TER/QUI-19:00",
      score: 91,
      freq: 96,
      aberto: 0,
      situacao: "ativo",
      pendencia: null,
    },
    {
      id: 5,
      nome: "Davi Albuquerque",
      menor: true,
      turma: null,
      score: null,
      freq: null,
      aberto: 0,
      situacao: "pre",
      pendencia: "Sem turma",
      nivel: "attention", // classWaiting: 22 dias
      fato: "Há 22 dias",
    },
    {
      id: 6,
      nome: "Elisa Fontes",
      menor: true,
      turma: "TC4-TER/QUI-16:00",
      score: 90,
      freq: 94,
      aberto: 0,
      situacao: "ativo",
      pendencia: null,
    },
    {
      id: 7,
      nome: "Felipe Andrade Costa",
      menor: false,
      turma: "PPT/RAFAEL-TER/QUI-17:00",
      score: 89,
      freq: 88,
      aberto: 0,
      situacao: "ativo",
      pendencia: null,
    },
    {
      id: 8,
      nome: "Gabriela Tavares",
      menor: true,
      turma: "T1-SEG/QUA-19:00",
      score: 56,
      freq: 71,
      aberto: 960,
      situacao: "ativo",
      pendencia: "Score baixo",
      nivel: "attention", // healthTone: score 56 entre 50 e 69 (o menor score da home real)
      fato: "Score 56",
    },
    {
      id: 9,
      nome: "Heitor Batista",
      menor: true,
      turma: "S3-SEG/QUA-17:00",
      score: 77,
      freq: 85,
      aberto: 0,
      situacao: "ativo",
      pendencia: null,
    },
    {
      id: 10,
      nome: "Isabela Rocha Pires",
      menor: false,
      turma: "REG2-SÁB-09:00",
      score: 93,
      freq: 97,
      aberto: 0,
      situacao: "ativo",
      pendencia: null,
    },
    {
      id: 11,
      nome: "João Pedro Vasconcelos",
      menor: true,
      turma: "TC1-SEG/QUA-14:00",
      score: 88,
      freq: 93,
      aberto: 690,
      situacao: "ativo",
      pendencia: "Parcela em atraso",
      nivel: "attention", // overdue: 45 dias entre 30 e 89
      fato: "Há 45 dias",
    },
    {
      id: 12,
      nome: "Laura Bittencourt",
      menor: false,
      turma: "TR2-SEX-18:00",
      score: 82,
      freq: 90,
      aberto: 0,
      situacao: "ativo",
      pendencia: null,
    },
    {
      id: 13,
      nome: "Miguel Carvalho",
      menor: true,
      turma: "T1-SEG/QUA-19:00",
      score: 69,
      freq: 78,
      aberto: 1250,
      situacao: "ativo",
      pendencia: "Parcela em atraso",
      nivel: "critical", // overdue: 95 dias ≥ 90
      fato: "Há 95 dias",
    },
    {
      id: 14,
      nome: "Nina Guimarães",
      menor: false,
      turma: "E1-TER/QUI-19:00",
      score: 95,
      freq: 98,
      aberto: 0,
      situacao: "ativo",
      pendencia: null,
    },
    {
      id: 15,
      nome: "Otávio Mendes Leal",
      menor: false,
      turma: "CN1-SEG/QUA-14:00",
      score: 80,
      freq: 87,
      aberto: 210,
      situacao: "ativo",
      pendencia: "Anexo incompleto",
      nivel: "info", // documents: 1 anexo
      fato: "Sem 1 anexo",
    },
    {
      id: 16,
      nome: "Paula Siqueira",
      menor: true,
      turma: "TC4-TER/QUI-16:00",
      score: 87,
      freq: 91,
      aberto: 0,
      situacao: "trancado",
      pendencia: null,
    },
    {
      id: 17,
      nome: "Rafaela Diniz",
      menor: true,
      turma: "S1-TER/QUI-19:00",
      score: 74,
      freq: 83,
      aberto: 0,
      situacao: "ativo",
      pendencia: null,
    },
    {
      id: 18,
      nome: "Samuel Teixeira",
      menor: false,
      turma: "REG2-SÁB-09:00",
      score: 90,
      freq: 95,
      aberto: 630,
      situacao: "ativo",
      pendencia: "Parcela em atraso",
      nivel: "info", // overdue: 18 dias < 30
      fato: "Há 18 dias",
    },
  ];
  alunos.forEach((a) => {
    const t = a.turma ? turmas[a.turma] : null;
    a.docente = t ? t.docente : null;
    a.estagio = t ? t.estagio : null;
    a.iniciais = a.nome
      .split(" ")
      .filter((p) => p.length > 2)
      .map((p) => p[0])
      .slice(0, 2)
      .join("");
  });

  /* Iniciais vêm de um lugar só: a regra de `alunos` acima. */
  const paginacao = { de: 1, ate: 25, total: 253, pagina: 1, paginas: 11 };

  /* Ficha do aluno em destaque (id 1). */
  const ficha = {
    alunoId: 1,
    nome: "Helena Martins Prado",
    situacao: "Ativo",
    idade: "27 anos",
    desde: "Aluna desde 03/2024",
    contato: {
      email: "helena.prado@exemplo.com.br",
      telefone: "(11) 98765-4321",
      responsavel: null,
    },
    matricula: {
      estagio: "Connect 1",
      estagioId: "connect",
      modalidade: "Regular",
      periodo: "2026.2",
      formato: "Presencial",
      desde: "29/07/2026",
      turma: "CN1-SEG/QUA-14:00",
      docente: "Beatriz Albuquerque",
      horarios: [
        { dia: "Seg", hora: "14:00–15:30" },
        { dia: "Qua", hora: "14:00–15:30" },
      ],
      livro: "Connect 1 · Student's Book",
      contrato: "Contrato 2026/118 · 12 parcelas",
    },
    saude: {
      score: 86,
      estado: "Vínculo saudável",
      indicadores: [
        { rotulo: "Frequência", valor: "89,7%", nota: "35 de 39 aulas" },
        { rotulo: "Notas", valor: "72,1", nota: "de 100 · 3 avaliações" },
        { rotulo: "Ocorrências", valor: "0", nota: "no período" },
        { rotulo: "Intervenções", valor: "—", nota: "Não se aplica" },
      ],
      historico: [78, 80, 83, 82, 85, 86],
      rodape: "Período letivo atual · 3 de 4 indicadores disponíveis",
    },
    anotacoes: [],
    pendencias: [
      {
        titulo: "Confirmar turma proposta",
        detalhe: "CN2-SEG/QUA-14:00 · 2027.1",
        area: "pedagogico",
        nivel: "calm", // semester com turma proposta: plain
      },
    ],
    historico: [
      { data: "08/12/2026", tipo: "Aula", texto: "Presente · Unit 9 — Making plans" },
      { data: "03/12/2026", tipo: "Avaliação", texto: "Mid-term oral · 74/100" },
      { data: "01/12/2026", tipo: "Financeiro", texto: "Parcela 11/12 paga · R$ 420,00" },
      { data: "24/11/2026", tipo: "Turma", texto: "Proposta de rematrícula em CN2 enviada" },
      { data: "05/11/2026", tipo: "Aula", texto: "Falta justificada · atestado anexado" },
      { data: "29/07/2026", tipo: "Matrícula", texto: "Matrícula em Connect 1 · 2026.2" },
    ],
    cadastro: [
      ["Nome completo", "Helena Martins Prado"],
      ["Nascimento", "14/03/1999"],
      ["CPF", "***.482.***-07"],
      ["E-mail", "helena.prado@exemplo.com.br"],
      ["Telefone", "(11) 98765-4321"],
      ["Endereço", "Rua das Acácias, 210 · Vila Mariana · São Paulo"],
    ],
    pedagogico: [
      { avaliacao: "Placement test", data: "20/07/2026", nota: "B1 inicial" },
      { avaliacao: "Quiz Units 1–3", data: "02/09/2026", nota: "68" },
      { avaliacao: "Quiz Units 4–6", data: "14/10/2026", nota: "74" },
      { avaliacao: "Mid-term oral", data: "03/12/2026", nota: "74" },
    ],
    parcelas: [
      { n: "09/12", venc: "10/10/2026", valor: "R$ 420,00", estado: "Paga" },
      { n: "10/12", venc: "10/11/2026", valor: "R$ 420,00", estado: "Paga" },
      { n: "11/12", venc: "10/12/2026", valor: "R$ 420,00", estado: "Paga" },
      { n: "12/12", venc: "10/01/2027", valor: "R$ 420,00", estado: "A vencer" },
    ],
  };

  ficha.iniciais = alunos.find((a) => a.id === ficha.alunoId).iniciais;

  const brl = (v) =>
    "R$ " + v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const brlCurto = (v) => "R$ " + v.toLocaleString("pt-BR");

  window.LZ = {
    hoje,
    usuario,
    areas,
    pendencias,
    financeiro,
    faixas,
    leads,
    estagios,
    turmas,
    alunos,
    paginacao,
    ficha,
    brl,
    brlCurto,
  };
})();
