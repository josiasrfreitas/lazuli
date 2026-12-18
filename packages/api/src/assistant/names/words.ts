/*
 * Words chosen by hand, for the rule that only lets known words through to the model. They are
 * ordinary vocabulary written for this file; nothing here is copied from a licensed list.
 */

/** Lower case, without accents: how every list and every word is compared. */
export function plain(text: string): string {
  return text.normalize("NFD").replaceAll(/\p{M}/gu, "").toLowerCase();
}
function list(text: string): ReadonlySet<string> {
  return new Set(text.trim().split(/\s+/u));
}

/** What the school says that a dictionary lacks, and how people write in a chat. */
export const schoolWords = list(`
  aluno alunos aluna alunas matricula matriculas matricular rematricula rematriculas rematricular
  rematriculado rematriculados mensalidade mensalidades inadimplencia inadimplente inadimplentes
  boleto boletos pix cartao debito credito parcela parcelas parcelado recibo recibos recebivel
  recebiveis estorno estornos desconto descontos bolsa bolsas bolsista bolsistas contrato contratos
  rescisao aditivo turma turmas professor professora professores professoras responsavel responsaveis
  pagador pagadora pagadores negociador negociadora interessado interessada interessados estagio
  estagios nivel niveis semestre semestres bimestre trimestre frequencia presenca presencas falta
  faltas reposicao reposicoes repos chamada chamadas nota notas prova provas boletim boletins
  material materiais livro livros apostila apostilas caixa despesa despesas receita receitas
  faturamento vencimento vencimentos quitacao quitado quitados acordo acordos renegociacao
  renegociar cadastro cadastros cadastrar agenda calendario feriado feriados recesso visita visitas
  experimental experimentais nivelamento secretaria coordenacao diretoria financeiro comercial
  pedagogico marketing captacao evasao cancelamento cancelamentos trancamento trancar lead leads
  funil planilha planilhas relatorio relatorios grafico graficos tabela tabelas sistema app site
  login senha email emails whatsapp whats zap zapzap insta instagram facebook google excel word pdf
  print prints link links online offline presencial hibrido feedback checklist kit kits ppt espera
  kids teens teen junior adults adult essentials starter beginner elementary intermediate advanced
  upper placement test tests speaking listening reading writing homework workbook student book
  cambridge toefl ielts toeic ingles idioma idiomas bilingue cpf cnpj rg cep nf nfe iss irpf ltda mei
  aba abas tom qr jpg jpeg png pdfs csv xlsx mb gb kb venc pag pags tdah tea toc tod autista autismo autistas dislexia pcd laudo laudos neurodivergente neurodivergentes
  ted doc tef nsu iban maquininha chargeback cashback emoji emojis gif gifs meme memes selfie post
  posts reels story stories tiktok youtube netflix podcast streaming live lives banner flyer
  newsletter ebook tablet notebook chromebook bluetooth backup upload download resetar reseta resetei
  printar printa logar loga deletar deleta agendar agenda cancelar cancela cancele trancar tranca
  listar lista somar soma matricular matricula renovar renova parcelar parcela quitar quita calcular
  calcula comparar compara excluir exclui emitir emite remarcar remarca repor gerar gera estornar
  estorna delivery uber ifood nubank itau bradesco santander sicoob sicredi mercadopago pagseguro
  lapis assistente inicio wifi led ac
`);
/** Exams, bodies, taxes, banks and papers a school writes about, which no dictionary has. */
export const acronyms = list(`
  enem ead mec sisu prouni fies ufal uncisal uneal ifal senai senac sesc sesi sebrae sebra oab crea crc
  inep bncc ldb lgpd procon spc serasa cef bb bnb bndes inss fgts iss icms ipi iptu ipva irrf irpj csll
  pis cofins das dre dctf darf dasn dirf cnae nfse nfs danfe xml mdr iof cdb cdi selic ipca igpm rps vt
  vr va cat aso epi cipa pne aee cae fce pet ket cpe cefr celta tkt clil esl efl vip sac crm erp api sms
  hdmi usb ssd hd dvd gps tcc tce abnt hp lg tcl philips samsung epson brk equatorial vivo oi visa elo
  amex mastercard hipercard epp ctps cin sus ubs upa samu detran ong onu uk usa promo promos pdv sku
  ipad wpp edf
`);
export const chatWords = list(`
  pls pgto pgtos rapidim nasc dn rne rnm crnm cin cvv cvc ag q oq pq pqe vc vcs ce ces cê tb tbm tmb tambem pra pras pro pros pr to ta tao tava tavam tamo tiver
  ne neh n nao nn s sim ss blz beleza vlw obg obgd obrigada oi ola opa eita ai aih ae ue uai hein hj
  hje amanha ontem agr dps dpois msm mesmo mto mt mta mts muito qto qtos qta qtas qt qts qnt qntos
  qntas qdo qd qnd cmg ctg cm c d p nd nda td tds tdo tudo todo mensa msg msgs resp ref obs info infos
  prof profs profa profas sr sra srs srta dr dra seu sua tel cel celular num nro no eh e o a os as
  kk kkk kkkk kkkkk haha rs rsrs aff putz fds fim pfv pf pfvr por favor plz vamo bora ok okay okk
  dez jan fev mar abr mai jun jul ago set out nov seg ter qua qui sex sab dom hr hrs min mins seg
  bj bjs abs att atts sla sei la dar da de do das dos dum duma num numa nuns numas ate pós pre ex
  nois noix mae pai vo vó avo avó tia tio net cade cad vira virou deu ja jaja uns umas boa bom
  av trav rod x ok vs etc tv km kg cm mm id nps roi kpi b2b b2c pj clt rh ti
`);
/** English words the census also has as names, and that a class of English uses every day. */
export const classroomEnglish = list(`
  any ale bail ball bald bell bet bill black blank block born boss both boy brain branch brand brown
  bug bull burger cost constant cooper dad day dark dare dean deny desire drum elder elves even ever
  falcon fell fin finger foster fries gross hack hammer hang hart heart held hey home homes horn iron
  just key kill king kiss lady lamb lamp land lay lazy lean loan lock loose loss mark marks
  march mass matter max may mere model nice nickel pain park pin pink plaster plaza potter prince
  rainy rank ray rich rover sad said sale sandy saw sell sierra smith spy stock stone tailor tech
  test urban violin walk wander will winter wolf joy love hope star green white young teacher
  teachers speak spoken grammar quiz flashcard flashcards halloween christmas easter thanksgiving
`);
/** Short names: a dictionary has some of them as verbs, the census has few of them. */
export const nicknames = list(`
  rafa rafinha duda dudu gabi gabs biel bia bibi isa isinha ju juju lu lulu nanda nando lipe
  felipinho guga gui tati carol carolzinha leo dani nati vivi vini vitinho tonho toninho tonha
  zeca zezinho zefa chico chiquinho chica quico kiko caca cacau mari maricota malu manu manuzinha
  teca teco tina nina nena neide ana aninha paulinho paulinha pedrinho joaozinho
  luizinho marquinhos carlinhos fabinho ricardinho julinha julinho leticinha clarinha laurinha lari
  lara lala lele leka leca milinha mila miloca naty nay pati patty pri prih ronny
  sil silvinha socorrinha soso tata thata thais thay tuca tuta val valzinha wel xande
  xanda ze zinho zinha cadu caio cris dinho drica edu fred fabi fran gi gigi helo
  jao jojo kaka karol kika lipinho ludi lud nico beto betinho betina nelinho
`);
export const places = list(`
  brasil brasileiro brasileira brasileiros maceio alagoas al recife pernambuco pe sergipe aracaju
  bahia salvador ceara fortaleza paraiba piaui teresina natal rn pb sp rj mg ba se sao minas
  gerais brasilia df portugal franca inglaterra londres eua canada irlanda australia europa dublin
  york disney nordeste sudeste
`);

/**
 * Everyday words that are also a first name or a surname of many people. Alone and without a clue
 * they pass; beside a name, after "dona" or before a verb only a person does, they are hidden.
 * Every other word of the dictionary that many people are called is read as a name.
 */
export const doubtful = list(`
  vitoria rosa clara divina divino aparecida aparecido gloria socorro graca gracas santa santo santos
  salvador gentil vital franco lua mel flor flores amado amada bela linda cristal esperanca estrela
  neves norma leia dores dom imaculada paz amparo livramento piedade natividade prazeres anunciacao
  costa costas nascimento rocha reis cruz ramos machado campos campo pinto leite neto neta correia
  coelho franca cordeiro carneiro anjo anjos faria chaves leal bispo passos paixao pontes ponte gama porto leao sobrinho bandeira pimenta fontes fonte brasil ventura guerra nobre dourado moreno
  morena rios rio lobo holanda serra jardim camara branco branca mata caldeira valente modesto severo
  belo figueira quadros pena prestes monte montes boas cavalheiro madeira salgado fortes forte vilas
  vila terra lago castelo cortes ferro palma palmeira frota baia primo prima romano cristo
  prata batalha calado ruas conde pedreira barro barros canto urbano penteado amador guia justo
  prudente cota barata barbosa pires duque guerreiro trindade evangelista sacramento rosario
  bahia gaia cardoso lemos sena noel filho junior luz perpetua custodia maximo silvestre moura
  esmeralda safira perola violeta iris margarida marques marcos prado sol aurora
  lirio oliveira pereira carvalho lima nogueira laranjeira parreira pinheiro silveira macieira
  bezerra aranha barreto couto souto mattos matos feitosa santiago inverno verao primavera alegria constancia consolacao caridade justica dias jesus deus pessoa domingos lemos natal quadros
`);

/** Among those, names first: too rare as a word to be let through, even alone. */
export const namesAfterAll = list(`
  paulo paul rose jack ray mia lili lila liza liam lise adele penelope margarita sue irina tricia jana
  georgiana helene dana matilda juanita rina tecla rolando nazir ariano manolo catalina boris margo
  ava nana tim berta paco pepe pascal dieter viviam mona
  barbosa pires cardoso santos moura oliveira pereira carvalho lima nogueira silveira bezerra barreto
  couto souto mattos matos feitosa santiago iris margarida marques marcos neves
  evangelista correia
`);

/** Everyday words that some people are called, and that no neighbour turns into a name. */
export const neverNames = list(`
  irma irmas filhas filhos netos primos se sa julho domingo morador hora horas nova novo novas novos
  nao sao fa fe claro boa dia ida iria dara vivia juvenil macio eden atos romana del parente
  brasileiro amor moro tome marco maio abril leste norte sul oeste cada ainda agora aqui ali pago
  paga pagos minha meu meus minhas vale guia lage da de do e em a o os as
`);

/** Kin, titles and roles: the word after them, or after "da" and "do", names somebody. */
export const beforePerson = list(`
  dona seu sr sra teacher srta senhor senhora dr dra doutor doutora tio tia prof profa professor professora
  professorinha mae pai avo vo vovo vova irmao irma esposa esposo marido mulher filho filha sobrinho
  sobrinha neto neta primo prima namorado namorada madrasta padrasto madrinha padrinho aluno aluna
  estudante responsavel pagador pagadora interessado interessada chama chamado chamada chamo nome
  sobrenome colega amigo amiga vizinha vizinho cunhada cunhado sogra sogro atendente secretaria
  negociador negociadora
`);

/** Family: what comes after "a mãe do" is somebody, while "aluno do" may be a school. */
export const kin = list(`
  mae pai avo vo vovo vova irmao irma esposa esposo marido mulher filho filha sobrinho sobrinha neto
  neta primo prima tio tia namorado namorada madrasta padrasto madrinha padrinho cunhada cunhado sogra
  sogro
`);

/** What only people do, said right after their name. */
export const personVerbs = list(`
  assinou pagou ligou quer queria pediu perguntou falou disse respondeu mandou faltou trancou desistiu
  matriculou rematriculou devolveu esqueceu prometeu avisou reclamou agendou confirmou aceitou
  recusou estuda estudou trabalha mora negociou viajou adoeceu comprou
`);

/** Every state, as people write them after a city. */
export const states = list(`
  ac al ap am ba ce df es go ma mt ms mg pa pb pr pe pi rj rn rs ro rr sc sp se to
`);

/**
 * Words that go on with the sentence after a name. Any other known word that is also a surname,
 * right after a name, goes with it: "ana parente", "joão vale".
 */
export const goOn = list(`
  nao para se mas bem no na mais so sabe la bom boa sou sao posso sobre tempo assim casa pra sem dia
  claro dois duas tres sete trinta grande dela dele deles delas hora horas sabia amigo diz pare legal
  ajuda ali cima esposa esposo gosta fim alem irmao irma segundo segunda terceiro quinta quinto
  durante possa faco vindo sozinho iria saia sala esteve dai seguro perfeito cena correr toma penso
  ambos ora mora mas janeiro abril maio junho julho domingo sabado casado espera informado
  prefere novo nova novos novas velho senhor senhora mulher homem filho filha filhos cedo tarde
  constante devagar rapido quer comprou valer pego paro ando caminha correu hein li toda va vai
  vamos van volta los las le el re ra ro ri ca ha cabo conserva cancela coleta giro salva informar
  solto serio contente cansado
`);

/** A message or a call goes to somebody: "liga pra clara", "fala com a esperança". */
export const reaching = list(`
  liga ligar ligou ligue fala falar falou fale avisa avisar avise manda mandar mande escreve escrever
  responde responder pergunta perguntar pergunte cobra cobrar cobre diz dizer diga lembra lembrar
  parabens mensagem recado email whatsapp zap lembrete convite bilhete carta
`);
/** What a school keeps about each person: "o boletim do prado", "o acordo do pinto". */
export const records = list(`
  boletim boletins acordo acordos matricula rematricula mensalidade mensalidades parcela parcelas
  boleto boletos contrato contratos cadastro nota notas falta faltas presenca presencas frequencia
  pagamento pagamentos situacao debito divida saldo desconto bolsa aula aulas prova provas turma
  reposicao historico telefone endereco cpf aniversario
`);
/** Feasts and places of the calendar that carry the name of a saint. */
export const saints =
  /\b(?:festas?|dia|noite|arraial|feriado|feriad[aã]o|v[eé]spera|recesso|semana|fogueira|bal[aã]o)\s+(?:juninas?\s+)?(?:de|do)\s+(?:s[aã]o|santo|santa)\s+(\p{L}+)/giu;
/** The saints whose days people know by name. */
export const saintNames = list(`
  joao pedro antonio jose sebastiao jorge paulo ana luzia rita clara barbara cosme damiao francisco
  benedito expedito joaquim judas miguel rafael gabriel cruz bento lucas marcos mateus tiago andre
  nicolau valentim patricio cecilia catarina teresa terezinha ines helena edwiges monica lourdes fatima
  maria goncalo roque lazaro cristovao bartolomeu lourenco vicente agostinho longuinho
`);
/** Cities that carry the name of a saint. */
export const saintCities =
  /\b(?:s[aã]o|santo)\s+(paulo|andr[eé]|lu[ií]s|bernardo|caetano|miguel)(?!\p{L})/giu;
