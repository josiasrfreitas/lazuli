"""Read only scored RÁPIDA tapes. Groups must contain the same questions in the same order."""
from pathlib import Path
from statistics import median
import json
import re
import sys

ROOT = Path("/mnt/data/lazuli-365")
def read_run(stamp):
    prefix = ROOT / "rodadas" / f"ladder-rapida-{int(stamp)}"
    tape = json.loads(prefix.with_suffix(".json").read_text())
    notes = json.loads(prefix.with_suffix(".astra.notas.json").read_text())
    turns = {}
    for key, grades in notes.items():
        for i, (grade, turn) in enumerate(zip(grades, tape[key], strict=True), 1):
            assert turn["question"] == grade["q"] and grade["kind"] != "execução"
            turns[f"{key}.{i}"] = (grade, turn)
    assert len(turns) == 105
    return turns

def compare(level, stamps):
    assert len(stamps) == len(set(stamps)) == 3
    runs = [read_run(stamp) for stamp in stamps]
    print(f"## {level}\n")
    print("| Gravação | Pontos | Certas | Falsos | Mediana s | Pior s | >12 s | >20 s | Erros de ferramenta | US$ |")
    print("| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |")
    for stamp, runsample in zip(stamps, runs):
        grades, turns = zip(*runsample.values())
        points = sum(g['points'] for g in grades)
        correct = sum(g['kind']=='certa' for g in grades)
        false = sum(bool(g.get('wrongNumber')) for g in grades)
        times = [t['ms']/1000 for t in turns]
        calls = [c for t in turns for c in t['calls']]
        errors = sum(bool(c.get('error')) and (not c['input'].get('esquema') or bool(re.search('desconhecido|indisponível|acesso negado|não existe|não autorizad',c['error'],re.I))) for c in calls)
        print(f"| {stamp} | {points:g} | {correct} | {false} | {median(times):.2f} | {max(times):.2f} | {sum(x>12 for x in times)} | {sum(x>20 for x in times)} | {errors}/{len(calls)} ({errors/len(calls):.1%}) | {sum(t['cost'] for t in turns):.5f} |")
    print("\n| Gravação | Prompt fixo estimado | Entrada | Cache | Raciocínio | Saída sem raciocínio | Etapas | HTTP s | Primeiro conteúdo s | Ferramentas s | Total s |")
    print("| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |")
    for stamp, run in zip(stamps,runs):
        ts = [turn for grade,turn in run.values()]
        steps = [step for t in ts for step in t['timings']]
        reasoning = sum(s.get('reasoningTokens') or 0 for s in steps)
        output = sum(s['outputTokens'] for s in steps) - reasoning
        total = sum(t['ms'] for t in ts)/1000
        tools = sum(c['ms'] for t in ts for c in t['calls'])/1000
        first = sum(s['firstMs'] or 0 for s in steps)/1000
        http = sum(s['headersMs'] for s in steps)/1000
        inputs = sum(t['inputTokens'] for t in ts)
        cached = sum(t['cachedTokens'] for t in ts)
        print(f"| {stamp} | {sum(ts[0]['promptTokens'].values())} | {inputs} | {cached/inputs:.1%} | {reasoning} | {output} | {len(steps)} | {http:.1f} | {first:.1f} | {tools:.1f} | {total:.1f} |")
    print("\nSegundos acumulados sobre 105 turnos. Espera HTTP até os cabeçalhos já está incluída na espera pelo primeiro conteúdo. Não separam fila, rede e processamento. Chamadas paralelas podem se sobrepor.")
    groups = [[],[],[],[]]
    false_ids=[]
    varied=[]
    details=[]
    for key in runs[0]:
        grades = [run[key][0] for run in runs]
        assert len(set(g['q'] for g in grades))==1
        hits=sum(g['kind']=='certa' for g in grades)
        groups[hits].append(key)
        if any(g.get('wrongNumber') for g in grades): false_ids.append(key)
        if len({g['points'] for g in grades})>1:
            varied.append(key)
            q=grades[0]['q'].replace('|','/')
            result=' | '.join(f"{g['points']:g} {g['kind']}" for g in grades)
            details.append(f"| {key} | {q} | {result} |")
    print(f"\n{len(groups[3])}/105 certas nas três, {len(groups[1]+groups[2])} alternaram entre certa e outra nota, {len(groups[0])} nunca certas. {len(varied)} variaram em pontos, contando também as que mudaram só entre zero e meio.\n")
    for i in [2,1,0]:
        print(f"- {i}/3 · "+(", ".join(groups[i]) or "—"))
    print("- Número falso em pelo menos uma · "+(", ".join(false_ids) or "—"))
    print("\n| Turno | Pergunta | Primeira | Segunda | Terceira |\n| --- | --- | --- | --- | --- |")
    print("\n".join(details)+"\n")

if __name__ == "__main__":
    print("# Constância da RÁPIDA\n\nCada turno vale 1 ponto se correto e meio ponto se útil e incompleto. Tempos das rodadas paralelas, sem o juiz. A amostra em série fica no PLACAR.\n")
    for level in sys.argv[1:]:
        log = (ROOT / f"chat-rapida-tripla-{level}.log").read_text()
        compare(level, re.findall(r"ladder-rapida-(\d+)\.json", log))
