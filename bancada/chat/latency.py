"""Compare saved DEV turns locally, without calling a provider or opening sealed cases."""
import json
import statistics
import sys
from pathlib import Path

base = Path("/mnt/data/lazuli-365/rodadas")
def load(stamp):
    tape = json.loads((base / f"ladder-rapida-{int(stamp)}.json").read_text())
    return [(f"{key}.{i+1}", turn) for key, turns in tape.items() for i,turn in enumerate(turns)]

def tool(call):
    args = call["input"]
    name = args.get("nome",args.get("key",args.get("motor",call["tool"])))
    return name + ("?" if args.get("esquema") else "!" if call.get("error") else "")

def summary(level,stamp):
    rows=load(stamp)
    turns=[t for _,t in rows]
    steps=[s for t in turns for s in t.get("timings",[])]
    calls=[c for t in turns for c in t["calls"]]
    durations=[t["ms"]/1000 for t in turns]
    total=sum(durations)
    first=sum(s["firstMs"] or 0 for s in steps)/1000
    tools=sum(c["ms"] for c in calls)/1000
    print(f"| {level} | {stamp} | {len(turns)} | {statistics.median(durations):.2f} | {max(durations):.2f} | {sum(x>12 for x in durations)} | {total:.1f} | {first:.1f} ({first/total:.0%}) | {len(steps)} | {len(calls)} | {tools:.1f} | {sum(t['cost'] for t in turns):.5f} |")
    return rows

def report(low,medium):
    print("# Tempo por turno na RÁPIDA\n")
    print("Ambas as rodadas usam 12 conversas paralelas. Os tempos em segundos somam a experiência de cada turno e não representam duração de parede. Ferramentas simultâneas podem se sobrepor. O primeiro conteúdo pode ser chamada, texto ou raciocínio. A espera até ele inclui rede, fila e processamento interno do provedor. A gravação não permite separar esses três componentes.\n")
    print("| Nível | Gravação | Turnos | Mediana | Pior | >12 s | Soma | Até primeiro conteúdo de cada etapa | Etapas | Chamadas | Ferramentas | US$ |")
    print("| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |")
    simple=summary("low",low)
    rows=summary("medium",medium)
    def detail(key,steps,calls):
        first=sum(s["firstMs"] or 0 for s in steps)/1000
        headers=sum(s["headersMs"] for s in steps)/1000
        reason=sum(s.get("reasoningTokens") or 0 for s in steps)
        output=sum(s["outputTokens"] for s in steps)-reason
        final=steps[-1]
        errors=sum(bool(c.get("error")) and not c["input"].get("esquema") for c in calls)
        print(f"| {key} | {headers:.2f} | {first:.2f} | {reason} | {output} | {final['outputTokens']-(final.get('reasoningTokens') or 0)} | {errors}/{len(calls)} |")
    if all("headersMs" in step for _,t in simple+rows for step in t["timings"]):
        print("\n## Onde o tempo foi gasto\n")
        print("Tempos cumulativos em segundos até os cabeçalhos HTTP e o primeiro conteúdo por etapa. A saída inclui argumentos de ferramentas e texto, excluindo raciocínio. A resposta final conta só a última etapa do turno. Erros excluem pedidos de esquema.\n")
        print("| Nível e turno | HTTP | Primeiro conteúdo | Tokens de raciocínio | Saída | Resposta final | Erros/chamadas |")
        print("| --- | ---: | ---: | ---: | ---: | ---: | ---: |")
        slow={k for k,_ in sorted(rows,key=lambda p:-p[1]["ms"])[:10]} | {"A6.4","S3.9"}
        for level,measurements in [("low",simple),("medium",rows)]:
            for key,t in measurements:
                if key in slow and t["timings"]:
                    detail(level+" "+key,t["timings"],t["calls"])
    print("\n## Dez maiores tempos em medium\n")
    print("Cada par indica segundos até o primeiro conteúdo e segundos totais da etapa. A lista de chamadas segue a ordem de início. ? indica consulta de esquema e ! indica erro.\n")
    for key,t in sorted(rows,key=lambda p:-p[1]["ms"])[:10]:
        steps=t.get("timings",[])
        print(f"### {key} · {t['ms']/1000:.2f} s · {t['question']}\n")
        print(f"- {len(steps)} etapas · "+", ".join(f"{(s['firstMs'] or 0)/1000:.2f}/{s['stepMs']/1000:.2f}" for s in steps))
        print(f"- {len(t['calls'])} chamadas · {sum(c['ms'] for c in t['calls'])/1000:.2f} s · "+", ".join(map(tool,t["calls"]))+"\n")

if __name__=="__main__":
    report(*sys.argv[1:])
