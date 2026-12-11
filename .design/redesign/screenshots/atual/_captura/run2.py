from cap import *
S="b974fe63-c57f-5dc5-e58d-864b52e11441"; C="05c11b5f-d352-6d80-8b7c-aa867b9bd25d"; T="a3beac3d-00c7-4202-82b6-3b8e7a403ebd"

def firstlink(listpath,prefix):
    goto(listpath)
    v=ev('JSON.stringify([...document.querySelectorAll("a[href]")].map(a=>a.getAttribute("href")))')
    import re
    for h in (v or []):
        if re.match(prefix+r"/[0-9a-f-]{36}",h): return h
    return None

page("administracao/log-atividades","/atividades","log")
page("administracao/ajustes","/ajustes","localizacao")
page("administracao/ajustes","/ajustes?secao=financeiro","financeiro")
page("administracao/ajustes-presenca","/configuracoes/presenca","presenca-redirect",expect="/ajustes",note="redireciona para /ajustes")
page("administracao/organizacao","/organizacao","organizacao")
page("administracao/perfil","/perfil","perfil")
page("publico/403","/403","403")
page("publico/403-professor-como-admin","/professor","403-area-professor",expect="*")
for p,n in [("/presenca","presenca"),("/presenca/previa","previa"),("/presenca/previa/projecao","previa-projecao"),("/presenca/projecao","projecao")]:
    page("publico/presenca",p,n,expect="*")
page("publico/documentos","/documentos","aluno",expect="*")
page("publico/documentos","/documentos/professor","professor",expect="*")
page("publico/cadastrar-senha","/cadastrar-senha","cadastrar-senha",expect="*")
print("DONE")
