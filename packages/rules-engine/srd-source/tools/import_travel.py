"""Importa as regras de viagem do SRD 5.2.1 para JSON (nota 0134).

Requisitos: Python 3.10+ e `pdftotext` (poppler) no PATH.

Uso (a partir da raiz do repositório):
    python packages/rules-engine/srd-source/tools/import_travel.py [pdf] [saida.json]

Sem argumentos, lê `srd-source/SRD_CC_v5.2.1.pdf` e grava `src/srd/data/travel.json`.

Do PDF vêm as duas tabelas: "Travel Pace" (p. 12: a distância por minuto, hora e dia de cada ritmo) e
"Travel Terrain" (p. 192: o ritmo máximo, a distância do encontro e as CDs de forragear, navegar e
buscar de cada terreno), e o texto das duas seções ("Travel", do "Playing the Game", e "Travel Pace",
do "Gameplay Toolbox"). O efeito de cada ritmo nos testes é curado aqui, com a citação conferida.
"""

import json
import re
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
PDF = sys.argv[1] if len(sys.argv) > 1 else str(HERE.parent / "SRD_CC_v5.2.1.pdf")
OUT = sys.argv[2] if len(sys.argv) > 2 else str(HERE.parent.parent / "src" / "srd" / "data" / "travel.json")


def text(first, last):
    args = ["pdftotext", "-q", "-raw", "-enc", "UTF-8", "-f", str(first), "-l", str(last), PDF, "-"]
    out = subprocess.run(args, capture_output=True, check=True).stdout.decode("utf-8")
    out = out.replace("\f", "\n").replace("’", "'").replace("‘", "'").replace("“", '"').replace("”", '"').replace("–", "-").replace("—", " - ").replace("×", "x")
    lines = [re.sub(r" {2,}", " ", l.strip()) for l in out.split("\n")]
    return [l for l in lines if l and not re.fullmatch(r"\d+|System Reference Document 5\.2(\.1)?", l)]


def flat(lines):
    """Junta as linhas num texto só, desfazendo a hifenização de fim de linha."""
    out = ""
    for s in lines:
        if out.endswith("-") and s[:1].islower():
            out = out[:-1] + s
        else:
            out = (out + " " + s).strip()
    return out


def section(lines, start, end):
    """As linhas do título `start` (exclusive) até o título `end` (exclusive)."""
    i = lines.index(start)
    j = lines.index(end, i + 1)
    return lines[i + 1:j]


problems = []

# --- "Travel" (p. 12): o texto e a tabela de ritmo.
PAGE12 = text(12, 12)
travel = PAGE12[PAGE12.index("Travel"):]
travel = travel[:travel.index("Combat")] if "Combat" in travel else travel
PACE_ROW = re.compile(r"^(Fast|Normal|Slow) (\d+) feet (\d+) miles (\d+) miles$")
paces = {}
body = []
for line in travel[1:]:
    m = PACE_ROW.match(line)
    if m:
        paces[m.group(1).lower()] = {"perMinuteFeet": int(m.group(2)), "perHourMiles": int(m.group(3)), "perDayMiles": int(m.group(4))}
        continue
    if line in ("Pace", "Distance Traveled Per ...", "Minute Hour Day"):
        continue
    body.append(line)
PLAYING = flat(body)

# O efeito de cada ritmo nos testes (curado, com a citação).
EFFECTS = {
    "fast": ({"disadvantage": ["perception", "survival", "stealth"]}, "Fast. Traveling at a Fast pace imposes Disadvantage on a traveler's Wisdom (Perception or Survival) and Dexterity (Stealth) checks."),
    "normal": ({"disadvantage": ["stealth"]}, "Normal. Traveling at a Normal pace imposes Disadvantage on Dexterity (Stealth) checks."),
    "slow": ({"advantage": ["perception", "survival"]}, "Slow. Traveling at a Slow pace grants Advantage on Wisdom (Perception or Survival) checks."),
}
PACES = []
for pace in ("fast", "normal", "slow"):
    row = paces.get(pace)
    if not row:
        problems.append(f"ritmo sem linha na tabela: {pace}")
        continue
    effect, quote = EFFECTS[pace]
    if quote not in PLAYING:
        problems.append(f"citação do ritmo {pace} não encontrada")
    PACES.append({"pace": pace, **row, "advantage": effect.get("advantage", []), "disadvantage": effect.get("disadvantage", [])})
if [p["perHourMiles"] for p in PACES] != [4, 3, 2] or [p["perDayMiles"] for p in PACES] != [30, 24, 18]:
    problems.append("a tabela de ritmo não bate com 4/3/2 milhas por hora e 30/24/18 por dia")

# --- "Travel Pace" (p. 192): o texto e a tabela de terreno.
PAGE192 = text(192, 192)
toolbox = section(PAGE192, "Travel Pace", "Creating a Background")
TOOLBOX = flat(toolbox)
for quote in (
    "The presence of a good road increases the group's maximum pace by one step (from Slow to Normal or from Normal to Fast).",
    "The group must move at a Slow pace if any group member's Speed is reduced to half or less of normal.",
    "The DC is 10 plus 1 for each hour past 8 hours.",
    "If the characters are flying or their special movement allows them to ignore Difficult Terrain, they can move at a Fast pace regardless of the terrain.",
    "and they don't choose a travel pace.",
):
    if quote not in TOOLBOX:
        problems.append(f"citação não encontrada: {quote[:60]}")
# As fórmulas do deslocamento especial (o × vira "x" na limpeza do texto).
for fragment in ("Miles per hour = Speed ÷ 10", "Fast pace = Miles per day x 1⅓ (round down)", "Slow pace = Miles per day x 2/3 (round down)"):
    if fragment not in TOOLBOX:
        problems.append(f"fórmula não encontrada: {fragment}")

TERRAIN_ROW = re.compile(r"^(Arctic|Coastal|Desert|Forest|Grassland|Hill|Mountain|Swamp|Underdark|Urban|Waterborne) (Fast\*?|Normal|Slow|Special†?) (\d+)d(\d+) . 10 feet (\d+) (\d+) (\d+)$")
terrains = []
for line in PAGE192:
    m = TERRAIN_ROW.match(line)
    if not m:
        continue
    name, pace = m.group(1), m.group(2)
    terrains.append({
        "id": name.lower(),
        "name": name,
        "maxPace": pace.rstrip("*†").lower(),
        **({"fastNeedsEquipment": True} if pace.endswith("*") else {}),
        "encounterDistance": f"{m.group(3)}d{m.group(4)}",
        "foragingDc": int(m.group(5)),
        "navigationDc": int(m.group(6)),
        "searchDc": int(m.group(7)),
    })
if len(terrains) != 11:
    problems.append(f"esperava 11 terrenos, achou {len(terrains)}")
footnotes = [l for l in PAGE192 if l.startswith("*Appropriate equipment") or l.startswith("†Characters' rate of travel while waterborne")]
if len(footnotes) != 2:
    problems.append("as notas da tabela de terreno não foram encontradas")
if not any(t["id"] == "arctic" and t.get("fastNeedsEquipment") for t in terrains):
    problems.append("o Ártico precisa marcar o equipamento para o ritmo Rápido")

data = {
    "paces": PACES,
    "terrains": terrains,
    "description": PLAYING,
    "toolbox": " ".join([TOOLBOX, *(f.lstrip("†") for f in footnotes)]),
}
with open(OUT, "w", encoding="utf-8", newline="\n") as fh:
    json.dump(data, fh, indent=2, ensure_ascii=False)
    fh.write("\n")
print("ritmos:", len(PACES), "terrenos:", len(terrains))
print("problemas:", len(problems))
for p in problems:
    print(" -", p)
sys.exit(1 if problems else 0)
