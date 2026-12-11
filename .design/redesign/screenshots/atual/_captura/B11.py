from sub import *
S="b974fe63-c57f-5dc5-e58d-864b52e11441"; C="05c11b5f-d352-6d80-8b7c-aa867b9bd25d"
page("inicio/home","/","home-escuro",theme="dark")
page("pedagogico/ficha-aluno",f"/alunos/{S}","visao-geral-escuro",theme="dark")
ev('Object.keys(localStorage).filter(k=>k.startsWith("lazuli.admin-mobile-notice")).forEach(k=>localStorage.removeItem(k));1')
goto("/",390,844); time.sleep(3); snap("inicio/home","aviso-celular-390"); click("Entendi, continuar"); time.sleep(2); shot("inicio/home","home-390",390,844)
for f,p,n in [("pedagogico/ficha-aluno",f"/alunos/{S}","visao-geral-390"),("pedagogico/ficha-turma",f"/turmas/{C}","visao-geral-390"),("financeiro/recebiveis","/recebiveis","lista-390")]:
    goto(p,390,844); time.sleep(3); shot(f,n,390,844)
ev('Object.keys(localStorage).filter(k=>k.startsWith("lazuli.admin-mobile-notice")).forEach(k=>localStorage.removeItem(k));1')
page("pedagogico/acompanhamento-intervencao","/acompanhamento/intervencoes/2e1dec54-9ad0-7e76-1fa7-ba9eae4b1191","intervencao",expect="*")
goto("/turmas/formacao"); time.sleep(4); click("Revisar vínculos"); time.sleep(3); snap("pedagogico/formacao-turmas","revisar-vinculos"); closeall()
vp(1440,900); ev('localStorage.setItem("lazuli-theme","light");1')
print("DONE")
