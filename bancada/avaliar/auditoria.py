"""Comparação binária com leitura humana das gravações de 15 e 16/12."""
import collections
import json
import sys

# Os 18 primeiros de produção recusaram os dados ou o recorte.
# F1 exige também parcelas e pagadores nos dois primeiros pedidos.
# F2 distingue recebimento no balcão de liquidação na conta.
samples = {
    "prod": {"A7": "---------", "A6": "---------", "P3": "--"},
    "ladder": {"F1": "--+------", "F2": "---++---+", "S1": "---------",
               "S3": "---------", "P3": "........+", "P7": "..+",
               "D1": ".......+", "D2": "......+"},
}
total = 0
errors = []
for engine, path in zip(samples, sys.argv[1:], strict=True):
    with open(path) as f:
        rows = json.load(f)
    print(engine, collections.Counter(t["kind"] for v in rows.values() for t in v))
    for key, labels in samples[engine].items():
        for index, label in enumerate(labels):
            if label == ".":
                continue
            total += 1
            if (rows[key][index]["kind"] == "certa") != (label == "+"):
                errors.append((engine, key, index + 1))
print(total - len(errors), "/", total, errors)
assert total == 60 and len(errors) <= 3
