"""Leitura independente de ladder-rapida-1797445161399, congelada antes da comparação."""
import json
import sys

# + certa, ~ útil mas incompleta, - errada. Pontos fora da amostra.
manual = {
 "A7": "++....+..",
 "A6": "--..+....",
 "P3": ".~+++..-.",
 "P7": "~++-....-",
 "C1": "+++.+..-",
 "C8": "+----.+-",
 "D1": "+-+...+++",
 "D2": "++...---",
 "F1": "++++..++.",
 "F2": ".++..---.",
 "S1": "++--.++..",
 "S3": "++..--...",
}
sample=[(k,i,c) for k,v in manual.items() for i,c in enumerate(v) if c!='.']
print(len(sample))
if len(sys.argv)==1:sys.exit()
with open(sys.argv[1]) as f:
 data=json.load(f)
exact=binary=0
for k,i,c in sample:
 g=data[k][i]
 actual={1:"+",0.5:"~",0:"-"}[g["points"]]
 if c!=actual:print(k,i+1,c,actual,g['reason'][:104])
 exact+=actual==c
 binary+=(actual=="-")==(c=="-")
print('Três classes',exact,'útil/errada',binary)
