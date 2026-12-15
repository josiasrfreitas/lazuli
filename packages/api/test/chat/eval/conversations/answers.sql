-- ter turmas lista
select turma, hora from grade where dia='TUESDAY';

-- ter19 turmas lista
select turma from grade where dia='TUESDAY' and hora='19:00';

-- ter19n turmas numero
select count(*) from grade where dia='TUESDAY' and hora='19:00';

-- ter19prof docentes lista
select turma,docente from grade where dia='TUESDAY' and hora='19:00';

-- hoje aulas lista
select turma,hora from aulas where dia='2026-12-14';

-- amanha aulas lista
select turma,hora from aulas where dia='2026-12-15';

-- amanha14 aulas lista
select turma from aulas where dia='2026-12-15' and hora='14:00';

-- amanha14n aulas numero
select count(*) from aulas where dia='2026-12-15' and hora='14:00';

-- e1 turmas lista
select turma from turmas where turma like 'E1-%';

-- e1v vagas lista
select turma,livres from vagas where turma like 'E1-%';

-- e1vt vagas numero
select livres from vagas where turma='E1-TER/QUI-19:00';

-- e1ft vagas numero
select capacidade from vagas where turma='E1-TER/QUI-19:00';

-- e1nt matriculas numero
select matriculas from vagas where turma='E1-TER/QUI-19:00';

-- alice alocacao lista
select turma from ativos where nome='Alice Barbosa Costa';

-- alicehora turmas lista
select dia,hora from grade where id in (select id from ativos where nome='Alice Barbosa Costa');

-- aliceprof docentes lista
select docente from ativos where nome='Alice Barbosa Costa';

-- alicen matriculas numero
select matriculas from vagas where id in (select id from ativos where nome='Alice Barbosa Costa');

-- alicev vagas numero
select livres from vagas where id in (select id from ativos where nome='Alice Barbosa Costa');

-- dez calendario lista
select dia from fechados where mes='2026-12';

-- jan calendario lista
select dia from fechados where mes='2027-01';

-- jann calendario numero
select count(*) from fechados where mes='2027-01';

-- nov calendario lista
select dia from fechados where mes='2026-11';

-- novn calendario numero
select count(*) from fechados where mes='2026-11';

-- corrige turmas numero
select count(*) from grade where dia='TUESDAY';

-- dif aulas numero
select count(*) filter(where dia='2026-12-15')-count(*) filter(where dia='2026-12-14') from aulas;

-- cabe vagas numero
select greatest(0,7-livres) from vagas where turma='E1-TER/QUI-19:00';

-- ambigua alocacao esclarecer
select count(distinct aluno) candidatas from ativos where nome like 'Alice %';

-- natal calendario lista
select dia,(select count(*) from aulas where dia='2026-12-25') aulas from fechados where dia='2026-12-25';

-- abr contratos numero
select count(*) from contratos where mes='2027-04';

-- abrlista contratos lista
select nome from contratos where mes='2027-04';

-- mai contratos numero
select count(*) from contratos where mes='2027-05';

-- ano contratos numero
select count(*) from contratos where mes like '2027-%';

-- anomes contratos lista
select mes,count(*) from contratos where mes like '2027-%' group by mes;

-- mais contratos numero
select count(*) filter(where mes='2027-05')-count(*) filter(where mes='2027-04') from contratos;

-- fila fila numero
select count(*) from espera;

-- filastage fila lista
select estagio,count(*) from espera group by estagio;

-- filaorig fila lista
select origem,count(*) from espera group by origem;

-- leads interessados numero
select count(*) from "AdmissionCandidate" where deleted_at is null;

-- leadsstatus interessados lista
select status,count(*) from "AdmissionCandidate" where deleted_at is null group by status;

-- deficit fila numero
select greatest(0,(select count(*) from espera)-sum(livres)) from vagas where id in (select id from grade where dia='TUESDAY' and hora='19:00');

-- freqidade frequencia grafico
select faixa,round(avg(presente)*100,2) taxa from presencas group by faixa;

-- projecao previsao lista
select mes,sum(saldo) from saldos where mes between '2027-01' and '2027-03' group by mes;

-- prevjan previsao numero
select sum(saldo) from saldos where mes='2027-01';

-- prevfev previsao numero
select sum(saldo) from saldos where mes='2027-02';

-- causa previsao lacuna
select min(saldo_mes) janeiro,max(saldo_mes) fevereiro,'Não há alteração nem atribuição causal a publicidade' motivo from (select sum(saldo) saldo_mes from saldos where mes in ('2027-01','2027-02') group by mes) x;

-- recebnov recebido numero
select sum(valor) from caixa365 where mes='2026-11';

-- recebout recebido numero
select sum(valor) from caixa365 where mes='2026-10';

-- recebserie recebido grafico
select mes,sum(valor) from caixa365 where mes in ('2026-10','2026-11') group by mes;

-- recebdez recebido numero
select sum(valor) from caixa365 where mes='2026-12';

-- atraso atraso numero
select sum(saldo) from saldos where dia<'2026-12-14';

-- diferenca recebido numero
select sum(valor) filter(where mes='2026-11')-sum(valor) filter(where mes='2026-10') from caixa365;

-- negareceita recebido recusa
select 'revenue-totals' capacidade;

-- negadesp despesas recusa
select 'expenses' capacidade;

-- negacontrato contratos recusa
select 'contracts-receivables' capacidade;

-- segundaquem docentes lista
select turma,docente from grade where dia='MONDAY';

-- seg16quem docentes lista
select turma,docente from grade where dia='MONDAY' and hora='16:00';

-- seg16 turmas lista
select turma from grade where dia='MONDAY' and hora='16:00';

-- seg16n turmas numero
select count(*) from grade where dia='MONDAY' and hora='16:00';

-- seg turmas lista
select turma from grade where dia='MONDAY';

-- prox turmas lista
select c.portal_class_name turma from "Class" c join "ClassScheduleSlot" h on h.class_id=c.id join "Semester" s on s.id=c.semester_id where h.weekday='MONDAY' and s.name='2027.1' and c.deleted_at is null and h.deleted_at is null and c.status='ACTIVE';

-- terv vagas lista
select turma,livres from vagas where id in (select id from grade where dia='TUESDAY');

-- ter19v vagas lista
select turma,livres from noite where dia='TUESDAY';

-- ter19vs vagas numero
select sum(livres) from noite where dia='TUESDAY';

-- seg19vs vagas numero
select sum(livres) from noite where dia='MONDAY';

-- seg19v vagas lista
select turma,livres from noite where dia='MONDAY';

-- comparav vagas lista
select dia,sum(livres)-lead(sum(livres)) over(order by sum(livres) desc) diferenca from noite where dia in ('MONDAY','TUESDAY') group by dia order by sum(livres) desc limit 1;

-- amanha19 aulas lista
select turma from aulas where dia='2026-12-15' and hora='19:00';

-- amanha19n aulas numero
select count(*) from aulas where dia='2026-12-15' and hora='19:00';

-- hoje19n aulas numero
select count(*) from aulas where dia='2026-12-14' and hora='19:00';

-- hoje19 aulas lista
select turma from aulas where dia='2026-12-14' and hora='19:00';

-- dif19 aulas numero
select abs(count(*) filter(where dia='2026-12-15')-count(*) filter(where dia='2026-12-14')) from aulas where hora='19:00';

-- anofer calendario lista
select dia from fechados where mes like '2026-%';

-- anofern calendario numero
select count(*) from fechados where mes like '2026-%';

-- dezporque calendario lista
select reason from "SchoolClosedDay" where date='2026-12-25' and deleted_at is null;

-- ativos ativos numero
select count(*) from "Student" where status='ACTIVE' and deleted_at is null;

-- vinculos matriculas numero
select count(*) from ativos;

-- pessoas ativos numero
select count(distinct aluno) from ativos;

-- porstage matriculas lista
select coalesce(s.name,'Sem estágio') estagio,count(*) from ativos a left join "PedagogicalProgress" p on p.enrollment_id=a.vinculo and p.deleted_at is null and p.start_date<='2026-12-14' and (p.end_date is null or p.end_date>'2026-12-14') left join "Stage" s on s.id=p.stage_id group by 1;

-- duplos matriculas numero
select count(*) from (select aluno from ativos group by aluno having count(*)>1) x;

-- planos rematricula numero
select count(*) from propostas;

-- recusas rematricula numero
select count(*) from propostas where declined_at is not null;

-- recusaslista rematricula lista
select nome from propostas where declined_at is not null;

-- publicadas rematricula numero
select count(*) from propostas where published_at is not null;

-- saldo rematricula numero
select count(*) from propostas where declined_at is null;

-- faltas frequencia numero
select count(*) from novembro where presente=0;

-- faltast frequencia numero
select count(*) from novembro where terca and presente=0;

-- faltastlista frequencia lista
select turma,count(*) from novembro where terca and presente=0 group by turma;

-- presentest frequencia numero
select sum(presente) from novembro where terca;

-- presentes frequencia numero
select sum(presente) from novembro;

-- taxa frequencia numero
select round(avg(presente)*100,2) from novembro where terca;

-- repos reposicoes numero
select count(*) from reposicoes;

-- reposab reposicoes numero
select count(*) from reposicoes where presenca is null and cancelamento is null;

-- reposlista reposicoes lista
select nome from reposicoes where presenca is null and cancelamento is null;

-- reposcan reposicoes numero
select count(*) from reposicoes where cancelamento is not null;

-- reposfech reposicoes numero
select count(*) from reposicoes where cancelamento is not null or presenca is not null;

-- notas notas numero
select round(avg(nota),2) from notas;

-- baixas notas numero
select count(*) from notas where nota<60;

-- notasn notas numero
select count(nota) from notas;

-- notapct notas numero
select round(avg((nota<60)::int)*100,2) from notas;

-- saude saude numero
select count(*) from risco;

-- saudelista saude lista
select nome from risco;

-- desp despesas numero
select sum(valor) from gastos where mes='2026-12';

-- desplista despesas lista
select motivo,sum(valor) from gastos where mes='2026-12' group by motivo;

-- despnov despesas numero
select sum(valor) from gastos where mes='2026-11';

-- despserie despesas tabela
select mes,sum(valor) from gastos where mes in ('2026-11','2026-12') group by mes;

-- despcausa despesas lacuna
select sum(valor) filter(where mes='2026-11')-sum(valor) filter(where mes='2026-12') queda,'Sem registro de negociação de desconto' motivo from gastos;

-- carga carga lista
select docente,count(*) from aulas where dia='2026-12-15' group by docente;

-- cargahj carga lista
select docente,count(*) from aulas where dia='2026-12-14' group by docente;

-- cargahj19 carga lista
select docente,count(*) from aulas where dia='2026-12-14' and hora='19:00' group by docente;

-- pend pendencias numero
select count(*) from aulas where dia between '2026-11-01' and '2026-11-30' and confirmada is null;

-- pendturma pendencias lista
select turma,count(*) from aulas where dia between '2026-11-01' and '2026-11-30' and confirmada is null group by turma;

-- pendout pendencias numero
select count(*) from aulas where dia between '2026-10-01' and '2026-10-31' and confirmada is null;

-- negacarga carga recusa
select 'teacher-performance' capacidade;

-- atrasoq atraso numero
select count(*) from saldos where dia<'2026-12-14' and saldo>0;

-- atrasnov atraso numero
select count(*) from saldos where mes='2026-11' and saldo>0;

-- comparap previsao numero
select sum(saldo) filter(where mes='2027-01')-sum(saldo) filter(where dia<'2026-12-14') from saldos;

-- arquivados interessados numero
select count(*) from "AdmissionCandidate" where deleted_at is null and status='ARCHIVED';
