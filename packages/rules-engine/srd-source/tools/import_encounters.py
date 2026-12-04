"""Importa a tabela de orçamento de XP dos encontros do SRD 5.2.1 (p. 202; nota 0129) para JSON.

Requisitos: Python 3.10+ e `pdftotext` (poppler) no PATH.

Uso (a partir da raiz do repositório):
    python packages/rules-engine/srd-source/tools/import_encounters.py [pdf] [saida.json]

Sem argumentos, lê `srd-source/SRD_CC_v5.2.1.pdf` e grava `src/srd/data/encounters.json`.

A tabela "XP Budget per Character" (o nível do grupo e o XP por personagem nas dificuldades baixa,
moderada e alta) vem do PDF. Conferências: os 20 níveis, uma linha cada, e os valores crescendo com o
nível e com a dificuldade; os dois exemplos do texto batem com a tabela.
"""

import json
import re
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
PDF = sys.argv[1] if len(sys.argv) > 1 else str(HERE.parent / "SRD_CC_v5.2.1.pdf")
OUT = sys.argv[2] if len(sys.argv) > 2 else str(HERE.parent.parent / "src" / "srd" / "data" / "encounters.json")

args = ["pdftotext", "-q", "-enc", "UTF-8", "-layout", "-f", "202", "-l", "202", PDF, "-"]
page = subprocess.run(args, capture_output=True, check=True).stdout.decode("utf-8")
# A tabela fica na coluna da direita: o nível e os três valores no fim de cada linha.
ROW = re.compile(r"(?:^|\s{2,})(\d{1,2})\s+([\d,]+)\s+([\d,]+)\s+([\d,]+)\s*$")
problems = []
rows = {}
for line in page.split("\n"):
    m = ROW.search(line)
    if not m:
        continue
    level = int(m.group(1))
    values = [int(v.replace(",", "")) for v in m.groups()[1:]]
    if 1 <= level <= 20:
        if level in rows:
            problems.append(f"nível repetido: {level}")
        rows[level] = values
budget = []
for level in range(1, 21):
    if level not in rows:
        problems.append(f"nível sem linha na tabela: {level}")
        continue
    low, moderate, high = rows[level]
    if not low < moderate < high:
        problems.append(f"nível {level}: os valores não crescem com a dificuldade")
    if budget and not (low >= budget[-1]["low"] and moderate >= budget[-1]["moderate"] and high >= budget[-1]["high"]):
        problems.append(f"nível {level}: os valores não crescem com o nível")
    budget.append({"level": level, "low": low, "moderate": moderate, "high": high})
# Os exemplos do texto: quatro personagens de nível 1 em baixa (50 x 4 = 200) e cinco de nível 3 em moderada (225 x 5 = 1.125).
flat = " ".join(page.split())
if "50 × 4, for a total of 200 XP" not in flat or (budget and budget[0]["low"] != 50):
    problems.append("exemplo 1 (50 x 4 = 200) não bate")
if "225 × 5, for a total of 1,125 XP" not in flat or (len(budget) > 2 and budget[2]["moderate"] != 225):
    problems.append("exemplo 2 (225 x 5 = 1.125) não bate")

with open(OUT, "w", encoding="utf-8", newline="\n") as fh:
    json.dump({"xpBudget": budget}, fh, indent=2, ensure_ascii=False)
    fh.write("\n")
print("níveis:", len(budget))
print("problemas:", len(problems))
for p in problems:
    print(" -", p)
sys.exit(1 if problems else 0)
