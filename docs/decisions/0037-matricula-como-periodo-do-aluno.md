# Matrícula como período do aluno na escola

Status: Proposed
Decision date: Unknown
Supersedes: None
Superseded by: None
Implementation evidence: [schema](../../packages/db/prisma/schema.prisma), [leitura](../../packages/api/src/finance/internal/student-ledger.ts), [vínculo de turmas](../../packages/domain/src/registration-links.ts), [gravação do vínculo](../../packages/db/src/registrations.ts)

## Contexto

O sistema guarda contrato e entrada em turma sem relação entre si. As telas deduzem a relação pela coincidência de datas. A página financeira do aluno passa a ser organizada por matrícula, que pode existir antes do contrato ou antes da turma.

A [ADR 0005](0005-separate-academic-and-commercial-calendars.md) separa os calendários acadêmico e comercial. A [ADR 0009](0009-separate-enrollment-from-pedagogical-placement.md) separa a entrada em turma da posição pedagógica. Esta proposta mantém as duas.

## O que o dono aceitou

- Matrícula é um período combinado do aluno na escola e dura o que foi combinado.
- Uma matrícula tem no máximo um contrato e uma sequência de turmas. Qualquer parte pode faltar e chegar depois.
- Renovar cria outra matrícula.
- A tela segue a versão E do protótipo.

## Escolhas técnicas

- `Registration` é a matrícula. `Enrollment` continua sendo o vínculo com uma turma.
- O contrato aponta para a matrícula, de forma opcional e única. O pedido só aponta para ela quando não tem contrato; uma restrição no banco garante isso.
- O período fica no contrato. A matrícula só guarda período próprio enquanto não há contrato, para não haver duas datas para o mesmo fato.
- Matrícula e turma se ligam por tabela própria, porque uma turma pode atravessar uma renovação.
- O banco não proíbe duas turmas ao mesmo tempo.
- Contrato sem matrícula aparece na leitura com o próprio id, e a matrícula dele é criada com esse id. A tela não depende do preenchimento dos dados antigos.
- Turma sem vínculo segue os contratos que coincidem com ela. Se dois contratos ocorrem ao mesmo tempo, a turma fica sem vínculo e a leitura informa isso.
- `settleRegistrations` é a única função que liga contrato, turma e matrícula. Quem grava contrato ou entrada em turma a chama no fim, na mesma transação. Ela refaz as contas do zero e grava só a diferença, então repetir não muda nada. O script de preenchimento usa a mesma função.
- Vínculo sem `backfill_reason` foi feito à mão e nunca é refeito. Com motivo, é automático e acompanha as datas. O caso ambíguo fica sem vínculo e não bloqueia ninguém.
- Matrícula combinada à mão, sem contrato e com período, recebe as turmas daquele período. O contrato que chega entra nela quando só ela e ele coincidem e as datas são as mesmas. Com datas diferentes, os dois ficam para uma pessoa decidir, e a matrícula mantém as datas dela.
- No dia da saída da turma ou do encerramento do contrato, o aluno já está fora. O último dia do semestre e o do contrato ainda contam. Assim, quem renova e troca de turma no mesmo dia fica com cada turma no seu contrato.
- A turma que começa no último dia de um contrato é da matrícula seguinte, não da antiga. Sem contrato seguinte, ela fica numa matrícula própria, sem contrato. Isso é comum porque um contrato de seis meses termina no mesmo dia do mês em que começou. Pelo mesmo motivo, dois contratos que dividem só o dia da virada não são simultâneos: a turma que já vinha fica nos dois.
- Contrato sem datas, ou que termina antes de começar, não liga nada. A página mostra a pendência com o mesmo motivo que o script informa, porque os dois usam a mesma função.
- A matrícula tem um ou mais semestres, gravados em `registration_semesters`, e é deles que sai o nome dela na tela. São os semestres em que ela cobre pelo menos metade, mais os das turmas dela com 30 dias ou mais em comum. Se nenhum serve, valem os semestres das turmas e, por fim, o primeiro que ela alcança. `settleRegistrations` refaz essa lista junto com os vínculos, e criar ou mudar um semestre também. Ninguém edita a lista à mão. Um contrato que passa do último semestre cadastrado mostra também os seguintes, pelo calendário habitual da escola, e eles só são gravados quando a escola os cadastra. Para um período anterior ao primeiro semestre cadastrado, a tela deduz o nome pelo calendário habitual da escola e nada é gravado.
- O risco de saída fica em `registrations.risk`. A Formação lê e grava ali, e guarda o motivo e o histórico nos eventos da proposta. `exit_risk_active` só é usado enquanto não há matrícula certa para a proposta.
- A Formação mostra o risco aberto até alguém resolver, mesmo que esteja numa matrícula anterior, e diz de qual período ele é. Resolver fecha só o que estava na tela. A revisão da proposta guarda a quais matrículas cada registro se refere, e cada risco mostra só o próprio motivo. Um registro antigo, sem essa indicação, só vale quando a proposta teve um único risco em toda a sua história, contando os já resolvidos. Nos outros casos, a Central diz que o motivo não foi informado.
- Toda gravação que muda contrato ou turma de um aluno segura uma trava compartilhada, e a mudança de datas do semestre segura a mesma trava sozinha. A ordem é sempre semestre, agenda, períodos, aluno e, só então, as linhas dele, tanto na Formação quanto na página do aluno. Se ainda assim o banco interromper uma de duas gravações simultâneas, quem perdeu recebe o aviso para conferir e salvar de novo.
- Entrar em turma sem contrato passa a gerar aviso, e não bloqueio, inclusive no worker.
- Desde 29/12/2026, o livro do próximo estágio sem compra paga também gera só aviso, na publicação e no dia da entrada. Muitos livros já pagos não foram registrados no sistema. Diferente do contrato, ele não deixa a confirmação pendente.

## Ordem dos descontos

O desconto fixo sai primeiro. O percentual de pontualidade é calculado sobre o que resta: R$ 100,00 com R$ 5,00 fixos e 10% de pontualidade custam R$ 85,50 até o vencimento. O dono aprovou essa ordem; trocá-la muda o que os alunos pagam.

O desconto fixo de cada cobrança fica gravado nela como ajuste, e é dele que a conta sai. A coluna do contrato guarda só a condição combinada. A página e o servidor usam a mesma função para calcular o valor de um dia.

## Consequências

As tabelas e colunas são novas e opcionais. A versão anterior do sistema continua funcionando com elas vazias. O preenchimento dos dados antigos é um [script](../../infra/deploy/README.md#matrículas-dos-alunos-que-já-estão-no-sistema) com simulação por padrão, que registra o motivo de cada vínculo e pode ser desfeito. O desfazer devolve os valores de antes de cada aluno, guardados numa linha oculta de `ActivityEvent`, e avisa quando o aluno mudou depois.

## Em aberto

- Vencimento no fim de semana pago no próximo dia útil: o dono ainda não decidiu.
- Juros sobre o que falta após pagamento parcial: a [ADR 0027](0027-use-one-prorated-monthly-interest-calculator.md) continua valendo até o dono decidir.
