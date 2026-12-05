"""Importa as maldições e os contágios mágicos do SRD 5.2.1 para JSON (nota 0133).

Requisitos: Python 3.10+ e `pdftotext` (poppler) no PATH.

Uso (a partir da raiz do repositório):
    python packages/rules-engine/srd-source/tools/import_afflictions.py [pdf] [saida.json]

Sem argumentos, lê `srd-source/SRD_CC_v5.2.1.pdf` e grava `src/srd/data/afflictions.json`.

O texto de cada entrada vem do PDF (Gameplay Toolbox, "Curses and Magical Contagions", pp. 193-194), do
título ao fim do trecho. Só entram as que têm mecânica: a Possessão Demoníaca e os três contágios de exemplo
(Bestow Curse, os monstros, os itens amaldiçoados e as maldições narrativas já existem ou ficam com o
mestre). A mecânica (as salvaguardas, a incubação, os efeitos, como combater e como se espalha) é curada
aqui, com as citações do SRD que a apoiam: o importador confere que cada uma aparece no texto.
"""

import json
import re
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
PDF = sys.argv[1] if len(sys.argv) > 1 else str(HERE.parent / "SRD_CC_v5.2.1.pdf")
OUT = sys.argv[2] if len(sys.argv) > 2 else str(HERE.parent.parent / "src" / "srd" / "data" / "afflictions.json")


def text(first, last):
    args = ["pdftotext", "-q", "-raw", "-enc", "UTF-8", "-f", str(first), "-l", str(last), PDF, "-"]
    out = subprocess.run(args, capture_output=True, check=True).stdout.decode("utf-8")
    out = out.replace("\f", "\n").replace("’", "'").replace("‘", "'").replace("“", '"').replace("”", '"').replace("–", "-").replace("—", " - ")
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


TOOLBOX = flat(text(193, 194))


def save(ability, dc):
    return {"ability": ability, "dc": dc}


RECUPERATION = {"days": 3, **save("con", 15)}
RECUPERATION_QUOTE = "spends 3 days recuperating - engaging in no activities that would interrupt a Long Rest - the creature makes a DC 15 Constitution saving throw"

# Cada entrada: os campos curados, o trecho (início, fim) e as citações que apoiam a curadoria.
AFFLICTIONS = [
    ({
        "id": "demonic_possession", "name": "Demonic Possession", "kind": "curse",
        "infection": save("cha", 15),
        "symptoms": {},
        "possession": save("cha", 15),
        "fight": {"at": "long_rest", **save("cha", 15), "successes": 1},
        "endedBy": ["dispel_evil_and_good", "remove_curse", "greater_restoration"],
    }, "Demonic Possession arises", "also ends the effect on it.", [
        "must succeed on a DC 15 Charisma saving throw or be possessed by a bodiless demonic entity",
        "Whenever the possessed creature rolls a 1 on a D20 Test, the demonic entity takes control of the creature",
        "At the end of each of the possessed creature's later turns, the creature makes a DC 15 Charisma saving throw, regaining control of itself on a success",
        "After finishing a Long Rest, a creature with Demonic Possession makes a DC 15 Charisma saving throw. On a successful save, the effect ends",
        "A Dispel Evil and Good spell or any magic that removes a curse also ends the effect on it",
    ]),
    ({
        "id": "cackle_fever", "name": "Cackle Fever", "kind": "contagion",
        "infection": save("con", 10),
        "immuneSpecies": ["gnome"],
        "incubation": "1d4",
        "symptoms": {"exhaustion": "locked"},
        "laughter": {**save("con", 13), "damage": {"dice": "1d10", "type": "psychic"}, "condition": "incapacitated", "except": "psychic", "rounds": 10},
        "fight": {"at": "long_rest", **save("con", 13), "successes": 3, "immuneAfter": True},
        "recuperation": RECUPERATION,
        "spread": {"kind": "emanation", "radius": 10, **save("con", 10)},
    }, "Cackle Fever Magical Contagion", "for the next 24 hours.", [
        "affects Humanoids only (gnomes are strangely immune)",
        "A creature suffers the following effects 1d4 days after infection",
        "The creature gains 1 Exhaustion level, which lasts until the contagion ends on the creature",
        "makes a DC 13 Constitution saving throw each time it takes damage other than Psychic damage",
        "takes 5 (1d10) Psychic damage and has the Incapacitated condition",
        "At the end of each of its turns, the creature repeats the save, ending the effect on itself on a success. After 1 minute, it succeeds automatically",
        "At the end of each Long Rest, an infected creature makes a DC 13 Constitution saving throw. After the creature succeeds on three of these saves, the contagion ends on it, and the creature is immune to Cackle Fever for 1 year",
        "starts its turn within a 10-foot Emanation originating from a creature infected with Cackle Fever must succeed on a DC 10 Constitution saving throw",
        "can't catch the contagion from that particular infected creature for the next 24 hours",
        RECUPERATION_QUOTE,
    ]),
    ({
        "id": "sewer_plague", "name": "Sewer Plague", "kind": "contagion",
        "infection": save("con", 11),
        "incubation": "1d4",
        "symptoms": {"exhaustion": "gain"},
        "whileExhausted": {"halfHitDice": True, "noLongRestRecovery": True},
        "fight": {"at": "dawn", **save("con", 11), "exhaustionSteps": True},
        "recuperation": RECUPERATION,
    }, "Sewer Plague Magical Contagion", "the contagion ends on the creature.", [
        "must succeed on a DC 11 Constitution saving throw or become infected with Sewer Plague",
        "A creature suffers the following effects 1d4 days after infection: Fatigue. The creature gains 1 Exhaustion level",
        "it regains only half the normal number of Hit Points from spending Hit Point Dice",
        "finishing a Long Rest neither restores lost Hit Points nor reduces the creature's Exhaustion level",
        "Daily at dawn, an infected creature makes a DC 11 Constitution saving throw. On a failed save, the creature gains 1 Exhaustion level",
        "On a successful save, the creature's Exhaustion level decreases by 1. If the creature's Exhaustion level is reduced to 0, the contagion ends",
        RECUPERATION_QUOTE,
    ]),
    ({
        "id": "sight_rot", "name": "Sight Rot", "kind": "contagion",
        "infection": save("con", 15),
        "symptoms": {"conditions": ["blinded"]},
        "recuperation": RECUPERATION,
        "endedBy": ["heal", "lesser_restoration"],
        "ointment": {"tool": "herbalism_kit", "doses": 3},
        "spread": {"kind": "contact", **save("con", 15)},
    }, "Sight Rot Magical Contagion", "for the next 24 hours.", [
        "must succeed on a DC 15 Constitution saving throw or have the Blinded condition until the contagion ends",
        "Magic such as a Heal or Lesser Restoration spell ends the contagion immediately",
        "proficient with an Herbalism Kit can use it to create one dose of nonmagical ointment",
        "the ointment suppresses the contagion on that creature for 24 hours",
        "suppressed in this way for a total of 72 hours (requiring three doses and applications of the ointment), the contagion ends",
        "Any Humanoid that makes skin contact with a creature infected with Sight Rot must succeed on a DC 15 Constitution saving throw",
        RECUPERATION_QUOTE,
    ]),
]

# As maldições dos monstros (nota 0137): a ação do bloco que amaldiçoa, com o texto dela no `monsters.json`.
# Nenhuma diz como acaba; vale a regra das maldições (Remove Curse e Greater Restoration, como na possessão).
CURSE_ENDS = ["remove_curse", "greater_restoration"]
MONSTER_CURSES = [
    ({
        "id": "mummy_rot", "name": "Mummy Rot", "kind": "curse",
        "source": {"monsters": ["mummy"], "actionId": "rotting_fist"},
        "symptoms": {},
        "noHealing": "always",
        "maxHpLoss": "3d6",
        "endedBy": CURSE_ENDS,
        "notes": ["Os PV máximos perdidos só voltam no descanso longo depois do fim da maldição", "Quem cai a 0 PV por este ataque morre e vira pó"],
    }, [
        "If the target is a creature, it is cursed",
        "the target can't regain Hit Points",
        "its Hit Point maximum doesn't return to normal when finishing a Long Rest",
        "its Hit Point maximum decreases by 10 (3d6) every 24 hours that elapse",
    ]),
    ({
        "id": "mummy_lord_rot", "name": "Mummy Lord Rot", "kind": "curse",
        "source": {"monsters": ["mummy_lord"], "actionId": "rotting_fist"},
        "symptoms": {},
        "noHealing": "always",
        "noRest": ["long"],
        "maxHpLoss": "3d6",
        "endedBy": CURSE_ENDS,
        "notes": ["Quem cai a 0 PV por este ataque morre e vira pó"],
    }, [
        "If the target is a creature, it is cursed",
        "the target can't regain Hit Points",
        "it gains no benefit from finishing a Long Rest",
        "its Hit Point maximum decreases by 10 (3d6) every 24 hours that elapse",
    ]),
    ({
        "id": "rakshasa_curse", "name": "Rakshasa Curse", "kind": "curse",
        "source": {"monsters": ["rakshasa"], "actionId": "cursed_touch"},
        "symptoms": {},
        "noRest": ["short", "long"],
        "endedBy": CURSE_ENDS,
    }, [
        "If the target is a creature, it is cursed",
        "the target gains no benefit from finishing a Short or Long Rest",
    ]),
    ({
        "id": "incubus_curse", "name": "Restless Touch", "kind": "curse",
        "source": {"monsters": ["incubus"], "actionId": "restless_touch"},
        "symptoms": {},
        "noRest": ["short"],
        "endsAtDawn": True,
        "endsWithSource": True,
        "endedBy": CURSE_ENDS,
    }, [
        "the target is cursed for 24 hours or until the incubus dies",
        "the target gains no benefit from finishing Short Rests",
    ]),
    ({
        "id": "aboleth_mucus", "name": "Mucus Cloud", "kind": "curse",
        "source": {"monsters": ["aboleth"], "actionId": "mucus_cloud"},
        "infection": save("con", 14),
        "symptoms": {},
        "noHealing": "unless_underwater",
        "endedBy": CURSE_ENDS,
        "notes": ["Respira ar e água", "Fora d'água, 6 (1d12) de ácido no fim de cada 10 minutos, a menos que molhe a pele antes (o mestre aplica)"],
    }, [
        "While underwater, the aboleth is surrounded by mucus",
        "Failure: The target is cursed",
        "the target can breathe air and water, and it can't regain Hit Points unless it is underwater",
        "the creature takes 6 (1d12) Acid damage at the end of every 10 minutes unless moisture is applied to its skin",
    ]),
]

with open(HERE.parent.parent / "src" / "srd" / "data" / "monsters.json", encoding="utf-8") as fh:
    MONSTERS = {m["id"]: m for m in json.load(fh)}


def monster_text(monster_id, action_id):
    """O texto da ação ou do traço no bloco do monstro."""
    m = MONSTERS.get(monster_id, {})
    for section in ("traits", "actions", "bonusActions", "reactions", "legendaryActions"):
        for a in m.get(section) or []:
            if a.get("id") == action_id:
                return f"{m['name']}, {a['name']}. {a['description']}"
    return None


# A ordem dos campos no JSON segue o schema.
FIELDS = ["id", "name", "kind", "source", "infection", "immuneSpecies", "incubation", "symptoms", "whileExhausted", "noHealing", "noRest", "maxHpLoss", "endsAtDawn", "endsWithSource", "laughter", "possession", "fight", "recuperation", "endedBy", "ointment", "spread", "notes"]

problems = []
afflictions = []
for data, start, end, quotes in AFFLICTIONS:
    at = TOOLBOX.find(start)
    stop = TOOLBOX.find(end, at) if at >= 0 else -1
    if at < 0 or stop < 0:
        problems.append(f"{data['name']}: trecho não encontrado ('{start}' até '{end}')")
        continue
    body = TOOLBOX[at:stop + len(end)].strip()
    body = re.sub(r"^\w[\w ]* Magical Contagion ", "", body)
    for q in quotes:
        if q not in TOOLBOX:
            problems.append(f"{data['name']}: curadoria sem o texto de apoio '{q}'")
    if "recuperation" in data:
        # O trecho comum a todos os contágios, como está no SRD.
        rec = TOOLBOX.find("If a creature infected with a magical contagion")
        body = f"{body} Rest and Recuperation. {TOOLBOX[rec:TOOLBOX.find('for the next 24 hours.', rec) + len('for the next 24 hours.')]}"
    entry = {k: data[k] for k in FIELDS if k in data}
    entry["description"] = body
    afflictions.append(entry)

for data, quotes in MONSTER_CURSES:
    texts = [monster_text(m, data["source"]["actionId"]) for m in data["source"]["monsters"]]
    if any(t is None for t in texts):
        problems.append(f"{data['name']}: ação não encontrada em {data['source']['monsters']}")
        continue
    body = texts[0]
    for q in quotes:
        if q not in body:
            problems.append(f"{data['name']}: curadoria sem o texto de apoio '{q}'")
    entry = {k: data[k] for k in FIELDS if k in data}
    entry["description"] = body
    afflictions.append(entry)

with open(OUT, "w", encoding="utf-8", newline="\n") as fh:
    json.dump(afflictions, fh, indent=2, ensure_ascii=False)
    fh.write("\n")
print("maldições e contágios:", len(afflictions))
print("problemas:", len(problems))
for p in problems:
    print(" -", p)
sys.exit(1 if problems else 0)
