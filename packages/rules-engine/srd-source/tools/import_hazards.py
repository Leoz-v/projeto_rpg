"""Importa os perigos, o ambiente, o medo e o estresse mental do SRD 5.2.1 para JSON (nota 0132).

Requisitos: Python 3.10+ e `pdftotext` (poppler) no PATH.

Uso (a partir da raiz do repositório):
    python packages/rules-engine/srd-source/tools/import_hazards.py [pdf] [saida.json]

Sem argumentos, lê `srd-source/SRD_CC_v5.2.1.pdf` e grava `src/srd/data/hazards.json`.

O texto de cada perigo vem do PDF: os verbetes [Hazard] do glossário (pp. 176-191), os efeitos do ambiente
(p. 195) e o medo e o estresse mental (p. 196), cada um do título até o fim do trecho. A mecânica (a
salvaguarda, o dano, a Exaustão e a causa dela) é curada aqui, com as citações do SRD que a apoiam: o
importador confere que cada uma aparece no texto.
"""

import json
import re
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
PDF = sys.argv[1] if len(sys.argv) > 1 else str(HERE.parent / "SRD_CC_v5.2.1.pdf")
OUT = sys.argv[2] if len(sys.argv) > 2 else str(HERE.parent.parent / "src" / "srd" / "data" / "hazards.json")


def text(first, last):
    args = ["pdftotext", "-q", "-raw", "-enc", "UTF-8", "-f", str(first), "-l", str(last), PDF, "-"]
    out = subprocess.run(args, capture_output=True, check=True).stdout.decode("utf-8")
    out = out.replace("\f", "\n").replace("’", "'").replace("‘", "'").replace("“", '"').replace("”", '"').replace("–", "-")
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


GLOSSARY = flat(text(176, 191))
TOOLBOX = flat(text(195, 196))


def save(ability, dc, **extra):
    return {"kind": "save", "ability": ability, "dc": dc, **extra}


FEAR_NOTE = "Repete a salvaguarda no fim de cada turno; no sucesso, o mestre tira a condição"

# id -> (nome, grupo, frequência, efeito, fonte, início, fim, citações). O texto é o trecho de `início` até `fim`.
HAZARDS = [
    ("falling", "Falling", "hazard", None, {"kind": "fall", "waterCheck": {"dc": 15, "skills": ["athletics", "acrobatics"]}},
     GLOSSARY, "Falling [Hazard]", "is halved.",
     ["1d6 Bludgeoning damage at the end of the fall for every 10 feet it fell, to a maximum of 20d6",
      "it has the Prone condition unless it avoids taking any damage from the fall", "DC 15 Strength (Athletics) or Dexterity (Acrobatics) check"]),
    ("burning", "Burning", "hazard", "turn", {"kind": "ongoing", "state": "burning"},
     GLOSSARY, "Burning [Hazard]", "suffocated.",
     ["takes 1d4 Fire damage at the start of each of its turns", "giving yourself the Prone condition and rolling on the ground"]),
    ("suffocation", "Suffocation", "hazard", "turn", {"kind": "ongoing", "state": "suffocating"},
     GLOSSARY, "Suffocation [Hazard]", "from suffocating.",
     ["it gains 1 Exhaustion level at the end of each of its turns", "it removes all levels of Exhaustion it gained from suffocating"]),
    ("dehydration", "Dehydration", "need", "day", {"kind": "exhaustion", "cause": "dehydration"},
     GLOSSARY, "Dehydration [Hazard]", 'See also "Exhaustion."',
     ["A creature that drinks less than half the required water for a day gains 1 Exhaustion level at the day's end",
      "can't be removed until the creature drinks the full amount of water required for a day"]),
    ("malnutrition", "Malnutrition (Too Little Food)", "need", "day", save("con", 10, exhaustion=True, cause="malnutrition"),
     GLOSSARY, "Malnutrition [Hazard]", 'See also "Exhaustion."',
     ["consumes less than half the required food for a day must succeed on a DC 10 Constitution saving throw or gain 1 Exhaustion level",
      "can't be removed until the creature eats the full amount of food required for a day"]),
    ("starvation", "Malnutrition (No Food for 5 Days)", "need", "day", {"kind": "exhaustion", "cause": "malnutrition"},
     GLOSSARY, "Malnutrition [Hazard]", 'See also "Exhaustion."',
     ["A creature that eats nothing for 5 days automatically gains 1 Exhaustion level at the end of the fifth day"]),
    ("deep_water", "Deep Water", "environment", "hour", save("con", 10, exhaustion=True, skipSwimmers=True),
     TOOLBOX, "Deep Water", "1 Exhaustion level.",
     ["a creature that lacks a Swim Speed must succeed on a DC 10 Constitution saving throw or gain 1 Exhaustion level"]),
    ("extreme_cold", "Extreme Cold", "environment", "hour", save("con", 10, exhaustion=True, autoSucceedResistant="cold"),
     TOOLBOX, "Extreme Cold", "automatically succeed on the save.",
     ["must succeed on a DC 10 Constitution saving throw at the end of each hour or gain 1 Exhaustion level",
      "Creatures that have Resistance or Immunity to Cold damage automatically succeed on the save"]),
    ("extreme_heat", "Extreme Heat", "environment", "hour", save("con", 5, dcStep=1, exhaustion=True, armorDisadvantage=True, autoSucceedResistant="fire"),
     TOOLBOX, "Extreme Heat", "automatically succeed on the save.",
     ["The DC is 5 for the first hour and increases by 1 for each additional hour", "Creatures wearing Medium or Heavy armor have Disadvantage on the save",
      "Creatures that have Resistance or Immunity to Fire damage automatically succeed on the save"]),
    ("frigid_water", "Frigid Water", "environment", "minute", save("con", 10, exhaustion=True, autoSucceedResistant="cold"),
     TOOLBOX, "Frigid Water", "ice-cold water.",
     ["Each additional minute spent in frigid water requires the creature to succeed on a DC 10 Constitution saving throw or gain 1 Exhaustion level"]),
    ("heavy_precipitation", "Heavy Precipitation", "environment", None, {"kind": "note"},
     TOOLBOX, "Heavy Precipitation", "extinguishes open flames.", ["Lightly Obscured"]),
    ("high_altitude", "High Altitude", "environment", None, {"kind": "note"},
     TOOLBOX, "High Altitude", "native to such environments.", ["counts as 2 hours"]),
    ("slippery_ice", "Slippery Ice", "environment", None, save("dex", 10, conditions=["prone"]),
     TOOLBOX, "Slippery Ice", "the Prone condition.", ["must succeed on a DC 10 Dexterity saving throw or have the Prone condition"]),
    ("strong_wind", "Strong Wind", "environment", None, {"kind": "note"},
     TOOLBOX, "Strong Wind", "Wisdom (Perception) checks.", ["Strong wind imposes Disadvantage on ranged attack rolls with weapons"]),
    ("thin_ice", "Thin Ice", "environment", None, {"kind": "note", "roll": {"dice": "3d10", "times": 10, "unit": "lb por quadrado de 10 ft"}},
     TOOLBOX, "Thin Ice", 'see "Frigid Water" above).', ["Thin ice has a weight tolerance of 3d10 × 10 pounds per 10-foot-square area"]),
    ("fear_dc_10", "Fear (DC 10)", "fear", None, save("wis", 10, conditions=["frightened"], failNote=FEAR_NOTE),
     TOOLBOX, "Fear Effects", "ending the effect on itself on a success.",
     ["use the Frightened condition as the baseline effect", "Example Save DC When the characters open a sarcophagus"]),
    ("fear_dc_15", "Fear (DC 15)", "fear", None, save("wis", 15, conditions=["frightened"], failNote=FEAR_NOTE),
     TOOLBOX, "Fear Effects", "ending the effect on itself on a success.", ["Fear effects typically require a Wisdom saving throw"]),
    ("fear_dc_20", "Fear (DC 20)", "fear", None, save("wis", 20, conditions=["frightened"], failNote=FEAR_NOTE),
     TOOLBOX, "Fear Effects", "ending the effect on itself on a success.", ["Fear effects typically require a Wisdom saving throw"]),
    ("mental_stress_dc_10", "Mental Stress (DC 10)", "mental_stress", None, save("wis", 10, damage=[{"dice": "1d6", "type": "psychic"}]),
     TOOLBOX, "Mental Stress Effects", "half as much damage instead of no damage, at your discretion.", ["perception of reality. 10 1d6"]),
    ("mental_stress_dc_15", "Mental Stress (DC 15)", "mental_stress", None, save("wis", 15, damage=[{"dice": "3d6", "type": "psychic"}]),
     TOOLBOX, "Mental Stress Effects", "half as much damage instead of no damage, at your discretion.", ["threatening to shatter it. 15 3d6"]),
    ("mental_stress_dc_20", "Mental Stress (DC 20)", "mental_stress", None, save("wis", 20, damage=[{"dice": "9d6", "type": "psychic"}]),
     TOOLBOX, "Mental Stress Effects", "half as much damage instead of no damage, at your discretion.", ["until the end of that character's next turn. 20 9d6"]),
]

# Os exemplos das tabelas de medo e de estresse mental (a CD e o dano de cada linha estão na curadoria acima).
EXAMPLES = {
    "fear_dc_10": "When the characters open a sarcophagus, a harmless yet terrifying apparition appears.",
    "fear_dc_15": "A character triggers a magical trap that creates an illusory manifestation of that character's worst fears, visible only to that character.",
    "fear_dc_20": "A portal to the Abyss opens, revealing a nightmarish realm of torment and slaughter.",
    "mental_stress_dc_10": "A character ingests a hallucinogenic substance that distorts the character's perception of reality.",
    "mental_stress_dc_15": "A character touches a fiendish idol that tears at the character's mind, threatening to shatter it.",
    "mental_stress_dc_20": "A magical trap flings a character into the Far Realm until the end of that character's next turn.",
}

problems = []
hazards = []
for hid, name, group, every, apply, source, start, end, quotes in HAZARDS:
    at = source.find(start)
    stop = source.find(end, at) if at >= 0 else -1
    if at < 0 or stop < 0:
        problems.append(f"{name}: trecho não encontrado ('{start}' até '{end}')")
        continue
    body = source[at + len(start):stop + len(end)].strip()
    # O exemplo da tabela de medo e de estresse vem junto: só o que é deste perigo.
    for q in quotes:
        if q not in source:
            problems.append(f"{name}: curadoria sem o texto de apoio '{q}'")
    if hid in EXAMPLES:
        example = EXAMPLES[hid]
        if example not in source:
            problems.append(f"{name}: exemplo sem o texto '{example}'")
        body = f"{body} Example: {example}"
    entry = {"id": hid, "name": name, "group": group}
    if every:
        entry["every"] = every
    entry["apply"] = apply
    entry["description"] = body
    hazards.append(entry)

with open(OUT, "w", encoding="utf-8", newline="\n") as fh:
    json.dump(hazards, fh, indent=2, ensure_ascii=False)
    fh.write("\n")
print("perigos:", len(hazards))
print("problemas:", len(problems))
for p in problems:
    print(" -", p)
sys.exit(1 if problems else 0)
