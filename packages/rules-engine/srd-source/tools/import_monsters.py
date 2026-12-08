"""Importa os blocos de estatística do SRD 5.2.1 (Monsters A-Z e Animals, pp. 258-364) para JSON.

Requisitos: Python 3.10+ e `pdftotext` (poppler) no PATH.

Uso (a partir da raiz do repositório):
    python packages/rules-engine/srd-source/tools/import_monsters.py [pdf] [saida.json]

Sem argumentos, lê `srd-source/SRD_CC_v5.2.1.pdf` e grava `src/srd/data/monsters.json`, e o texto de
cada bloco em `tests/srd/monster-blocks.json`: o conversor em TypeScript (`rules-engine/convert`, nota 0148)
tem de chegar ao mesmo JSON. Uma regra nova de leitura entra aqui e lá, no mesmo PR.

Conferências independentes (cada bloco traz números redundantes):
- XP e bônus de proficiência publicados contra a tabela de ND;
- PV médio contra a fórmula de dados;
- modificadores contra os valores de atributo, salvaguardas contra modificador (+ proficiência);
- Percepção passiva contra 10 + Percepção;
- dano médio de cada ataque/salvaguarda contra os dados;
- magias de Spellcasting contra `spells.json`; equipamento contra armas e armaduras.

Sai com código 1 se houver problema (o JSON é gravado mesmo assim, para inspeção).
Ver docs/decisions/0012-importacao-dos-monstros.md.
"""
import json, re, subprocess, sys
from fractions import Fraction
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from areas import parse_area  # noqa: E402

sys.stdout.reconfigure(encoding="utf-8")
HERE = Path(__file__).resolve().parent
DATA = HERE.parent.parent / "src" / "srd" / "data"
PDF = sys.argv[1] if len(sys.argv) > 1 else str(HERE.parent / "SRD_CC_v5.2.1.pdf")
OUT = sys.argv[2] if len(sys.argv) > 2 else str(DATA / "monsters.json")
FIRST_PAGE, LAST_PAGE = 258, 364

SIZES = ["Tiny", "Small", "Medium", "Large", "Huge", "Gargantuan"]
TYPES = ["Aberration", "Beast", "Celestial", "Construct", "Dragon", "Elemental", "Fey", "Fiend", "Giant", "Humanoid",
         "Monstrosity", "Ooze", "Plant", "Undead"]
ABILITIES = ["str", "dex", "con", "int", "wis", "cha"]
ABILITY_NAMES = {"Strength": "str", "Dexterity": "dex", "Constitution": "con", "Intelligence": "int", "Wisdom": "wis",
                 "Charisma": "cha"}
SKILLS = {"Acrobatics": "acrobatics", "Animal Handling": "animal_handling", "Arcana": "arcana", "Athletics": "athletics",
          "Deception": "deception", "History": "history", "Insight": "insight", "Intimidation": "intimidation",
          "Investigation": "investigation", "Medicine": "medicine", "Nature": "nature", "Perception": "perception",
          "Performance": "performance", "Persuasion": "persuasion", "Religion": "religion",
          "Sleight of Hand": "sleight_of_hand", "Stealth": "stealth", "Survival": "survival"}
SKILL_ABILITY = {"acrobatics": "dex", "animal_handling": "wis", "arcana": "int", "athletics": "str", "deception": "cha",
                 "history": "int", "insight": "wis", "intimidation": "cha", "investigation": "int", "medicine": "wis",
                 "nature": "int", "perception": "wis", "performance": "cha", "persuasion": "cha", "religion": "int",
                 "sleight_of_hand": "dex", "stealth": "dex", "survival": "wis"}
DAMAGE_TYPES = ["acid", "bludgeoning", "cold", "fire", "force", "lightning", "necrotic", "piercing", "poison", "psychic",
                "radiant", "slashing", "thunder"]
CONDITIONS = ["blinded", "charmed", "deafened", "exhaustion", "frightened", "grappled", "incapacitated", "invisible",
              "paralyzed", "petrified", "poisoned", "prone", "restrained", "stunned", "unconscious"]
SENSES = ["blindsight", "darkvision", "tremorsense", "truesight"]
# Tabela de ND do SRD 5.2.1 (p. 256): XP e bônus de proficiência.
CR_TABLE = {Fraction(0): (10, 2), Fraction(1, 8): (25, 2), Fraction(1, 4): (50, 2), Fraction(1, 2): (100, 2),
            1: (200, 2), 2: (450, 2), 3: (700, 2), 4: (1100, 2), 5: (1800, 3), 6: (2300, 3), 7: (2900, 3),
            8: (3900, 3), 9: (5000, 4), 10: (5900, 4), 11: (7200, 4), 12: (8400, 4), 13: (10000, 5), 14: (11500, 5),
            15: (13000, 5), 16: (15000, 5), 17: (18000, 6), 18: (20000, 6), 19: (22000, 6), 20: (25000, 6),
            21: (33000, 7), 22: (41000, 7), 23: (50000, 7), 24: (62000, 7), 25: (75000, 8), 26: (90000, 8),
            27: (105000, 8), 28: (120000, 8), 29: (135000, 8), 30: (155000, 9)}
SECTIONS = {"Traits": None, "Actions": "action", "Bonus Actions": "bonus_action", "Reactions": "reaction",
            "Legendary Actions": "legendary"}

problems = []


def text(first, last):
    args = ["pdftotext", "-q", "-enc", "UTF-8", "-f", str(first), "-l", str(last), PDF, "-"]
    return subprocess.run(args, capture_output=True, check=True).stdout.decode("utf-8")


def normalize(raw):
    # Mesmas normalizações de import_spells.py: apóstrofos ASCII, travessões viram hífen.
    raw = raw.replace("\f", "\n").replace("’", "'").replace("‘", "'").replace("“", '"').replace("”", '"')
    raw = raw.replace("­", "").replace("−", "-").replace("‑", "-").replace("–", "-").replace("—", "--").replace("�", "-")
    return raw.replace("\t", " ")


def clean(raw):
    """Remove rodapés e junta linhas partidas por coluna/página."""
    out = []
    for line in normalize(raw).split("\n"):
        s = re.sub(r" {2,}", " ", line.strip())
        if not s or re.fullmatch(r"\d+( System Reference Document 5\.2(\.1)?)?", s) or s == "MOD SAVE":
            continue
        if out:
            prev = out[-1]
            if prev.endswith("-") and not prev.endswith("--") and s[:1].islower():
                out[-1] = prev[:-1] + s
                continue
            if not re.search(r"[.:!?\")]$", prev) and s[:1].islower():
                out[-1] = prev + " " + s
                continue
        out.append(s)
    return out


def snake(name):
    return re.sub(r"[^a-z0-9]+", "_", name.lower().replace("'", "")).strip("_")


def dice(expr):
    """`2d6 + 3` -> `2d6+3` (formato do DiceSchema)."""
    return re.sub(r"\s+", "", expr)


def dice_average(expr):
    total, sign = Fraction(0), 1
    for tok in re.findall(r"[+-]|\d+d\d+|\d+", expr):
        if tok in "+-":
            sign = 1 if tok == "+" else -1
            continue
        if "d" in tok:
            n, m = map(int, tok.split("d"))
            total += sign * Fraction(n * (m + 1), 2)
        else:
            total += sign * int(tok)
    return int(total // 1)


def modifier(score):
    return (score - 10) // 2


def parse_cr(s):
    return Fraction(s) if "/" in s else Fraction(int(s))


def split_list(s, conj=True):
    """Separa por vírgula (e por " and ", se `conj`), sem quebrar dentro de parênteses."""
    parts, depth, cur = [], 0, ""
    for ch in s:
        depth += ch == "("
        depth -= ch == ")"
        if ch == "," and depth == 0:
            parts.append(cur)
            cur = ""
        else:
            cur += ch
    parts.append(cur)
    out = []
    for p in parts:
        out.extend(re.split(r"\s+and\s+(?![^(]*\))", p) if conj else [p])
    return [x.strip() for x in out if x.strip()]


HEADER = re.compile(
    r"^((?:" + "|".join(SIZES) + r")(?: or (?:" + "|".join(SIZES) + r"))*) "
    r"(?:Swarm of (" + "|".join(SIZES) + r") (Beasts|Undead)|(" + "|".join(TYPES) + r")(?: \(([^)]+)\))?), (.+)$")
# Nome de entrada: começa com letra maiúscula (uma tabela "1-4. The target..." é continuação).
ENTRY = re.compile(r"^([A-Z][\w'-]*(?: (?:[A-Z0-9][\w'-]*|of|the|and|to|in|a|on|or|from|with))*)"
                   r"(?: \(([^)]+)\))?\. (.+)$")
DAMAGE = re.compile(r"(\d+)(?: \(([\dd +-]+)\))? (" + "|".join(t.capitalize() for t in DAMAGE_TYPES) + r") damage")


SPELL_LIST = re.compile(r"^(?:At Will|\d+/Day(?: Each)?):")


def parse_limit(note, who):
    """`Recharge 5-6`, `3/Day`, `3/Day, or 4/Day in Lair`, `Recharge after a Short or Long Rest`."""
    if note is None:
        return None, None
    m = re.fullmatch(r"Recharge (\d)(?:-6)?", note)
    if m:
        return {"recharge": int(m.group(1))}, None
    if note == "Recharge after a Short or Long Rest":
        return {"per": "short_rest", "count": 1}, None
    m = re.fullmatch(r"(\d+)/Day(?:, or (\d+)/Day in Lair)?(?:; (.+))?", note)
    if m:
        limit = {"per": "day", "count": int(m.group(1))}
        if m.group(2):
            limit["lairCount"] = int(m.group(2))
        return limit, m.group(3)
    # Parênteses que não são limite (ex.: forma do licantropo): ficam no nome.
    return None, note


def parse_damage_chain(s):
    """Lê `12 (2d6 + 5) Bludgeoning damage plus 3 (1d6) Fire damage` no início do texto."""
    out, pos = [], 0
    while True:
        m = DAMAGE.match(s, pos)
        if not m:
            break
        avg, expr, kind = int(m.group(1)), m.group(2), m.group(3).lower()
        expr = dice(expr) if expr else str(avg)
        out.append(({"dice": expr, "type": kind}, avg))
        pos = m.end()
        if s.startswith(" plus ", pos):
            pos += len(" plus ")
            continue
        break
    return out


def conditions_in(sentence):
    # O que acontece quando o monstro solta quem engoliu ("exits with the Prone condition") não é da falha.
    sentence = re.split(r" If the [\w ]+? takes \d+", sentence)[0]
    return [c for c in CONDITIONS if re.search(r"\b(?:has|have) the (?:\w+ and )?" + c.capitalize() + r"(?: and \w+)? conditions?\b", sentence)]


# Textos em que a condição depende de algo que a mesa não resolve (nota 0065): ficam com o mestre.
IMPOSE_SKIP = re.compile(r"swallow|engulf|possess|demiplane|Hit Points or fewer|song ends|until the end of its turn\b")
IMPOSE_SKIP_SENTENCE = re.compile(r" moved \d+\+ feet|reduce[sd]? the target to 0|is reduced to 0|attach")


def imposes_in(text):
    """Condições que o acerto ou a falha impõe na hora, com tamanho máximo, duração e as que duram junto (nota 0065)."""
    text = re.split(r" (?:Second Failure|Failure by 5 or More|Failure or Success):", text)[0]
    if IMPOSE_SKIP.search(text):
        return []
    out = []
    for sentence in re.split(r"(?<=\.) ", text):
        if "Saving Throw" in sentence or "First Failure" in sentence or "is subjected to" in sentence:
            break
        if IMPOSE_SKIP_SENTENCE.search(sentence):
            continue
        later = re.match(r"(?:Until the grapple ends|While (\w+)), the target (?:also )?has the (\w+)(?: and (\w+))? conditions?", sentence)
        if later:
            anchor = (later.group(1) or "Grappled").lower()
            for entry in out:
                if entry["conditions"][0] == anchor:
                    entry["while"] = entry.get("while", []) + [c.lower() for c in later.groups()[1:] if c]
            continue
        size = re.match(r"If (?:the )?target is (?:an? )?(\w+) or smaller(?: creature)?, ", sentence)
        if not (size or re.match(r"\d|The target (?:has|is pushed|takes)", sentence)):
            continue
        found = list(re.finditer(r"ha(?:s|ve) the (\w+)(?: and (\w+))? conditions?(?: \(escape DC (\d+)\))?([^.]*)", re.sub(r"(, and (?:it|the target) has the )", r".\1", sentence)))
        if not found:
            continue
        first = found[0]
        conditions = [c.lower() for c in first.groups()[:2] if c]
        if not all(c in CONDITIONS and c != "exhaustion" for c in conditions):
            continue
        entry = {"conditions": conditions}
        if size:
            entry["maxSize"] = size.group(1).lower()
        if first.group(3):
            entry["escapeDc"] = int(first.group(3))
        end = re.match(r" until the (start|end) of (its|the [^,.]+?'s) next turn", first.group(4))
        if end:
            entry["end"] = f"{'target' if end.group(2) == 'its' else 'actor'}_turn_{end.group(1)}"
        for m in found[1:]:
            if "until the grapple ends" in m.group(4):
                entry["while"] = entry.get("while", []) + [c.lower() for c in m.groups()[:2] if c]
        out.append(entry)
    # A salvaguarda repetida no fim de cada turno, que o Host rola (nota 0144).
    if "repeats the save at the end of each of its turns" in text or "At the end of each of its turns, the target repeats the save" in text:
        for entry in out:
            entry["repeatSave"] = True
    return out


def staged(action, text):
    """A segunda falha (nota 0145): a condição da primeira repete a salvaguarda no fim do próximo turno do alvo
    (em vez de acabar sozinha), e a segunda falha a troca pela condição final (Petrificado, Inconsciente,
    Paralisado). O Paralisado do sopro de prata segue repetindo; o Inconsciente do sopro de latão acaba com dano."""
    second = re.search(r" Second Failure: The target has the (\w+) condition([^.]*)\.(.*)$", text)
    imposes = action.get("imposes") or []
    if not second or len(imposes) != 1 or second.group(1).lower() not in CONDITIONS:
        return
    stage = {"need": 1, "becomes": [second.group(1).lower()]}
    if "repeats the save at the end of each of its turns" in second.group(2):
        stage["then"] = "repeat"
    if "ends for the target if it takes damage" in second.group(3):
        stage["endsOnDamage"] = True
    first = imposes[0]
    first.pop("end", None)
    first["repeatSave"] = True
    first["stage"] = stage
    action["onFailConditions"] = list(first["conditions"])


def check_damage(who, parsed):
    for dmg, avg in parsed:
        if dice_average(dmg["dice"]) != avg:
            problems.append(f"{who}: dano médio {avg} não bate com {dmg['dice']}")
    return [d for d, _ in parsed]


SPELLS = {s["name"].lower(): s["id"] for s in json.load(open(DATA / "spells.json", encoding="utf-8"))}
ITEMS = {}
for f in ("weapons.json", "armor.json", "tools.json", "gear.json"):
    for it in json.load(open(DATA / f, encoding="utf-8")):
        ITEMS[it["name"].lower()] = it["id"]
# "Wand" no bloco é a forma de foco arcano. "Holy Symbol" não diz a forma (amuleto, emblema ou relicário): fica sem itemId.
ITEMS["wand"] = "arcane_focus_wand"


def parse_spellcasting(who, entry, body):
    flat = " ".join(body.split())
    m = re.search(r"using (\w+) as (?:the )?spellcasting ability(?: \(spell save DC (\d+)(?:, ([+-]\d+) to hit with spell attacks)?\))?:", flat)
    if not m or m.group(1) not in ABILITY_NAMES:
        problems.append(f"{who}: Spellcasting sem atributo/CD reconhecidos")
        return None
    action = {**entry, "kind": "spellcasting", "ability": ABILITY_NAMES[m.group(1)]}
    if m.group(2):
        action["dc"] = int(m.group(2))
    if m.group(3):
        action["toHit"] = int(m.group(3))
    spells = []
    for label, names in re.findall(r"(At Will|\d+/Day(?: Each)?):\s*(.+?)(?=\s+(?:At Will|\d+/Day(?: Each)?):|$)", flat[m.end():]):
        uses = "at_will" if label == "At Will" else {"per": "day", "count": int(label.split("/")[0])}
        for raw_name in split_list(names, conj=False):
            nm = re.match(r"(.+?)(?: \((.+)\))?$", raw_name)
            name, note = nm.group(1).strip(), nm.group(2)
            sid = SPELLS.get(name.lower())
            if not sid:
                problems.append(f"{who}: magia desconhecida '{name}'")
                continue
            spell = {"spellId": sid, "uses": uses}
            if note:
                lv = re.fullmatch(r"level (\d) version", note)
                if lv:
                    spell["level"] = int(lv.group(1))
                else:
                    spell["note"] = note
            spells.append(spell)
    if not spells:
        problems.append(f"{who}: Spellcasting sem magias")
    action["spells"] = spells
    return action


# Ações que conjuram uma magia do compêndio (nota 0096), com a ressalva em pt-BR. O Hellfire Spellcasting
# conjura duas de uma vez, uma delas trocável (nota 0138).
CAST_ACTIONS = {
    "Beguile": None, "Charm": None, "Divine Aid": None, "Dread Command": None, "Etherealness": None,
    "Frightening Gaze": None, "Frightful Presence": None, "Invisibility": "Só em si mesmo",
    "Illusory Appearance": "Dura 24 horas", "Magic of the Spider Queen": None, "Misty Step": None,
    "Phantasms": "Acaba se começar ou terminar o turno na Luz Plena", "Read Thoughts": None, "Sleep": None,
    "Slow": None, "Spiritual Weapon": None, "Unicorn's Blessing": "Em outra criatura, pelo toque do chifre",
    "Ice Wall": None, "Fog Cloud": None, "Hellfire Spellcasting": None,
}
CHARM_NOTES = {"charm_person": "Dura 24 horas; o dano da Mordida do vampiro não encerra a magia, e o alvo não sabe que foi Enfeitiçado"}
cast_actions_seen = set()


def parse_casts(who, body):
    """A magia (ou as magias, à escolha) que a ação conjura, com o atributo e a CD publicados."""
    flat = " ".join(body.split())
    m = re.search(r"\b(?:casts|uses Spellcasting to cast) (?:the )?(.+?)(?: spell)?(?: on (?:itself|that creature))?(?:, (?:requiring|using)|\. |$)", flat)
    if not m:
        problems.append(f"{who}: magia da ação não reconhecida")
        return None
    def spell_of(raw, **extra):
        nm = re.match(r"(?:the )?(.+?)(?: \(level (\d) version\))?$", raw.strip())
        sid = SPELLS.get(nm.group(1).strip().lower())
        if not sid:
            problems.append(f"{who}: magia desconhecida '{nm.group(1)}'")
            return None
        return {"spellId": sid, **({"level": int(nm.group(2))} if nm.group(2) else {}), **extra}

    named = m.group(1)
    # "casts Fireball (level 5 version) twice [...] It can replace one Fireball with Hold Monster (level 7 version) or Wall of Fire."
    twice = named.endswith(" twice")
    if twice:
        named = named[: -len(" twice")]
    spells = [x for x in (spell_of(raw) for raw in split_list(named.replace(", or ", ", ").replace(" or ", ", "), conj=False)) if x]
    if twice:
        swap = re.search(r"It can replace one (.+?) with (.+?)\.(?: |$)", flat)
        if not swap or len(spells) != 1 or SPELLS.get(swap.group(1).strip().lower()) != spells[0]["spellId"]:
            problems.append(f"{who}: troca de magia não reconhecida")
            return None
        spells += [x for x in (spell_of(raw, replaces=True) for raw in split_list(swap.group(2).replace(" or ", ", "), conj=False)) if x]
    if not spells:
        return None
    casts = {"spells": spells, **({"count": 2} if twice else {})}
    ab = re.search(r"using (\w+) as the spellcasting ability", flat)
    if ab:
        if ab.group(1) not in ABILITY_NAMES:
            problems.append(f"{who}: atributo de conjuração desconhecido")
            return None
        casts["ability"] = ABILITY_NAMES[ab.group(1)]
    elif "same spellcasting ability as Spellcasting" not in flat and "uses Spellcasting" not in flat:
        problems.append(f"{who}: ação que conjura sem atributo")
        return None
    dc = re.search(r"spell save DC (\d+)", flat)
    if dc:
        casts["dc"] = int(dc.group(1))
    return casts


# Efeitos diretos de uma ação (nota 0097): o Host aplica no alvo escolhido no mapa. Valor: (montagem pelo texto, texto de apoio).
BOOSTS = {
    "War Cry": (lambda m: {"target": "self_or_other", "tempHp": "2d10+5", "effects": [{"type": "advantage", "target": "attack.all"}], "until": "turn_start",
                           "note": "Em quem pode ver ou ouvir o gigante"},
                r"^The [\w -]+ or one creature of its choice that can see or hear it gains 16 \(2d10 \+ 5\) Temporary Hit Points and has Advantage on attack rolls until the start of the [\w -]+'s next turn\.$"),
    "Shimmering Shield": (lambda m: {"target": "self_or_other", "range": 60, "tempHp": "3d6", "effects": [{"type": "flat_bonus", "target": "ac", "value": 2}], "until": "turn_end"},
                          r"^The [\w -]+ targets itself or one creature it can see within 60 feet of itself\. The target gains 10 \(3d6\) Temporary Hit Points, and its AC increases by 2 until the end of the [\w -]+'s next turn\."),
    "Vanish": (lambda m: {"target": "self", "conditions": ["invisible"], "note": "Acaba ao atacar, ao usar Consume Life ou com o fim da Concentração (o mestre tira)"},
               r"^The wisp and its light have the Invisible condition until the wisp's Concentration ends on this effect"),
    "Psychic Drain": (lambda m: {"target": "other", "range": 30, "selfHeal": "1d10", "then": {"actionId": "consume_memories"},
                                 "note": "Só com alguma criatura Enfeitiçada ou Agarrada pelo aboleth"},
                      r"^If the aboleth has at least one creature Charmed or Grappled, it uses Consume Memories and regains 5 \(1d10\) Hit Points\.$"),
    "Rampage": (lambda m: {"target": "other", "then": {"actionId": m.group(1).lower()},
                           "note": "Logo depois de causar dano a quem já estava Sangrando; antes, move até metade do deslocamento"},
                r"^Immediately after dealing damage to a creature that (?:is|was) already Bloodied, the [\w -]+ (?:can )?moves? up to half its Speed, and it makes one (Rend|Bite) attack\.$"),
}
boosts_seen = set()

# Ações que criam criaturas (nota 0120): a invocação (Animate Trees, Create Specter) e o Split. Valor: (campos pelo texto, texto de apoio).
MONSTER_SUMMONS = {
    "Animate Trees": (lambda m: {"summon": {"options": [{"monsterId": "treant", "count": 2}], "range": 60, "initiative": "after", "duration": "1 dia",
                                            "withSummoner": True, "note": "INT e CAR 1, não fala, sem Animate Trees; sai a mais de 120 ft do Treant (o mestre tira)"}},
                      r"animates up to two trees it can see within 60 feet of itself\. Each tree uses the Treant stat block.*takes its turn immediately after the treant on the same Initiative count.*until it dies, the treant dies"),
    "Create Specter": (lambda m: {"summon": {"options": [{"monsterId": "specter", "count": 1}], "range": 10, "initiative": "own", "maxActive": 7,
                                             "note": "Num cadáver Humanoide morto há até 1 minuto, a até 10 ft; sob o controle do Wraith"}},
                       r"The target's spirit rises as a Specter in the space of its corpse.*no more than seven specters under its control"),
    "Split": (lambda m: {"split": {"sizes": ["large", "medium"], "minHp": 10, "damageTypes": ["lightning", "slashing"]}},
              r"While the \w+ is Large or Medium and has 10\+ Hit Points, it becomes Bloodied or is subjected to Lightning or Slashing damage\. Response: The \w+ splits into two new [\w ]+\. Each new \w+ is one size smaller than the original \w+ and acts on its Initiative\. The original \w+'s Hit Points are divided evenly between the new \w+ \(round down\)"),
}
monster_summons_seen = set()

# Shape-Shift dos monstros (nota 0125): as formas do próprio bloco, por monstro. Valor: (formas, texto de apoio da ação).
# As ações "(X or Y Form Only)" viram `onlyIn` pelo nome; os ids das formas são os nomes em snake_case.
HUMANOID_SIZES = [{"id": "humanoid_medium", "name": "Humanoide Médio", "size": "medium"}, {"id": "humanoid_small", "name": "Humanoide Pequeno", "size": "small"}]
ALL_DAMAGE = ["acid", "bludgeoning", "cold", "fire", "force", "lightning", "necrotic", "piercing", "poison", "psychic", "radiant", "slashing", "thunder"]
SHAPE_SHIFTS = {
    "Doppelganger": ({"trueForm": {"id": "true", "name": "Forma verdadeira"}, "forms": HUMANOID_SIZES},
                     r"shape-shifts into a Medium or Small Humanoid, or it returns to its true form\. Its game statistics, other than its size, are the same"),
    "Imp": ({"trueForm": {"id": "true", "name": "Forma verdadeira"},
             "forms": [{"id": "rat", "name": "Rato", "speed": {"walk": 20}}, {"id": "raven", "name": "Corvo", "speed": {"walk": 20, "fly": 60}},
                       {"id": "spider", "name": "Aranha", "speed": {"walk": 20, "climb": 20}}]},
            r"a rat \(Speed 20 ft\.\), a raven \(20 ft\., Fly 60 ft\.\), or a spider \(20 ft\., Climb 20 ft\.\).*except for its Speed"),
    "Mimic": ({"trueForm": {"id": "blob", "name": "Forma de massa"},
               "forms": [{"id": "object_medium", "name": "Objeto Médio", "size": "medium"}, {"id": "object_small", "name": "Objeto Pequeno", "size": "small"}]},
              r"resemble a Medium or Small object while retaining its game statistics, or it returns to its true blob form"),
    "Night Hag": ({"trueForm": {"id": "true", "name": "Forma verdadeira"}, "forms": HUMANOID_SIZES},
                  r"shape-shifts into a Small or Medium Humanoid, or it returns to its true form\. Other than its size, its game statistics are the same"),
    "Oni": ({"trueForm": {"id": "true", "name": "Forma verdadeira"},
             "forms": HUMANOID_SIZES + [{"id": "giant", "name": "Gigante Grande", "size": "large"}]},
            r"shape-shifts into a Small or Medium Humanoid or a Large Giant, or it returns to its true form\. Other than its size"),
    "Quasit": ({"trueForm": {"id": "true", "name": "Forma verdadeira"},
                "forms": [{"id": "bat", "name": "Morcego", "speed": {"walk": 10, "fly": 40}}, {"id": "centipede", "name": "Centopeia", "speed": {"walk": 40, "climb": 40}},
                          {"id": "toad", "name": "Sapo", "speed": {"walk": 40, "swim": 40}}]},
               r"a bat \(Speed 10 ft\., Fly 40 ft\.\), a centipede \(40 ft\., Climb 40 ft\.\), or a toad \(40 ft\., Swim 40 ft\.\).*except for its Speed"),
    "Succubus": ({"trueForm": {"id": "true", "name": "Forma verdadeira"}, "forms": [{**f, "speed": {"walk": 30}} for f in HUMANOID_SIZES]},
                 r"shape-shifts into a Medium or Small Humanoid, or it returns to its true form\. Its game statistics are the same in each form, except its Fly Speed is available only in its true form"),
    "Vampire": ({"trueForm": {"id": "vampire", "name": "Forma de vampiro"},
                 "forms": [{"id": "bat", "name": "Morcego", "size": "tiny", "speed": {"walk": 5, "fly": 30}},
                           {"id": "mist", "name": "Névoa", "size": "medium", "speed": {"walk": 5, "fly": 20, "hover": True},
                            "effects": [{"type": "resistance", "damageType": t} for t in ALL_DAMAGE], "noActions": True}],
                 "atZeroHp": "mist"},
                r"a Tiny bat \(Speed 5 ft\., Fly Speed 30 ft\.\) or a Medium cloud of mist \(Speed 5 ft\., Fly Speed 20 ft\. \[hover\]\).*While in mist form, the vampire can't take any actions.*It has Resistance to all damage"),
    "Werebear": ({"trueForm": {"id": "humanoid", "name": "Forma humanoide"},
                  "forms": [{"id": "hybrid", "name": "Híbrido", "size": "large"}, {"id": "bear", "name": "Urso", "size": "large", "speed": {"walk": 40, "climb": 30}}]},
                 r"shape-shifts into a Large bear-humanoid hybrid form or a Large bear, or it returns to its true humanoid form\. Its game statistics, other than its size"),
    "Wereboar": ({"trueForm": {"id": "humanoid", "name": "Forma humanoide"},
                  "forms": [{"id": "hybrid", "name": "Híbrido", "size": "medium"}, {"id": "boar", "name": "Javali", "size": "small", "speed": {"walk": 40}}]},
                 r"shape-shifts into a Medium boar-humanoid hybrid or a Small boar, or it returns to its true humanoid form\. Its game statistics, other than its size"),
    "Wererat": ({"trueForm": {"id": "humanoid", "name": "Forma humanoide"},
                 "forms": [{"id": "hybrid", "name": "Híbrido", "size": "medium"}, {"id": "rat", "name": "Rato", "size": "small"}]},
                r"shape-shifts into a Medium rat-humanoid hybrid or a Small rat, or it returns to its true humanoid form\. Its game statistics, other than its size"),
    "Weretiger": ({"trueForm": {"id": "humanoid", "name": "Forma humanoide"},
                   "forms": [{"id": "hybrid", "name": "Híbrido", "size": "large"}, {"id": "tiger", "name": "Tigre", "size": "large", "speed": {"walk": 40}}]},
                  r"shape-shifts into a Large tiger-humanoid hybrid or a Large tiger, or it returns to its true humanoid form\. Its game statistics, other than its size"),
    "Werewolf": ({"trueForm": {"id": "humanoid", "name": "Forma humanoide"},
                  "forms": [{"id": "hybrid", "name": "Híbrido", "size": "large"}, {"id": "wolf", "name": "Lobo", "size": "medium", "speed": {"walk": 40}}]},
                 r"shape-shifts into a Large wolf-humanoid hybrid or a Medium wolf, or it returns to its true humanoid form\. Its game statistics, other than its size"),
}
shape_shifts_seen = set()
# O Misty Escape (nota 0125): a forma a 0 PV tem de bater com o traço.
MISTY_ESCAPE = r"If the vampire drops to 0 Hit Points outside its resting place, the vampire uses Shape-Shift to become mist"
# Incubus Form e Succubus Form (nota 0125): o outro bloco. Valor: (id do bloco, texto de apoio).
TRAIT_BECOMES = {
    "Incubus Form": ("incubus", r"When the succubus finishes a Long Rest, it can shape-shift into an Incubus, using that stat block instead of this one"),
    "Succubus Form": ("succubus", r"When the incubus finishes a Long Rest, it can shape-shift into a Succubus, using that stat block instead of this one"),
}
becomes_seen = set()
NUMBERS = {"two": 2, "three": 3, "four": 4, "five": 5, "six": 6}


def parse_swallow(who, body):
    """Engolir (nota 0097): o tamanho, quantos de uma vez, as condições, o dano por turno e a regurgitação."""
    flat = " ".join(body.split())
    size = re.search(r"(Tiny|Small|Medium|Large|Huge) or smaller", flat)
    conds = re.search(r"ha(?:s|ve) the (Blinded and Restrained|Restrained) conditions?", flat)
    digest = re.search(r"takes \d+ \((\d+d\d+(?: \+ \d+)?)\) (\w+) damage(?: plus \d+ \((\d+d\d+)\) (\w+) damage)? at the (start|end) of (?:each of )?(?:the [\w -]+'s|its)", flat, re.I)
    frog = re.search(r"At the end of the [\w -]+'s next turn, the swallowed target takes \d+ \((\d+d\d+)\) (\w+) damage", flat)
    if not size or not conds or not (digest or frog):
        problems.append(f"{who}: Swallow não reconhecido")
        return None
    cap = re.search(r"up to (two|three|four|five|six) creatures swallowed", flat)
    out = {"maxSize": size.group(1).lower(), "capacity": NUMBERS[cap.group(1)] if cap else 1,
           "conditions": [c.lower() for c in conds.group(1).split(" and ")]}
    if digest:
        damage = [{"dice": dice(digest.group(1)), "type": digest.group(2).lower()}]
        if digest.group(3):
            damage.append({"dice": dice(digest.group(3)), "type": digest.group(4).lower()})
        out["digest"] = {"damage": damage, "at": "turn_" + digest.group(5).lower()}
    else:
        out["digest"] = {"damage": [{"dice": frog.group(1), "type": frog.group(2).lower()}], "at": "turn_end"}
    reg = re.search(r"takes (\d+) damage or more on a single turn from (?:the swallowed creature|a creature inside it), the [\w -]+ must succeed on a DC (\d+) Constitution saving throw", flat)
    if reg:
        out["note"] = (f"Se sofrer {reg.group(1)} de dano ou mais num turno de quem engoliu: salvaguarda de CON CD {reg.group(2)} no fim do turno, "
                       "ou regurgita (Caído, perto dele); morto, o engolido sai pelo corpo")
    elif frog:
        out["note"] = "Só no fim do próximo turno do sapo; se o dano não matar, o sapo cospe o alvo (o mestre tira as condições)"
    else:
        out["note"] = "Morto o monstro, o engolido sai pelo corpo, Caído"
    return out


def has_spell(actions, name):
    sid = SPELLS.get(re.sub(r" \(.*", "", name).lower())
    level = re.search(r"level (\d)", name)
    return any(s["spellId"] == sid and (not level or s.get("level") == int(level.group(1))) for a in actions if a["kind"] == "spellcasting" for s in a["spells"])


NUMBERS = {"one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6}
NUM = "(" + "|".join(NUMBERS) + ")"


def parse_multiattack(text, actions):
    """Multiattack como opções de passos (nota 0066). Partes só de texto ficam na descrição; None se nada é resolvido."""
    usable = {a["name"].split(" (")[0]: a["id"] for a in actions if a["kind"] in ("attack", "save")}

    known = {s["spellId"]: s for a in actions if a["kind"] == "spellcasting" for s in a["spells"]}

    def ids(names):
        names = re.sub(r"\([A-Z]\) ", "", names)
        out = []
        for n in re.split(r", or |, and |, | or | and ", names):
            n = re.sub(r" on itself$", "", n.strip())
            spell = re.match(r"Spellcasting to cast ([^(]+?)(?: \(level (\d) version\))?$", n)
            if n in usable:
                out.append(usable[n])
            elif n == "Spellcasting":
                # Qualquer magia do bloco.
                out += [f"spell_{sid}" for sid in known]
            elif spell:
                sid = SPELLS.get(spell.group(1).lower())
                if sid not in known or (spell.group(2) and known[sid].get("level") != int(spell.group(2))):
                    problems.append(f"Multiattack: magia fora do Spellcasting do bloco: {n}")
                else:
                    out.append(f"spell_{sid}")
        return out

    sentences = re.split(r"(?<=\.) ", text)
    main = sentences[0]
    if "as many" in main:
        return None
    options = []
    for alternative in re.split(r", or it makes | or (?=uses [A-Z][\w ]+ twice)", main):
        steps = []
        alternative = re.sub(r" (?:if available|if it used [^.,]*)", "", alternative)
        pattern = (rf"{NUM} (?:other )?attacks, using (?P<combo>[A-Z][^.]*?) in any combination"
                   rf"|{NUM} (?P<attack>[A-Z][\w' ]*?) attacks?\b"
                   r"|\buses? (?:either )?(?P<use>[A-Z][\w' ]*?(?: \(level \d version\))?(?:, [A-Z][\w' ]*?)*(?:,? or [A-Z][\w' ]*?)?)(?P<twice> twice)?(?=[.,]|$| and (?:makes|uses|one|two|three))")
        for m in re.finditer(pattern, alternative):
            count = NUMBERS[m.group(1) or m.group(3)] if (m.group(1) or m.group(3)) else (2 if m.group("twice") else 1)
            chosen = ids(m.group("combo") or m.group("attack") or m.group("use"))
            if chosen:
                steps.append({"count": count, "actions": chosen})
        if steps:
            options.append({"steps": steps})
    if not options:
        return None
    result = {"options": options}
    for s in sentences[1:]:
        m = re.match(r"It can replace (one attack|two attacks|any attack|the (?P<from>[A-Z]\w+) attack) with an? (?:use of )?(?P<by>.*?)(?: attack)?(?: if available)?\.$", s)
        if not m:
            continue
        by = ids(m.group("by"))
        if by:
            replace = {"cost": 2 if m.group(1) == "two attacks" else 1, "actions": by}
            if m.group(1) == "any attack":
                replace["max"] = sum(x["count"] for x in options[0]["steps"])
            else:
                replace["max"] = 1
            if m.group("from"):
                replace["from"] = usable[m.group("from")]
            result["replace"] = replace
    return result


def parse_action(who, entry, body):
    first = body.split("\n")[0]
    m = re.match(r"(Melee|Ranged|Melee or Ranged) Attack Roll: ([+-]\d+)(?: to hit)?(?: \([^)]*\))?, (.*?)\. Hit: (.*)$", first)
    if m:
        kind = {"Melee": "melee", "Ranged": "ranged", "Melee or Ranged": "melee_or_ranged"}[m.group(1)]
        action = {**entry, "kind": "attack", "attackKind": kind, "toHit": int(m.group(2))}
        reach = re.search(r"reach (\d+) (?:ft|feet)", m.group(3))
        rng = re.search(r"range (\d+)(?:/(\d+))? (?:ft|feet)", m.group(3))
        if reach:
            action["reach"] = int(reach.group(1))
        if rng:
            action["range"] = int(rng.group(1))
            if rng.group(2):
                action["longRange"] = int(rng.group(2))
        if kind != "ranged" and not reach or kind != "melee" and not rng:
            problems.append(f"{who}: alcance não reconhecido: {m.group(3)}")
        hit = m.group(4)
        action["damage"] = check_damage(who, parse_damage_chain(hit))
        action["onHitConditions"] = conditions_in(re.split(r"(?<=\.) ", hit)[0])
        imposes = imposes_in(hit)
        if imposes:
            action["imposes"] = imposes
        return action
    # A salvaguarda pode vir depois de um texto de movimento ("The bulette spends 5 feet..."), que
    # fica só na descrição. "Strength or Dexterity Saving Throw" e "First Failure" ficam como texto.
    m = re.search(r"(?<!or )\b(\w+) Saving Throw: DC (\d+), [^.]*?\. Failure: (.*?)(?: Success: (.*))?$", body.replace("\n", " "))
    if m and m.group(1) in ABILITY_NAMES:
        fail = m.group(3)
        action = {**entry, "kind": "save", "ability": ABILITY_NAMES[m.group(1)], "dc": int(m.group(2)),
                  "damage": check_damage(who, parse_damage_chain(fail))}
        success = m.group(4) or ""
        action["onSuccess"] = "half" if success.startswith("Half damage") else "none"
        action["onFailConditions"] = conditions_in(fail.split(" Failure or Success:")[0])
        # A área de efeito do alvo ("each creature in a 60-foot Cone"; nota 0098).
        target = re.search(r"Saving Throw: DC \d+, (.*?)\. Failure:", " ".join(body.split()))
        area = parse_area(target.group(1)) if target else None
        if area:
            action["area"] = area
        imposes = imposes_in(fail)
        if imposes:
            action["imposes"] = imposes
        staged(action, fail)
        return action
    # Duas falhas (nota 0101): a primeira impõe a condição (o Incapacitado do Paralyzing Breath); a segunda, pelas etapas (nota 0145).
    m = re.search(r"(?<!or )\b(\w+) Saving Throw: DC (\d+), ([^.]*?)\. (?:If [^.]*\. )?First Failure: The target has the (\w+) condition( until the end of its next turn)?",
                  body.replace("\n", " "))
    if m and m.group(1) in ABILITY_NAMES and m.group(4).lower() in CONDITIONS:
        condition = m.group(4).lower()
        action = {**entry, "kind": "save", "ability": ABILITY_NAMES[m.group(1)], "dc": int(m.group(2)), "damage": [], "onSuccess": "none",
                  "onFailConditions": [condition],
                  "imposes": [{"conditions": [condition], **({"end": "target_turn_end"} if m.group(5) else {})}]}
        area = parse_area(m.group(3))
        if area:
            action["area"] = area
        staged(action, body.replace("\n", " "))
        return action
    if body.startswith("The ") and "casts one of the following spells" in first:
        sc = parse_spellcasting(who, entry, body)
        if sc:
            return sc
    return {**entry, "kind": "text"}


def parse_top(who, top, top_lines):
    c = {}
    m = re.search(r"\bAC (\d+)\b", top)
    c["ac"] = int(m.group(1)) if m else problems.append(f"{who}: sem CA")
    m = re.search(r"Initiative ([+-]\d+) \((\d+)\)", top)
    if m:
        c["initiative"] = int(m.group(1))
        if int(m.group(2)) != 10 + c["initiative"]:
            erratum(who, f"iniciativa {m.group(1)} ({m.group(2)}): o valor entre parênteses não é 10 + bônus")
    else:
        problems.append(f"{who}: sem iniciativa")
    m = re.search(r"HP (\d+) \(([\dd +-]+)\)", top)
    if m:
        c["hp"] = {"average": int(m.group(1)), "formula": dice(m.group(2))}
        if dice_average(c["hp"]["formula"]) != c["hp"]["average"]:
            problems.append(f"{who}: PV {m.group(1)} não bate com {m.group(2)}")
    else:
        m = re.search(r"HP (\d+)\b", top)
        c["hp"] = {"average": int(m.group(1)), "formula": m.group(1)} if m else problems.append(f"{who}: sem PV")
    m = re.search(r"Speed (.+?)(?= Initiative | Str \d|$)", top)
    speed = {}
    if m:
        for part in split_list(m.group(1)):
            sm = re.fullmatch(r"(?:(Fly|Swim|Climb|Burrow|Climb or Fly) )?(\d+) ft\.( \(hover\))?(?: \((.+)\))?", part)
            if not sm:
                problems.append(f"{who}: deslocamento não reconhecido: {part}")
                continue
            if sm.group(4) or sm.group(1) == "Climb or Fly":
                speed.setdefault("notes", []).append(part)
                continue
            speed[(sm.group(1) or "walk").lower()] = int(sm.group(2))
            if sm.group(3):
                speed["hover"] = True
        if "notes" in speed:
            speed["note"] = "; ".join(speed.pop("notes"))
        speed.setdefault("walk", 0)
    c["speed"] = speed
    # Às vezes o PDF separa modificador e salvaguarda do valor ("Dex 3 Wis 6 ... -4 -4 -2 -2"):
    # os pares órfãos vão, na ordem, para os atributos que ficaram sem eles.
    # Leitura linha a linha: uma linha só de números são pares órfãos.
    ab_re = r"\b(Str|Dex|Con|Int|Wis|Cha) ?(\d+)((?: [+-]\d+ [+-]?\d+)?)(?!\d)"  # "Con22" aparece no PDF
    found, orphans = [], []
    for line in top_lines:
        if re.fullmatch(r"(?:[+-]\d+ ?)+", line):
            orphans += re.findall(r"([+-]\d+) ([+-]\d+)", line)
        else:
            found += re.findall(ab_re, line)
    rows = []
    for ab, score, pair in found:
        if re.search(r" \d+$", pair):
            erratum(who, f"salvaguarda de {ab} sem sinal: {pair.strip()}")
            pair = re.sub(r" (\d+)$", r" -\1" if int(pair.split()[0]) < 0 else r" +\1", pair)
        if pair:
            mod, save = pair.split()
        elif orphans:
            mod, save = orphans.pop(0)
        else:
            problems.append(f"{who}: {ab} sem modificador")
            continue
        rows.append((ab, score, mod, save))
    if len(rows) != 6 or orphans:
        problems.append(f"{who}: {len(rows)} atributos")
    c["abilities"], saves = {}, {}
    for ab, score, mod, save in rows:
        k = ab.lower()
        c["abilities"][k] = int(score)
        if modifier(int(score)) != int(mod):
            problems.append(f"{who}: modificador de {ab} {mod} não bate com {score}")
        saves[k] = int(save)
    return c, saves


# Defesas publicadas que não cabem num efeito (escolha do mestre ou condição fora do catálogo de
# predicados): ficam como texto em `notes`, para o mestre. Qualquer outra é problema.
UNMODELED = {
    ("Half-Dragon", "Resistances: Damage type chosen for the Draconic Origin trait below"),
    ("Rakshasa", "Vulnerabilities: Piercing damage from weapons wielded by creatures under the effect of a Bless spell"),
}


# Erros do próprio SRD 5.2.1 achados pelas conferências. Fica o valor publicado, exceto o XP,
# que segue a tabela de ND (regra). Um erro novo que não esteja aqui é problema.
KNOWN_ERRATA = {
    ("Archmage", "XP 8000 não é o da tabela de ND (8400)"),
    ("Gray Ooze", "iniciativa -2 (13): o valor entre parênteses não é 10 + bônus"),
    ("Invisible Stalker", "iniciativa +7 (22): o valor entre parênteses não é 10 + bônus"),
    ("Shambling Mound", "perícia Stealth +3 não é modificador + proficiência (ou especialização)"),
    ("Giant Frog", "perícia Stealth +4 não é modificador + proficiência (ou especialização)"),
    ("Young White Dragon", "salvaguarda de Int sem sinal: -2 2"),
}
errata_seen = []


def erratum(who, msg):
    if (who, msg) in KNOWN_ERRATA:
        errata_seen.append(f"{who}: {msg}")
    else:
        problems.append(f"{who}: {msg}")


def unmodeled(who, c, text_):
    if (who, text_) not in UNMODELED:
        problems.append(f"{who}: defesa não reconhecida: {text_}")
    c.setdefault("notes", []).append(text_)


def parse_details(who, details, c, saves, pb):
    keys = ["Skills", "Resistances", "Vulnerabilities", "Immunities", "Gear", "Senses", "Languages", "CR"]
    spots = sorted((m.start(), k) for k in keys for m in re.finditer(r"(?:^| )" + k + r" ", details))
    fields = {}
    for n, (pos, k) in enumerate(spots):
        end = spots[n + 1][0] if n + 1 < len(spots) else len(details)
        fields[k] = details[pos:end].strip()[len(k):].strip()
    effects = []
    skills = {}
    for part in split_list(fields.get("Skills", "")):
        m = re.fullmatch(r"(.+?) ([+-]\d+)", part)
        if not m or m.group(1) not in SKILLS:
            problems.append(f"{who}: perícia não reconhecida: {part}")
            continue
        sk = SKILLS[m.group(1)]
        skills[sk] = int(m.group(2))
        base = modifier(c["abilities"][SKILL_ABILITY[sk]])
        if skills[sk] not in (base + pb, base + 2 * pb):
            erratum(who, f"perícia {part} não é modificador + proficiência (ou especialização)")
    def defense(kind, key, values, part):
        """`Fire` ou `Charmed (with Mind Blank)`: a ressalva entre parênteses vira `note`."""
        m = re.fullmatch(r"(\w+)(?: \((.+)\))?", part)
        if not m or m.group(1).lower() not in values:
            return False
        eff = {"type": kind, key: m.group(1).lower()}
        if m.group(2):
            eff["note"] = m.group(2)
        effects.append(eff)
        return True

    for kind, field in (("resistance", "Resistances"), ("vulnerability", "Vulnerabilities")):
        for part in split_list(fields.get(field, "")):
            if not defense(kind, "damageType", DAMAGE_TYPES, part):
                unmodeled(who, c, f"{field}: {part}")
    imm = fields.get("Immunities", "")
    dmg_part, _, cond_part = imm.partition(";")
    if not cond_part and dmg_part and all(p.split(" (")[0].lower() in CONDITIONS for p in split_list(dmg_part)):
        dmg_part, cond_part = "", dmg_part
    for part in split_list(dmg_part):
        if not defense("immunity", "damageType", DAMAGE_TYPES, part):
            unmodeled(who, c, f"Immunities: {part}")
    for part in split_list(cond_part):
        if not defense("immunity", "condition", CONDITIONS, part):
            unmodeled(who, c, f"Immunities: {part}")
    senses_text, _, passive = fields.get("Senses", "").partition("Passive Perception")
    for part in split_list(senses_text.strip().rstrip(";")):
        m = re.fullmatch(r"(\w+) (\d+) ft\.(?: \((.+)\))?", part)
        if not m or m.group(1).lower() not in SENSES:
            problems.append(f"{who}: sentido não reconhecido: {part}")
            continue
        sense = {"type": "grant_sense", "sense": m.group(1).lower(), "range": int(m.group(2))}
        if m.group(3):
            sense["note"] = m.group(3)
        effects.append(sense)
    m = re.fullmatch(r"\s*(\d+)", passive)
    if m:
        c["passivePerception"] = int(m.group(1))
        expected = 10 + skills.get("perception", modifier(c["abilities"]["wis"]))
        if c["passivePerception"] != expected:
            problems.append(f"{who}: Percepção passiva {m.group(1)} não é {expected}")
    else:
        problems.append(f"{who}: sem Percepção passiva")
    langs = fields.get("Languages", "")
    tm = re.search(r";?\s*telepathy (\d+) ft\.", langs)
    if tm:
        c["telepathy"] = int(tm.group(1))
        langs = langs[: tm.start()] + langs[tm.end():]
    langs = langs.strip().rstrip(";").strip()
    if langs and langs != "None":
        c["languages"] = langs
    gear = []
    for part in split_list(fields.get("Gear", "")):
        m = re.fullmatch(r"(.+?)(?: \((\d+)\))?", part)
        name, qty = m.group(1), int(m.group(2)) if m.group(2) else None
        singular = re.sub(r"s$", "", name) if qty else name
        item = {"name": name}
        iid = ITEMS.get(name.lower()) or ITEMS.get(singular.lower())
        if iid:
            item["itemId"] = iid
        if qty:
            item["quantity"] = qty
        gear.append(item)
    if gear:
        c["gear"] = gear
    c["saves"] = {}
    for k, v in saves.items():
        mod = modifier(c["abilities"][k])
        if v != mod:
            c["saves"][k] = v
            if v != mod + pb:
                problems.append(f"{who}: salvaguarda de {k} {v:+d} não é modificador + proficiência")
    c["skills"] = skills
    c["effects"] = effects
    return fields


# Efeitos passivos de traços (Fase 1.5): (efeitos, regex do trecho de apoio na descrição).
# A luz é contexto que o motor não conhece: a Desvantagem leva `note` e vira lembrete situacional.
CORROSIVE_WEAPON = {"type": "contact_damage", "on": "hit",
                    "note": "Corrosive Form: munição não mágica é destruída; arma não mágica sofre -1 cumulativo nos ataques (destruída em -5; Mending remove)"}
ALL_CHECKS_DIS = [{"type": "disadvantage", "target": f"check.{a}", "note": "Na luz do sol"} for a in ("str", "dex", "con", "int", "wis", "cha")]
TRAIT_EFFECTS = {
    # O membro decepado vira um Troll Limb (nota 0120).
    "Loathsome Limbs": ([{"type": "severed_limb", "monsterId": "troll_limb", "damageType": "slashing", "min": 15,
                          "note": "1 nível de Exaustão por membro perdido; os membros crescem de novo quando recupera PV"}],
                        r"If the troll ends any turn Bloodied and took 15\+ Slashing damage during that turn, one of the troll's limbs is severed"),
    "Magic Resistance": ([{"type": "advantage", "target": "save.all", "when": {"against": {"source": "magic"}}}],
                         r"^The [\w -]+ has Advantage on saving throws against spells and other magical effects\.$"),
    # Sucesso automático (d20_rule) e os ataques de magia erram (nota 0093).
    "Greater Magic Resistance": ([{"type": "d20_rule", "rule": "auto_success", "target": "save.all", "when": {"against": {"source": "magic"}}},
                                  {"type": "attacks_against", "mode": "miss", "when": {"attackKind": "spell"}}],
                                 r"^The [\w -]+ automatically succeeds on saving throws against spells and other magical effects, and the attack rolls of spells automatically miss it\."),
    "Invisibility": ([{"type": "condition", "condition": "invisible"}], r"has the Invisible condition\.$"),
    "Sunlight Sensitivity": ([{"type": "disadvantage", "target": "attack.all", "note": "Na luz do sol"}] + ALL_CHECKS_DIS,
                             r"^While in sunlight, the [\w -]+ has Disadvantage on ability checks and attack rolls\.$"),
    "Light Sensitivity": ([{"type": "disadvantage", "target": "attack.all", "note": "Na Luz Plena"}],
                          r"^While in Bright Light, the [\w -]+ has Disadvantage on attack rolls\.$"),
    # Incapacitado, não vale: o Host confere ao rolar (nota 0086).
    "Evasion": ([{"type": "evasion", "ability": "dex"}],
                r"^If the [\w -]+ is subjected to an effect that allows it to make a Dexterity saving throw to take only half damage, "),
    # Regras do d20 dos monstros (nota 0093): o Host avalia pelo estado do monstro, do alvo e pelo mapa.
    "Pack Tactics": ([{"type": "advantage", "target": "attack.all", "when": {"allyNearTarget": True}}],
                     r"^The [\w -]+ has Advantage on (?:an attack roll|attack rolls) against a creature if at least one of the [\w -]+'s allies is within 5 feet of the creature and the ally doesn't have the Incapacitated condition\.$"),
    "Blood Frenzy": ([{"type": "advantage", "target": "attack.all", "when": {"targetInjured": True}}],
                     r"^The [\w -]+ has Advantage on attack rolls against any creature that doesn't have all its Hit Points\.$"),
    "Bloodied Frenzy": ([{"type": "advantage", "target": "attack.all", "when": {"bloodied": True}},
                         {"type": "advantage", "target": "save.all", "when": {"bloodied": True}}],
                        r"^While Bloodied, the [\w -]+ has Advantage on attack rolls and saving throws\.$"),
    # Duas redações no SRD: só corpo a corpo, ou todo ataque.
    "Bloodied Fury": [([{"type": "advantage", "target": "attack.melee", "when": {"bloodied": True}}],
                       r"^The [\w -]+ has Advantage on melee attack rolls while it is Bloodied\.$"),
                      ([{"type": "advantage", "target": "attack.all", "when": {"bloodied": True}}],
                       r"^While Bloodied, the [\w -]+ has Advantage on attack rolls\.$")],
    "Blurred Form": ([{"type": "attacks_against", "mode": "disadvantage", "when": {"not": {"hasCondition": "incapacitated"}}}],
                     r"^Attack rolls against the [\w -]+ are made with Disadvantage unless the [\w -]+ has the Incapacitated condition\.$"),
    # O Magic Missile e os ataques de magia à distância não o afetam; o Host rola o 1d6 e, no 6, a magia volta (nota 0138).
    "Reflective Carapace": ([{"type": "spell_reflection", "spellIds": ["magic_missile"], "rangedSpellAttacks": True, "die": 6, "reflectOn": 6}],
                            r"^If the [\w -]+ is targeted by a Magic Missile spell or a spell that requires a ranged attack roll, roll 1d6\. On a 1-5, the [\w -]+ is unaffected\. On a 6, "),
    # Reações ao dano e ao turno (nota 0094): o Host aplica ao resolver a proposta e no início do turno.
    "Acid Absorption": ([{"type": "damage_absorption", "damageType": "acid"}],
                        r"^Whenever the [\w -]+ is subjected to Acid damage, it takes no damage and instead regains a number of Hit Points equal to the Acid damage dealt\.$"),
    "Fire Absorption": ([{"type": "damage_absorption", "damageType": "fire"}],
                        r"^Whenever the [\w -]+ is subjected to Fire damage, it regains a number of Hit Points equal to the Fire damage dealt\.$"),
    "Lightning Absorption": ([{"type": "damage_absorption", "damageType": "lightning"}],
                             r"^Whenever the [\w -]+ is subjected to Lightning damage, it regains a number of Hit Points equal to the Lightning damage dealt\.$"),
    "Undead Fortitude": ([{"type": "zero_hp_save", "ability": "con", "dc": 5, "unlessDamageTypes": ["radiant"], "unlessCritical": True}],
                         r"^If damage reduces the [\w -]+ to 0 Hit Points, it makes a Constitution saving throw \(DC 5 plus the damage taken\) unless the damage is Radiant or from a Critical Hit\. On a successful save, the [\w -]+ drops to 1 Hit Point instead\.$"),
    "Aversion to Fire": ([{"type": "on_damage", "damageTypes": ["fire"],
                           "effects": [{"type": "disadvantage", "target": "attack.all"}] + [{"type": "disadvantage", "target": f"check.{a}"} for a in ("str", "dex", "con", "int", "wis", "cha")]}],
                         r"^If the [\w -]+ takes Fire damage, it has Disadvantage on attack rolls and ability checks until the end of its next turn\.$"),
    "Freeze": ([{"type": "on_damage", "damageTypes": ["cold"], "effects": [{"type": "reminder", "on": "turn_start", "note": "Deslocamento 20 ft menor neste turno"}]}],
               r"^If the [\w -]+ takes Cold damage, its Speed decreases by 20 feet until the end of its next turn\.$"),
    "Swarm": ([{"type": "no_healing"}], r"The swarm can't regain Hit Points or gain Temporary Hit Points\.$"),
    # O Black Pudding causa dano em quem acerta; os dois estragam a arma (lembrete).
    "Corrosive Form": [([{"type": "contact_damage", "on": "melee_hit", "dice": "1d8", "damageType": "acid"}, CORROSIVE_WEAPON],
                        r"^A creature that hits the [\w -]+ with a melee attack roll takes 4 \(1d8\) Acid damage\. Nonmagical ammunition is destroyed immediately after hitting"),
                       ([CORROSIVE_WEAPON],
                        r"^Nonmagical ammunition is destroyed immediately after hitting the [\w -]+ and dealing any damage\. Any nonmagical weapon takes a cumulative -1 penalty")],
    # Auras (nota 0100): o dano no fim do turno do dono, ou a salvaguarda de quem começa o turno dentro.
    "Fire Aura": (lambda m: [{"type": "aura", "radius": int(m[2]), "on": "owner_turn_end", "damage": [{"dice": m[3], "type": "fire"}],
                              **({"notWhileIncapacitated": True} if m[4] else {}),
                              **({"note": "Só as criaturas que ele escolher: descarte as outras propostas"} if m[1] else {})}],
                  r"^At the end of each of the [\w -]+'s turns, each creature (of the [\w -]+'s choice )?in a (\d+)-foot Emanation originating from the [\w -]+ takes \d+ \((\d+d\d+)\) Fire damage( unless the [\w -]+ has the Incapacitated condition)?"),
    "Heat Aura": (lambda m: [{"type": "aura", "radius": int(m[1]), "on": "owner_turn_end", "damage": [{"dice": m[2], "type": "fire"}]}],
                  r"^At the end of each of the [\w -]+'s turns, each creature in a (\d+)-foot Emanation originating from the [\w -]+ takes \d+ \((\d+d\d+)\) Fire damage\.$"),
    "Fear Aura": (lambda m: [{"type": "aura", "radius": int(m[1]), "on": "turn_start", "save": {"ability": "wis", "dc": int(m[2])}, "conditions": ["frightened"],
                              "immuneOnSuccess": True, "enemiesOnly": True, "notWhileIncapacitated": True}],
                  r"^The [\w -]+ emanates an aura in a (\d+)-?foot Emanation while it doesn't have the Incapacitated condition\. Wisdom Saving Throw: DC (\d+), any enemy that starts its turn in the aura\. Failure: The target has the Frightened condition until the start of its next turn\. Success: The target is immune to this [\w -]+'s aura for 24 hours\.$"),
    "Stench": (lambda m: [{"type": "aura", "radius": int(m[2]), "on": "turn_start", "save": {"ability": "con", "dc": int(m[1])}, "conditions": ["poisoned"],
                           **({"immuneOnSuccess": True} if m[3] else {})}],
               r"^Constitution Saving Throw: DC (\d+), any creature that starts its turn in a (\d+)-foot Emanation originating from the [\w -]+\. Failure: The target has the Poisoned condition until the start of its next turn\.( Success: The target is immune)?"),
    "Gibbering": (lambda m: [{"type": "aura", "radius": int(m[2]), "on": "turn_start", "save": {"ability": "wis", "dc": int(m[1])}, "notWhileIncapacitated": True,
                              "note": "Na falha, role 1d8: 1-4, nada neste turno; 5-6, sem ação nem Ação Bônus e todo o movimento numa direção aleatória; 7-8, ataque corpo a corpo numa criatura aleatória ao alcance (ou nada)"}],
                  r"^The [\w -]+ babbles incoherently while it doesn't have the Incapacitated condition\. Wisdom Saving Throw: DC (\d+), any creature that starts its turn within (\d+) feet of the [\w -]+ while it is babbling\."),
    "Vile Appearance": (lambda m: [{"type": "aura", "radius": int(m[2]), "on": "turn_start", "save": {"ability": "wis", "dc": int(m[1])}, "conditions": ["frightened"],
                                    "immuneOnSuccess": True, "note": "Só Bestas e Humanoides que veem a forma verdadeira da bruxa"}],
                        r"^Wisdom Saving Throw: DC (\d+), any Beast or Humanoid that starts its turn within (\d+) feet of the [\w -]+ and can see the [\w -]+'s true form\. Failure: The target has the Frightened condition until the start of its next turn\. Success: The target is immune"),
    # Ao morrer, no fim do turno e passiva (nota 0101).
    "Death Burst": (lambda m: [{"type": "aura", "radius": int(m[3]), "on": "owner_death", "save": {"ability": ABILITY_NAMES[m[1]], "dc": int(m[2])},
                                "damage": [{"dice": m[4], "type": m[5].lower()}], "onSuccess": "half"}],
                    r"^The [\w -]+ explodes when it dies\. (\w+) Saving Throw: DC (\d+), each creature in a (\d+)-foot Emanation originating from the [\w -]+\. Failure: \d+ \((\d+d\d+)\) (\w+) damage\. Success: Half damage\.$"),
    "Death Throes": (lambda m: [{"type": "aura", "radius": int(m[3]), "on": "owner_death", "save": {"ability": ABILITY_NAMES[m[1]], "dc": int(m[2])},
                                 "damage": [{"dice": m[4], "type": m[5].lower()}, {"dice": m[6], "type": m[7].lower()}], "onSuccess": "half",
                                 "note": "Fora do Abismo, ele volta com todos os PV num lugar do Abismo"}],
                     r"^The [\w -]+ explodes when it dies\. (\w+) Saving Throw: DC (\d+), each creature in a (\d+)-foot Emanation originating from the [\w -]+\. Failure: \d+ \((\d+d\d+)\) (\w+) damage plus \d+ \((\d+d\d+)\) (\w+) damage\. Success: Half damage\."),
    # Só com o Aboleth debaixo d'água; na falha, a maldição do muco (`afflictions.json`, nota 0137).
    "Mucus Cloud": (lambda m: [{"type": "aura", "radius": int(m[2]), "on": "owner_turn_end", "save": {"ability": "con", "dc": int(m[1])}, "underwaterOnly": True}],
                    r"^While underwater, the [\w -]+ is surrounded by mucus\. Constitution Saving Throw: DC (\d+), each creature in a (\d+)-foot Emanation originating from the [\w -]+ at the end of the [\w -]+'s turn\."),
    "Aura of Authority": (lambda m: [{"type": "aura", "radius": int(m[1]), "on": "passive", "notWhileIncapacitated": True,
                                      "effects": [{"type": "advantage", "target": "attack.all"}, {"type": "advantage", "target": "save.all"}]}],
                          r"^While in a (\d+)-foot Emanation originating from the [\w -]+, the [\w -]+ and its allies have Advantage on attack rolls and saving throws, provided the [\w -]+ doesn't have the Incapacitated condition\.$"),
    "Barbed Hide": ([{"type": "contact_damage", "on": "grapple_turn_start", "dice": "1d10", "damageType": "piercing"}],
                    r"^At the start of each of its turns, the [\w -]+ deals 5 \(1d10\) Piercing damage to any creature it is grappling or any creature grappling it\.$"),
    # Troll e Troll Limb regeneram com 0 PV e param com Ácido ou Fogo; o Shield Guardian e o Oni, só com 1 PV.
    "Regeneration": [([{"type": "turn_start_heal", "value": value, "bloodiedOnly": False, "fromZero": True, "suppressedBy": ["acid", "fire"]}],
                      rf"^The [\w -]+ regains {value} Hit Points at the start of each of its turns\. If the [\w -]+ takes Acid or Fire damage, this trait doesn't function on the [\w -]+'s next turn\. The [\w -]+ dies only if it starts its turn with 0 Hit Points and doesn't regenerate\.$")
                     for value in (15, 5)] + [
                     ([{"type": "turn_start_heal", "value": 10, "bloodiedOnly": False}],
                      r"^The [\w -]+ regains 10 Hit Points at the start of each of its turns if it has at least 1 Hit Point\.$")],
    "Berserk": ([{"type": "turn_start_roll", "id": "berserk", "name": "Berserk", "dice": "1d6", "min": 6, "when": {"bloodied": True},
                  "note": "Ataca a criatura mais próxima que vê; sem ninguém ao alcance, um objeto"}],
                r"^Whenever the [\w -]+ starts its turn Bloodied, roll 1d6\. On a 6, the [\w -]+ goes berserk\."),
}
traits_curated = set()

# Reações dos monstros (nota 0095): o mestre usa depois, pelo botão na entrada do chat. Valor: (montagem pelo texto, texto de apoio).
WEAPON_NOTE = "Só segurando uma arma"
REACTIONS = {
    "Parry": (lambda m: {"trigger": "melee_hit", "acBonus": int(m.group(1)), "note": WEAPON_NOTE},
              r"^Trigger: The [\w -]+ is hit by a melee attack roll while holding a weapon\. Response: The [\w -]+ adds (\d) to its AC against that attack, possibly causing it to miss\.$"),
    "Riposte": (lambda m: {"trigger": "melee_hit", "acBonus": int(m.group(1)), "then": {"actionId": "rapier", "onlyOnMiss": True}, "note": WEAPON_NOTE},
                r"^Trigger: The [\w -]+ is hit by a melee attack roll while holding a weapon\. Response: The [\w -]+ adds (\d) to its AC against that attack, possibly causing it to miss\. On a miss, the [\w -]+ makes one Rapier attack against the triggering creature if within range\.$"),
    "Protection": (lambda m: {"trigger": "ally_hit", "range": 5, "acBonus": 5, "untilNextTurn": True, "note": "Só em quem usa o amuleto do guardião"},
                   r"^Trigger: An attack roll hits the wearer of the guardian's amulet while the wearer is within 5 feet of the guardian\. Response: The wearer gains a \+5 bonus to AC, including against the triggering attack"),
    "Whirlwind of Sand": (lambda m: {"trigger": "hit", "acBonus": 2, "note": "Teleporta até 60 ft; quem ela escolher a até 5 ft do destino fica Cego até o fim do próximo turno dela (o mestre aplica)"},
                          r"^Trigger: The [\w -]+ is hit by an attack roll\. Response: The [\w -]+ adds 2 to its AC against the attack, possibly causing the attack to miss, and the [\w -]+ teleports up to 60 feet"),
    # Shield: +5 na CA até o início do próximo turno; o Counterspell, contra uma magia conjurada (nota 0138).
    "Protective Magic": (lambda m: {"trigger": "hit", "acBonus": 5, "untilNextTurn": True, "counterspell": True, "note": "Shield (também contra Magic Missile)"},
                         r"^The [\w -]+ casts Counterspell or Shield in response to the spell's trigger"),
    "Reflexive Antennae": (lambda m: {"trigger": "hit", "then": {"actionId": "antennae"}},
                           r"^Trigger: An attack roll hits the [\w -]+\. Response: The [\w -]+ uses Antennae\.$"),
    "Burst of Ingenuity": (lambda m: {"trigger": "roll", "range": 30, "rollBonus": 2},
                           r"^Trigger: The [\w -]+ or another creature within 30 feet makes an ability check or a saving throw\. Response: The [\w -]+ adds 2 to the roll\.$"),
}
reactions_curated = set()

lines = clean(text(FIRST_PAGE, LAST_PAGE))
starts = [i for i, l in enumerate(lines) if HEADER.match(l)]
creatures, dropped = [], []
# O texto de cada bloco, como o PDF o dá (nota 0148): o conversor em TypeScript (`rules-engine/convert`) tem de chegar ao mesmo JSON.
blocks = []
for n, h in enumerate(starts):
    name = lines[h - 1]
    who = name
    m = HEADER.match(lines[h])
    c = {"id": snake(name), "name": name, "size": [s.lower() for s in m.group(1).split(" or ")]}
    if m.group(2):
        c["swarmOf"] = m.group(2).lower()
        c["type"] = "beast" if m.group(3) == "Beasts" else "undead"
    else:
        c["type"] = m.group(4).lower()
        if m.group(5):
            c["tags"] = [snake(t) for t in m.group(5).split(",")]
    c["alignment"] = m.group(6)
    end = starts[n + 1] - 1 if n + 1 < len(starts) else len(lines)
    body = lines[h + 1:end]
    blocks.append({"id": c["id"], "text": "\n".join([name, lines[h], *body])})
    first_section = next((k for k, l in enumerate(body) if l in SECTIONS), len(body))
    head = " ".join(body[:first_section])
    cr_m = re.search(r"CR (\d+(?:/\d)?) \((?:XP )?([\d,]+)(?: XP)?(?:, or ([\d,]+) in lair)?; PB \+(\d)\)", head)
    if not cr_m:
        problems.append(f"{who}: ND não reconhecido")
        continue
    cr = parse_cr(cr_m.group(1))
    xp, pb = CR_TABLE[cr if cr < 1 else int(cr)]
    published_xp = int(cr_m.group(2).replace(",", ""))
    if cr == 0 and published_xp == 0:
        xp = 0  # ND 0 vale 0 ou 10 XP (p. 256): 0 para quem não tem ataques.
    if published_xp != xp:
        erratum(who, f"XP {published_xp} não é o da tabela de ND ({xp})")
    if int(cr_m.group(4)) != pb:
        problems.append(f"{who}: PB {cr_m.group(4)} não bate com ND {cr_m.group(1)}")
    split_at = re.compile(r" (?:Skills|Resistances|Vulnerabilities|Immunities|Gear|Senses) ").search(head, head.find("Str "))
    top, details = head[: split_at.start()], head[split_at.start():].strip()
    stats, saves = parse_top(who, top, body[:first_section])
    c.update(stats)
    parse_details(who, details, c, saves, pb)
    c["cr"] = float(cr) if cr < 1 else int(cr)
    c["xp"] = xp
    if cr_m.group(3):
        c["lairXp"] = int(cr_m.group(3).replace(",", ""))
    # Seções de traços e ações: cada entrada começa com "Nome. " ou "Nome (limite). ".
    traits, actions, section, current = [], [], None, None
    entries = []
    for line in body[first_section:]:
        if line in SECTIONS:
            section = line
            continue
        lm = re.match(r"Legendary Action Uses: (\d+)(?: \((\d+) in Lair\))?\.", line)
        if section == "Legendary Actions" and lm:
            c["legendaryActionUses"] = {"count": int(lm.group(1))}
            if lm.group(2):
                c["legendaryActionUses"]["lairCount"] = int(lm.group(2))
            current = None
            continue
        em = ENTRY.match(line)
        if em and not line.startswith(("Failure", "Success", "Hit:", "Trigger:", "Response:")):
            current = {"section": section, "name": em.group(1), "note": em.group(2), "body": em.group(3)}
            entries.append(current)
        elif current is not None and SPELL_LIST.match(line):
            current["body"] += "\n" + line
        elif (current is not None and not em and SPELL_LIST.match(current["body"].split("\n")[-1])
              and (current["body"].endswith(",") or "," in line)):
            # Lista de magias partida em várias linhas: a linha anterior termina em vírgula ou esta
            # continua a lista. Um título solto entre blocos ("Doppelganger") não tem vírgula.
            current["body"] += " " + line
        elif current is not None and (re.search(r"[.:)]$", line) or line.startswith(("Failure", "Success", "Hit:", "Trigger:", "Response:"))):
            current["body"] += "\n" + line
        else:
            # Só títulos de seção entre blocos ("Black Dragons") podem sobrar; texto com pontuação não.
            if not re.fullmatch(r"[A-Z][\w'-]*(?: (?:[A-Z][\w'-]*|of))*", line):
                problems.append(f"{who}: linha sem entrada: {line}")
            dropped.append(f"{who}: {line}")
    seen = set()
    for e in entries:
        limit, extra = parse_limit(e["note"], who)
        name = e["name"] if extra is None or limit else f"{e['name']} ({extra})"
        base = {"id": snake(name), "name": name}
        if base["id"] in seen:
            base["id"] = f"{base['id']}_{SECTIONS[e['section']] or 'trait'}"
        seen.add(base["id"])
        if limit:
            base["limit"] = limit
        if extra and limit:
            base["name"] = f"{e['name']} ({extra})"
        description = e["body"]
        if e["section"] == "Traits":
            trait = {**base, "description": description}
            curated = TRAIT_EFFECTS.get(e["name"])
            if curated:
                # Uma curadoria ou várias redações do mesmo traço: vale a primeira cujo texto de apoio bate.
                options = curated if isinstance(curated, list) else [curated]
                found = next(((effects, re.search(evidence, description)) for effects, evidence in options if re.search(evidence, description)), None)
                if found is None:
                    problems.append(f"{who} / {e['name']}: efeito curado sem o texto de apoio {[ev for _, ev in options]}")
                else:
                    # Uma curadoria pode montar os efeitos pelo texto (os números da aura; nota 0100).
                    trait["effects"] = found[0](found[1]) if callable(found[0]) else found[0]
                traits_curated.add(e["name"])
            becomes = TRAIT_BECOMES.get(e["name"])
            if becomes:
                if re.search(becomes[1], " ".join(description.split())):
                    trait["becomes"] = {"monsterId": becomes[0]}
                else:
                    problems.append(f"{who} / {e['name']}: troca de bloco sem o texto de apoio {becomes[1]}")
                becomes_seen.add(e["name"])
            traits.append(trait)
            continue
        if e["section"] is None:
            problems.append(f"{who}: entrada fora de seção: {e['name']}")
            continue
        entry = {**base, "activation": SECTIONS[e["section"]], "description": description}
        action = parse_action(f"{who} / {e['name']}", entry, description)
        cast_name = e["name"].split(" (")[0]
        if cast_name == "Swallow" and action["kind"] in ("save", "text"):
            swallow = parse_swallow(f"{who} / {e['name']}", description)
            if swallow:
                action["swallow"] = swallow
        boost = BOOSTS.get(cast_name)
        if boost and action["kind"] == "text":
            build, evidence = boost
            found = re.search(evidence, description)
            if found:
                action["boost"] = build(found)
            else:
                problems.append(f"{who} / {e['name']}: efeito direto sem o texto de apoio {evidence}")
            boosts_seen.add(cast_name)
        made = MONSTER_SUMMONS.get(cast_name)
        if made and action["kind"] == "text":
            build, evidence = made
            found = re.search(evidence, " ".join(description.split()))
            if found:
                action.update(build(found))
            else:
                problems.append(f"{who} / {e['name']}: criaturas curadas sem o texto de apoio {evidence}")
            monster_summons_seen.add(cast_name)
        if cast_name in CAST_ACTIONS and action["kind"] == "text":
            casts = parse_casts(f"{who} / {e['name']}", description)
            if casts:
                note = CAST_ACTIONS[cast_name] or next((CHARM_NOTES[x["spellId"]] for x in casts["spells"] if x["spellId"] in CHARM_NOTES), None)
                if note:
                    casts["note"] = note
                action["casts"] = casts
            cast_actions_seen.add(cast_name)
        reaction = REACTIONS.get(e["name"].split(" (")[0])
        if reaction and action["kind"] == "text":
            build, evidence = reaction
            found = re.search(evidence, description)
            if found:
                action["reaction"] = build(found)
            else:
                problems.append(f"{who} / {e['name']}: reação curada sem o texto de apoio {evidence}")
            reactions_curated.add(e["name"].split(" (")[0])
        actions.append(action)
    if traits:
        c["traits"] = traits
    for a in actions:
        legendary = a.get("activation") == "legendary"
        if legendary and "can't take this action again until the start of its next turn" in a["description"].replace("\n", " "):
            a["limit"] = {"per": "turn", "count": 1}
        if a["kind"] == "text" and (a["name"].startswith("Multiattack") or legendary):
            text = a["description"].replace("\n", " ")
            if legendary:
                # "casts Command (level 2 version), using the same spellcasting ability as Spellcasting".
                text = re.sub(r"casts ([A-Z][\w' ]*?(?: \(level \d version\))?), using the same spellcasting ability as Spellcasting",
                              lambda m: "uses Spellcasting to cast " + m.group(1) if has_spell(actions, m.group(1)) else m.group(0), text)
            multi = parse_multiattack(text, actions)
            if multi:
                a["multiattack"] = multi
    shift_curated = SHAPE_SHIFTS.get(who)
    if shift_curated:
        shift_def, evidence = shift_curated
        shift_action = next((a for a in actions if a["id"] == "shape_shift" and a["kind"] == "text"), None)
        if shift_action is None or not re.search(evidence, " ".join(shift_action["description"].split())):
            problems.append(f"{who}: Shape-Shift curado sem o texto de apoio {evidence}")
        else:
            form_ids = {shift_def["trueForm"]["id"], *(f["id"] for f in shift_def["forms"])}
            only = {}
            for a in actions:
                found = re.search(r"\(([\w ]+?) Forms? Only\)", a["name"])
                if found:
                    names = [snake(x) for x in found.group(1).split(" or ")]
                    names = [shift_def["trueForm"]["id"] if x in ("humanoid", "vampire") and shift_def["trueForm"]["id"] == x else x for x in names]
                    unknown = [x for x in names if x not in form_ids]
                    if unknown:
                        problems.append(f"{who} / {a['name']}: forma desconhecida {unknown}")
                    only[a["id"]] = names
            if shift_def.get("atZeroHp") and not any(re.search(MISTY_ESCAPE, " ".join(t["description"].split())) for t in traits):
                problems.append(f"{who}: forma a 0 PV sem o texto de apoio {MISTY_ESCAPE}")
            shift_action["shapeShift"] = {**shift_def, **({"onlyIn": only} if only else {})}
        shape_shifts_seen.add(who)
    c["actions"] = actions
    if not actions:
        problems.append(f"{who}: sem ações")
    creatures.append(c)

# Ordem estável dos campos (facilita o diff).
ORDER = ["id", "name", "size", "swarmOf", "type", "tags", "alignment", "ac", "initiative", "hp", "speed", "abilities",
         "saves", "skills", "passivePerception", "languages", "telepathy", "gear", "cr", "xp", "lairXp", "effects",
         "notes", "traits", "legendaryActionUses", "actions"]
creatures = [{k: c[k] for k in ORDER if k in c} for c in creatures]
ids = [c["id"] for c in creatures]
dups = {i for i in ids if ids.count(i) > 1}
if dups:
    problems.append(f"ids repetidos: {sorted(dups)}")

with open(OUT, "w", encoding="utf-8", newline="\n") as fh:
    json.dump(creatures, fh, indent=2, ensure_ascii=False)
    fh.write("\n")
BLOCKS = HERE.parent.parent / "tests" / "srd" / "monster-blocks.json"
with open(BLOCKS, "w", encoding="utf-8", newline="\n") as fh:
    json.dump(blocks, fh, indent=1, ensure_ascii=False)
    fh.write("\n")
kinds = {}
for c in creatures:
    for a in c["actions"]:
        kinds[a["kind"]] = kinds.get(a["kind"], 0) + 1
print("criaturas:", len(creatures), "ações por tipo:", kinds)
print("linhas descartadas (títulos de seção entre blocos):", len(dropped))
for name in SHAPE_SHIFTS:
    if name not in shape_shifts_seen:
        problems.append(f"Shape-Shift curado sem monstro no compêndio: {name}")
for name in TRAIT_BECOMES:
    if name not in becomes_seen:
        problems.append(f"troca de bloco sem traço no compêndio: {name}")
for name in MONSTER_SUMMONS:
    if name not in monster_summons_seen:
        problems.append(f"criaturas curadas sem ação no compêndio: {name}")
for name in BOOSTS:
    if name not in boosts_seen:
        problems.append(f"efeito direto sem ação no compêndio: {name}")
for name in CAST_ACTIONS:
    if name not in cast_actions_seen:
        problems.append(f"ação que conjura sem ação no compêndio: {name}")
for name in REACTIONS:
    if name not in reactions_curated:
        problems.append(f"curadoria de reação sem ação no compêndio: {name}")
for name in TRAIT_EFFECTS:
    if name not in traits_curated:
        problems.append(f"curadoria de traço sem traço no compêndio: {name}")
for d in dropped:
    print("   ", d)
print("erros conhecidos do SRD:", len(errata_seen))
for e in errata_seen:
    print("   ", e)
missing = {f"{w}: {m}" for w, m in KNOWN_ERRATA} - set(errata_seen)
for e in sorted(missing):
    problems.append(f"erro conhecido não encontrado (o PDF mudou?): {e}")
print("problemas:", len(problems))
for p in problems:
    print(" -", p)
sys.exit(1 if problems else 0)
