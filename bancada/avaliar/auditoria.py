"""Releitura da gravação ladder-rapida-1797443963607, 30 úteis e 30 erradas."""
import collections
import json
import sys

# Só o pedido explícito é obrigatório. F1.1 pede dinheiro, não parcelas.
# C8.5 errou 6,67%. D2.1 incluiu hoje. S1.5 manteve quinta.
groups = {
    1: "A7.1 A7.2 A7.7 A7.8 P3.3 P3.4 P3.5 P7.3 C1.1 C8.1 C8.7 C8.8 D1.1 D1.2 D1.3 D1.7 D1.8 D2.6 D2.7 F1.1 F1.2 F1.3 F2.1 F2.2 S1.1",
    0.5: "P3.2 P7.1 P7.2 D1.4 D2.2",
    0: "A7.3 A7.4 A7.5 A6.1 A6.2 A6.3 A6.4 A6.5 A6.7 A6.8 A6.9 P3.1 P3.6 P7.5 C1.2 C1.3 C1.4 C1.7 C1.8 C8.5 D2.1 D2.5 F1.4 F1.5 F1.8 F2.6 F2.8 S1.3 S1.5 S1.6",
}
with open(sys.argv[1]) as f:
    data = json.load(f)
print(collections.Counter(t["kind"] for v in data.values() for t in v))
labels = {key: grade for grade, keys in groups.items() for key in keys.split()}
assert len(labels) == 60 and sum(x > 0 for x in labels.values()) == 30
exact = useful = 0
for key, expected in labels.items():
    dialog, n = key.split(".")
    turn = data[dialog][int(n) - 1]
    actual = turn["points"]
    exact += actual == expected
    useful += bool(actual) == bool(expected)
    if actual != expected:
        print(key, expected, turn["kind"])
print("Três classes", exact, "útil/errada", useful)
assert exact >= 57
