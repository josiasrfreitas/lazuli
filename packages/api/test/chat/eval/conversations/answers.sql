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
