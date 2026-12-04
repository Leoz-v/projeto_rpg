"""Importa as armadilhas de exemplo do SRD 5.2.1 (pp. 199-201; nota 0128) para JSON.

Requisitos: Python 3.10+ e `pdftotext` (poppler) no PATH.

Uso (a partir da raiz do repositório):
    python packages/rules-engine/srd-source/tools/import_traps.py [pdf] [saida.json]

Sem argumentos, lê `srd-source/SRD_CC_v5.2.1.pdf` e grava `src/srd/data/traps.json`.

O texto de cada armadilha (a classificação, o gatilho, a duração e a descrição até a escala) vem do
PDF. A mecânica (a salvaguarda, o dano, as condições, a área e a escala por faixa de nível) é curada
aqui, com as citações do SRD que a apoiam: o importador confere que cada uma aparece no texto.
"""

import json
import re
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
PDF = sys.argv[1] if len(sys.argv) > 1 else str(HERE.parent / "SRD_CC_v5.2.1.pdf")
OUT = sys.argv[2] if len(sys.argv) > 2 else str(HERE.parent.parent / "src" / "srd" / "data" / "traps.json")


def text(first, last):
    args = ["pdftotext", "-q", "-enc", "UTF-8", "-f", str(first), "-l", str(last), PDF, "-"]
    out = subprocess.run(args, capture_output=True, check=True).stdout.decode("utf-8")
    out = out.replace("\f", "\n").replace("’", "'").replace("‘", "'").replace("“", '"').replace("”", '"').replace("–", "-")
    return [re.sub(r" {2,}", " ", l.strip()) for l in out.split("\n")]


def is_footer(s):
    return re.fullmatch(r"\d+ System Reference Document 5\.2(\.1)?", s) is not None


def snake(name):
    return re.sub(r"[^a-z0-9]+", "_", name.lower().replace("'", "")).strip("_")


def dmg(dice, type_):
    return {"dice": dice, "type": type_}


def tier(levels, dc=None, damage=None, area=None):
    t = {"levels": levels}
    if dc:
        t["dc"] = dc
    if damage:
        t["damage"] = damage
    if area:
        t["area"] = area
    return t


def cone(length):
    return {"shape": "cone", "length": length}


# Nome -> (curadoria, citações). `targets`: na armadilha escondida, o efeito vale para quem entrou ou para todos na área.
TRAPS = {
    "Collapsing Roof": ({"targets": "area", "size": 10,
                         "effect": {"save": {"ability": "dex", "dc": 13}, "damage": [dmg("2d10", "bludgeoning")], "onSuccess": "half",
                                    "failNote": "O entulho deixa a área como terreno difícil"},
                         "tiers": [tier("5-10", 15, [dmg("4d10", "bludgeoning")]), tier("11-16", 17, [dmg("10d10", "bludgeoning")]),
                                   tier("17-20", 19, [dmg("18d10", "bludgeoning")])]},
                        ["Each creature beneath the unstable section of ceiling must succeed on a DC 13 Dexterity saving throw, taking 11 (2d10) Bludgeoning damage on a failed save or half as much damage",
                         "5-10 22 (4d10) 15", "11-16 55 (10d10) 17", "17-20 99 (18d10) 19"]),
    "Falling Net": ({"targets": "creature", "size": 10,
                     "effect": {"save": {"ability": "dex", "dc": 10}, "conditions": ["restrained"],
                                "failNote": "Até escapar: uma ação e Força (Atletismo) com a mesma CD; Enorme ou maior passa sozinho"},
                     "tiers": [tier("5-10", 12), tier("11-16", 14), tier("17-20", 16)]},
                    ["The target must succeed on a DC 10 Dexterity saving throw or have the Restrained condition until it escapes",
                     "DC 12 at levels 5-10, DC 14 at levels 11-16, or DC 16 at levels 17-20"]),
    "Fire-Casting Statue": ({"targets": "creature", "size": 5, "resets": True,
                             "effect": {"save": {"ability": "dex", "dc": 15}, "damage": [dmg("2d10", "fire")], "onSuccess": "half", "area": cone(15)},
                             "tiers": [tier("5-10", damage=[dmg("4d10", "fire")], area=cone(30)), tier("11-16", damage=[dmg("10d10", "fire")], area=cone(60)),
                                       tier("17-20", damage=[dmg("18d10", "fire")], area=cone(120))]},
                            ["a nearby statue exhales a 15-foot Cone of magical flame",
                             "Each creature in the Cone must succeed on a DC 15 Dexterity saving throw, taking 11 (2d10) Fire damage on a failed save or half as much damage",
                             "the trap resets at the start of the next turn"]),
    "Hidden Pit": ({"targets": "creature", "size": 5,
                    "effect": {"damage": [dmg("1d6", "bludgeoning")], "failNote": "Cai no fosso de 3 m; sair exige deslocamento de escalada ou magia"},
                    "tiers": [tier("5-10", damage=[dmg("3d6", "bludgeoning")]), tier("11-16", damage=[dmg("6d6", "bludgeoning")]),
                              tier("17-20", damage=[dmg("12d6", "bludgeoning")])]},
                   ["A creature that falls into the pit takes 3 (1d6) Bludgeoning damage from the fall"]),
    "Poisoned Darts": ({"targets": "creature", "size": 5, "resets": True,
                        "effect": {"save": {"ability": "dex", "dc": 13}, "damage": [dmg("1d6", "poison")], "hits": "1d3"},
                        "tiers": [tier("5-10", damage=[dmg("2d6", "poison")]), tier("11-16", damage=[dmg("4d6", "poison")]),
                                  tier("17-20", damage=[dmg("7d6", "poison")])]},
                       ["must succeed on a DC 13 Dexterity saving throw or be struck by 1d3 darts, taking 3 (1d6) Poison damage per dart",
                        "7 (2d6) at levels 5-10, 14 (4d6) at levels 11-16, or 24 (7d6) at levels 17-20", "if it has activated fewer than three times"]),
    "Poisoned Needle": ({"targets": "creature", "size": 5,
                         "effect": {"save": {"ability": "con", "dc": 11}, "damage": [dmg("1d10", "poison")], "onSuccess": "half", "conditions": ["poisoned"],
                                    "failNote": "Envenenado por 1 hora"},
                         "tiers": [tier("5-10", 13, [dmg("2d10", "poison")]), tier("11-16", 15, [dmg("4d10", "poison")]),
                                   tier("17-20", 17, [dmg("10d10", "poison")])]},
                        ["The creature makes a DC 11 Constitution saving throw. On a failed save, the creature takes 5 (1d10) Poison damage and has the Poisoned condition for 1 hour",
                         "5-10 11 (2d10) 13", "11-16 22 (4d10) 15", "17-20 55 (10d10) 17"]),
    "Rolling Stone": ({"targets": "creature", "size": 5, "notice": True,
                       "effect": {"save": {"ability": "dex", "dc": 15}, "damage": [dmg("10d10", "bludgeoning")], "conditions": ["prone"]}},
                      ["the stone gets a +8 bonus on its Initiative roll",
                       "that creature must succeed on a DC 15 Dexterity saving throw or take 55 (10d10) Bludgeoning damage and have the Prone condition"]),
    "Spiked Pit": ({"targets": "creature", "size": 5,
                    "effect": {"damage": [dmg("1d6", "bludgeoning"), dmg("2d8", "piercing")], "failNote": "Cai no fosso de 3 m com estacas; sair exige deslocamento de escalada ou magia"},
                    "tiers": [tier("5-10", damage=[dmg("3d6", "bludgeoning"), dmg("3d8", "piercing")]),
                              tier("11-16", damage=[dmg("6d6", "bludgeoning"), dmg("8d8", "piercing")]),
                              tier("17-20", damage=[dmg("12d6", "bludgeoning"), dmg("13d8", "piercing")])]},
                   ["takes 3 (1d6) Bludgeoning damage from the fall plus 9 (2d8) Piercing damage from the spikes",
                    "10 (3d6) Bludgeoning plus 13 (3d8) Piercing", "21 (6d6) Bludgeoning plus 36 (8d8) Piercing", "42 (12d6) Bludgeoning plus 57 (13d8) Piercing"]),
}

problems = []
lines = [l for l in text(199, 201) if l and not is_footer(l)]
start = lines.index("Example Traps")
lines = lines[start + 2:]
names = list(TRAPS)
heads = []
for name in names:
    if name not in lines:
        problems.append(f"armadilha sem título no PDF: {name}")
        continue
    heads.append((lines.index(name), name))
heads.sort()
traps = []
for n, (at, name) in enumerate(heads):
    block = lines[at + 1:(heads[n + 1][0] if n + 1 < len(heads) else len(lines))]
    flat = " ".join(block)
    severity = block[0]
    level = re.search(r"Levels (\d+)-(\d+)", severity)
    trigger = re.search(r"Trigger: (.+?) Duration:", flat)
    duration = re.search(r"Duration: (.+?)(?= (?:When|This|A |The |A poisoned))", flat)
    if not level or not trigger or not duration:
        problems.append(f"{name}: classificação, gatilho ou duração não reconhecidos")
        continue
    # A descrição: o texto depois da duração, até o parágrafo da escala (as tabelas ficam nos `tiers`).
    body = flat[duration.end():].strip()
    body = re.sub(r"(At Higher Levels\. .+?(?:table\.|20\.))( .*)?$", r"\1", body)
    curated, quotes = TRAPS[name]
    for q in quotes:
        if q not in flat:
            problems.append(f"{name}: curadoria sem o texto de apoio '{q}'")
    trap = {"id": snake(name), "name": name, "severity": severity, "levels": f"{level.group(1)}-{level.group(2)}",
            "trigger": trigger.group(1), "duration": duration.group(1), **curated, "description": body}
    traps.append(trap)

ORDER = ["id", "name", "severity", "levels", "trigger", "duration", "targets", "size", "resets", "notice", "effect", "tiers", "description"]
traps = [{k: t[k] for k in ORDER if k in t} for t in traps]
with open(OUT, "w", encoding="utf-8", newline="\n") as fh:
    json.dump(traps, fh, indent=2, ensure_ascii=False)
    fh.write("\n")
print("armadilhas:", len(traps))
print("problemas:", len(problems))
for p in problems:
    print(" -", p)
sys.exit(1 if problems else 0)
