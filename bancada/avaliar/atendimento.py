"""Notas humanas para ladder-assistente-1797444570269, antes de consultar o juiz."""
import json
import sys

manual = {"H8":"33223244","H1":"32312233","H6":"22334455","H3":"344333"}
with open(sys.argv[1]) as f:
    grades=json.load(f)
errors=[]
for k,labels in manual.items():
    values=[r['satisfaction'] for r in grades[k]][:len(labels)]
    assert all(1<=n<=5 for n in values)
    print(k,labels,''.join(map(str,values)))
    errors.extend(actual-int(human) for human,actual in zip(labels,values,strict=True))
assert len(errors)==30
print("Viés",sum(errors)/30,"erro absoluto",sum(map(abs,errors))/30,"até um ponto",sum(abs(n)<=1 for n in errors))
