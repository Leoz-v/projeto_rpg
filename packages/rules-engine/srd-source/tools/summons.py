"""Curadoria das invocações (nota 0119), usada por `import_spells.py` e `import_magic_items.py`.

Cada magia (pelo nome), item ou variante (`(id, variante)`) tem a invocação (`summon`, no formato
de `schemas/summon.ts`) e as citações do SRD que a apoiam: o importador confere que cada uma aparece
na descrição. O que não cabe na invocação (o tipo da criatura do Find Familiar, a tabela da Efreeti
Bottle, as recargas em dias) fica no texto, que vai para o chat.
"""


def opt(monster, count=1, per_slot=None, min_slot=None):
    o = {"monsterId": monster, "count": count}
    if per_slot:
        o["perSlot"] = per_slot
    if min_slot:
        o["minSlot"] = min_slot
    return o


def summon(*options, range_, initiative, vanish=False, concentration=False, unique=False, random=False, duration=None):
    s = {"options": list(options)}
    if random:
        s["random"] = True
    s["range"] = range_
    s["initiative"] = initiative
    if vanish:
        s["vanish"] = True
    if concentration:
        s["concentration"] = True
    if unique:
        s["unique"] = True
    if duration:
        s["duration"] = duration
    return s


AFTER = "immediately after you on your Initiative count"

# Find Familiar: as Feras de Nível de Desafio 0 do compêndio entram na importação (`familiar_options`).
FAMILIAR_TEXT = ["Appearing in an unoccupied space within range", "It rolls its own Initiative and acts on its own turn",
                 "When the familiar drops to 0 Hit Points, it disappears", "You can't have more than one familiar at a time"]

# Os blocos que ficam dentro das magias (nota 0126): montados pelo motor no círculo usado, com o ataque, a CD e o
# modificador de quem conjura. `sc(base, por_círculo, a_partir_de)` é um número que cresce com o círculo.
def sc(base, per_level=0, from_level=0):
    v = {"base": base}
    if per_level:
        v["perLevel"] = per_level
    if from_level:
        v["fromLevel"] = from_level
    return v


def dmg(count, die, bonus=None, type_=None, ability=False):
    d = {"count": count if isinstance(count, dict) else sc(count), "die": die}
    if bonus is not None:
        d["bonus"] = bonus if isinstance(bonus, dict) else sc(bonus)
    if ability:
        d["ability"] = True
    if type_:
        d["type"] = type_
    return d


def scores(s, d, c, i, w, ch):
    return {"str": s, "dex": d, "con": c, "int": i, "wis": w, "cha": ch}


def block_summon(block, *, range_, concentration=False, unique=False, with_summoner=False, duration=None):
    s = {"block": block, "range": range_, "initiative": "after", "vanish": True}
    if concentration:
        s["concentration"] = True
    if unique:
        s["unique"] = True
    if with_summoner:
        s["withSummoner"] = True
    if duration:
        s["duration"] = duration
    return s


STEED = {
    "name": "Otherworldly Steed", "size": "large", "type": "celestial", "alignment": "Neutral",
    "ac": sc(10, 1), "hp": sc(5, 10), "speed": {"walk": 60}, "levelSpeed": {"level": 4, "speed": {"fly": 60}},
    "abilities": scores(18, 12, 14, 6, 12, 8), "passivePerception": 11, "languages": "Telepatia de 1 milha (só com quem conjurou)",
    "traits": [{"id": "life_bond", "name": "Life Bond",
                "description": "When you regain Hit Points from a level 1+ spell, the steed regains the same number of Hit Points if you're within 5 feet of it."}],
    "actions": [
        {"id": "otherworldly_slam", "name": "Otherworldly Slam", "kind": "attack", "attackKind": "melee", "reach": 5, "damage": [dmg(1, 8, sc(0, 1))],
         "description": "Melee Attack Roll: Bonus equals your spell attack modifier, reach 5 ft. Hit: 1d8 plus the spell's level of Radiant (Celestial), Psychic (Fey), or Necrotic (Fiend) damage."},
        {"id": "fell_glare", "name": "Fell Glare", "kind": "save", "activation": "bonus_action", "perLongRest": True, "onlyIn": ["fiend"], "ability": "wis",
         "imposes": [{"conditions": ["frightened"], "end": "actor_turn_end"}],
         "description": "Wisdom Saving Throw: DC equals your spell save DC, one creature within 60 feet the steed can see. Failure: The target has the Frightened condition until the end of your next turn."},
        {"id": "fey_step", "name": "Fey Step", "kind": "text", "activation": "bonus_action", "perLongRest": True, "onlyIn": ["fey"],
         "description": "The steed teleports, along with its rider, to an unoccupied space of your choice up to 60 feet away from itself."},
        {"id": "healing_touch", "name": "Healing Touch", "kind": "text", "activation": "bonus_action", "perLongRest": True, "onlyIn": ["celestial"],
         "description": "One creature within 5 feet of the steed regains a number of Hit Points equal to 2d8 plus the spell's level."},
    ],
    "variants": [{"id": "celestial", "name": "Celestial", "type": "celestial", "damageType": "radiant"},
                 {"id": "fey", "name": "Fada", "type": "fey", "damageType": "psychic"},
                 {"id": "fiend", "name": "Corruptor", "type": "fiend", "damageType": "necrotic"}],
    "lifeBond": True,
}
INSECT = {
    "name": "Giant Insect", "size": "large", "type": "beast", "alignment": "Unaligned",
    "ac": sc(11, 1), "hp": sc(30, 10, 4), "speed": {"walk": 40, "climb": 40},
    "abilities": scores(17, 13, 15, 4, 14, 3), "passivePerception": 12, "languages": "Entende os idiomas de quem conjurou",
    "effects": [{"type": "grant_sense", "sense": "darkvision", "range": 60}],
    "traits": [{"id": "spider_climb", "name": "Spider Climb", "description": "The insect can climb difficult surfaces, including along ceilings, without needing to make an ability check."}],
    "actions": [
        {"id": "multiattack", "name": "Multiattack", "kind": "text", "multiattack": [{"count": "half_level", "actions": ["poison_jab", "web_bolt"]}],
         "description": "The insect makes a number of attacks equal to half this spell's level (round down)."},
        {"id": "poison_jab", "name": "Poison Jab", "kind": "attack", "attackKind": "melee", "reach": 10,
         "damage": [dmg(1, 6, sc(3, 1), "piercing"), dmg(1, 4, None, "poison")],
         "description": "Melee Attack Roll: Bonus equals your spell attack modifier, reach 10 ft. Hit: 1d6 + 3 plus the spell's level Piercing damage plus 1d4 Poison damage."},
        {"id": "web_bolt", "name": "Web Bolt", "kind": "attack", "attackKind": "ranged", "range": 60, "onlyIn": ["spider"], "damage": [dmg(1, 10, sc(3, 1), "bludgeoning")],
         "description": "Ranged Attack Roll: Bonus equals your spell attack modifier, range 60 ft. Hit: 1d10 + 3 plus the spell's level Bludgeoning damage, and the target's Speed is reduced to 0 until the start of the insect's next turn."},
        {"id": "venomous_spew", "name": "Venomous Spew", "kind": "save", "activation": "bonus_action", "onlyIn": ["centipede"], "ability": "con",
         "imposes": [{"conditions": ["poisoned"], "end": "actor_turn_start"}],
         "description": "Constitution Saving Throw: Your spell save DC, one creature the insect can see within 10 feet. Failure: The target has the Poisoned condition until the start of the insect's next turn."},
    ],
    "variants": [{"id": "centipede", "name": "Centopeia"}, {"id": "spider", "name": "Aranha"}, {"id": "wasp", "name": "Vespa", "speed": {"fly": 40}}],
}
DRAGON = {
    "name": "Draconic Spirit", "size": "large", "type": "dragon", "alignment": "Neutral",
    "ac": sc(14, 1), "hp": sc(50, 10, 5), "speed": {"walk": 30, "fly": 60, "swim": 30},
    "abilities": scores(19, 14, 17, 10, 14, 14), "passivePerception": 12, "languages": "Draconic, entende os idiomas de quem conjurou",
    "effects": [*[{"type": "resistance", "damageType": t} for t in ["acid", "cold", "fire", "lightning", "poison"]],
                *[{"type": "immunity", "condition": c} for c in ["charmed", "frightened", "poisoned"]],
                {"type": "grant_sense", "sense": "blindsight", "range": 30}, {"type": "grant_sense", "sense": "darkvision", "range": 60}],
    "traits": [{"id": "shared_resistances", "name": "Shared Resistances",
                "description": "When you summon the spirit, choose one of its Resistances. You have Resistance to the chosen damage type until the spell ends."}],
    "actions": [
        {"id": "multiattack", "name": "Multiattack", "kind": "text", "multiattack": [{"count": "half_level", "actions": ["rend"]}, {"count": 1, "actions": ["breath_weapon"]}],
         "description": "The spirit makes a number of Rend attacks equal to half the spell's level (round down), and it uses Breath Weapon."},
        {"id": "rend", "name": "Rend", "kind": "attack", "attackKind": "melee", "reach": 10, "damage": [dmg(1, 6, sc(4, 1), "piercing")],
         "description": "Melee Attack Roll: Bonus equals your spell attack modifier, reach 10 feet. Hit: 1d6 + 4 + the spell's level Piercing damage."},
        {"id": "breath_weapon", "name": "Breath Weapon", "kind": "save", "ability": "dex", "damage": [dmg(2, 6)], "onSuccess": "half", "area": {"shape": "cone", "length": 30},
         "description": "Dexterity Saving Throw: DC equals your spell save DC, each creature in a 30-foot Cone. Failure: 2d6 damage of a type this spirit has Resistance to (your choice when you cast the spell). Success: Half damage."},
    ],
    "variants": [{"id": t, "name": n, "damageType": t} for t, n in [("acid", "Ácido"), ("cold", "Frio"), ("fire", "Fogo"), ("lightning", "Elétrico"), ("poison", "Veneno")]],
    "sharedResistance": True,
}
OBJECT = {
    "name": "Animated Object", "size": "medium", "type": "construct", "alignment": "Unaligned",
    "ac": sc(15), "hp": sc(10), "speed": {"walk": 30},
    "abilities": scores(16, 10, 10, 3, 3, 1), "passivePerception": 6, "languages": "Entende os idiomas de quem conjurou",
    "effects": [*[{"type": "immunity", "damageType": t} for t in ["poison", "psychic"]],
                *[{"type": "immunity", "condition": c} for c in ["charmed", "exhaustion", "frightened", "paralyzed", "poisoned"]],
                {"type": "grant_sense", "sense": "blindsight", "range": 30}],
    "actions": [
        {"id": "slam", "name": "Slam", "kind": "attack", "attackKind": "melee", "reach": 5, "damage": [dmg(sc(1, 1, 5), 4, 3, "force")],
         "description": "Melee Attack Roll: Bonus equals your spell attack modifier, reach 5 ft. Hit: Force damage equal to 1d4 + 3 (Medium or smaller), 2d6 + 3 + your spellcasting ability modifier (Large), or 2d12 + 3 + your spellcasting ability modifier (Huge)."},
    ],
    "variants": [
        {"id": "tiny", "name": "Miúdo", "size": "tiny"},
        {"id": "small", "name": "Pequeno", "size": "small"},
        {"id": "medium", "name": "Médio", "size": "medium"},
        {"id": "large", "name": "Grande", "size": "large", "hp": sc(20), "weight": 2, "damage": {"slam": [dmg(sc(2, 1, 5), 6, 3, "force", ability=True)]}},
        {"id": "huge", "name": "Enorme", "size": "huge", "hp": sc(40), "weight": 3, "damage": {"slam": [dmg(sc(2, 1, 5), 12, 3, "force", ability=True)]}},
    ],
    "count": "ability_modifier",
}

# Magias: nome -> (invocação, citações). `None` nas opções: as do Find Familiar.
SPELL_SUMMONS = {
    "Find Familiar": (None, FAMILIAR_TEXT),
    "Animate Dead": (summon(opt("skeleton", 1, per_slot=2), opt("zombie", 1, per_slot=2), range_=10, initiative="own", duration="Controle por 24 horas"),
                     ["a Skeleton if you chose bones or a Zombie if you chose a corpse", "two additional Undead creatures for each spell slot level above 3",
                      "The creature is under your control for 24 hours"]),
    "Create Undead": (summon(opt("ghoul", 3, per_slot=1), opt("ghast", 2, per_slot=1, min_slot=8), opt("wight", 2, per_slot=1, min_slot=8),
                             opt("mummy", 2, min_slot=9), range_=10, initiative="own", duration="Controle por 24 horas"),
                      ["Choose up to three corpses", "four Ghouls", "five Ghouls or two Ghasts or Wights", "six Ghouls, three Ghasts or Wights, or two Mummies"]),
    # Nota 0126: os blocos dentro das magias.
    "Find Steed": (block_summon(STEED, range_=30, unique=True, with_summoner=True),
                   ["This creature uses the Otherworldly Steed stat block", "If you already have a steed from this spell, the steed is replaced by the new one",
                    "choose the steed's creature type--Celestial, Fey, or Fiend", "The steed disappears if it drops to 0 Hit Points or if you die",
                    "AC 10 + 1 per spell level HP 5 + 10 per spell level", "Speed 60 ft., Fly 60 ft. (requires level 4+ spell)",
                    "Str 18 +4 +4 Dex 12 +1 +1 Con 14 +2 +2 Int 6 -2 -2 Wis 12 +1 +1 Cha 8 -1 -1", "Passive Perception 11"]),
    "Giant Insect": (block_summon(INSECT, range_=60, concentration=True),
                     ["You summon a giant centipede, spider, or wasp", "The creature disappears when it drops to 0 Hit Points or when the spell ends",
                      "takes its turn immediately after yours", "AC 11 + the spell's level HP 30 + 10 for each spell level above 4",
                      "Speed 40 ft., Climb 40 ft., Fly 40 ft. (Wasp only)", "Str 17 +3 +3 Dex 13 +1 +1 Con 15 +2 +2 Int 4 -3 -3 Wis 14 +2 +2 Cha 3 -4 -4",
                      "Darkvision 60 ft.; Passive Perception 12"]),
    "Summon Dragon": (block_summon(DRAGON, range_=60, concentration=True),
                      ["uses the Draconic Spirit stat block", "The creature disappears when it drops to 0 Hit Points or when the spell ends",
                       "takes its turn immediately after yours", "AC 14 + the spell's level HP 50 + 10 for each spell level above 5",
                       "Speed 30 ft., Fly 60 ft., Swim 30 ft.", "Str 19 +4 +4 Dex 14 +2 +2 Con 17 +3 +3 Int 10 +0 +0 Wis 14 +2 +2 Cha 14 +2 +2",
                       "Resistances Acid, Cold, Fire, Lightning, Poison Immunities Charmed, Frightened, Poisoned Senses Blindsight 30 ft., Darkvision 60 ft.;"]),
    "Animate Objects": (block_summon(OBJECT, range_=120, concentration=True),
                        ["The maximum number of objects is equal to your spellcasting ability modifier",
                         "a Medium or smaller target counts as one object, a Large target counts as two, and a Huge target counts as three",
                         "until the spell ends or until it is reduced to 0 Hit Points", "shares your Initiative count and takes its turn immediately after yours",
                         "The creature's Slam damage increases by 1d4 (Medium or smaller), 1d6 (Large), or 1d12 (Huge) for each spell slot level above 5",
                         "AC 15 HP 10 (Medium or smaller), 20 (Large), 40 (Huge) Speed 30 ft.",
                         "Str 16 +3 +3 Dex 10 +0 +0 Con 10 +0 +0 Int 3 -4 -4 Wis 3 -4 -4 Cha 1 -5 -5"]),
}


def familiar_options(monsters):
    """As Feras de Nível de Desafio 0, em ordem de nome."""
    beasts = [m for m in monsters if m.get("type") == "beast" and m.get("cr") in (0, "0")]
    return [opt(m["id"]) for m in sorted(beasts, key=lambda m: m["name"])]


def familiar(monsters):
    return summon(*familiar_options(monsters), range_=10, initiative="own", vanish=True, unique=True)


ELEMENTAL = ["understands your languages, obeys your commands, and takes its turn " + AFTER, "disappears after 1 hour"]
FIGURINE = ["becomes a living creature specified in the figurine's description", "takes its turn " + AFTER,
            "It reverts to a figurine early if its creature form drops to 0 Hit Points"]

GRAY = ["weasel", "giant_rat", "badger", "boar", "panther", "giant_badger", "dire_wolf", "giant_elk"]
RUST = ["rat", "owl", "mastiff", "goat", "giant_goat", "giant_boar", "lion", "brown_bear"]
TAN = ["jackal", "ape", "baboon", "axe_beak", "black_bear", "giant_weasel", "giant_hyena", "tiger"]


def bag(ids):
    return summon(*[opt(i) for i in ids], random=True, range_=20, initiative="after", vanish=True, duration="Até o próximo amanhecer")


BAG_TEXT = ["throw it up to 20 feet", "The creature vanishes at the next dawn or when it is reduced to 0 Hit Points", "it acts " + AFTER]


def horn(count):
    return summon(opt("berserker", count), range_=60, initiative="own", vanish=True, duration="1 hora")


HORN_TEXT = ["Each spirit uses the Berserker stat block and returns to Ysgard after 1 hour or when it drops to 0 Hit Points"]

# Itens e variantes: chave -> (invocação, citações).
ITEM_SUMMONS = {
    ("bag_of_tricks", "gray"): (bag(GRAY), BAG_TEXT + ["1 Weasel 5 Panther 2 Giant Rat 6 Giant Badger 3 Badger 7 Dire Wolf 4 Boar 8 Giant Elk"]),
    ("bag_of_tricks", "rust"): (bag(RUST), BAG_TEXT + ["1 Rat 5 Giant Goat 2 Owl 6 Giant Boar 3 Mastiff 7 Lion 4 Goat 8 Brown Bear"]),
    ("bag_of_tricks", "tan"): (bag(TAN), BAG_TEXT + ["1 Jackal 5 Black Bear 2 Ape 6 Giant Weasel 3 Baboon 7 Giant Hyena 4 Axe Beak 8 Tiger"]),
    "bowl_of_commanding_water_elementals": (summon(opt("water_elemental"), range_=5, initiative="after", vanish=True, duration="1 hora"),
                                            ["summon a Water Elemental", "as close to the bowl as possible"] + ELEMENTAL),
    "brazier_of_commanding_fire_elementals": (summon(opt("fire_elemental"), range_=5, initiative="after", vanish=True, duration="1 hora"),
                                              ["summon a Fire Elemental"] + ELEMENTAL),
    "censer_of_controlling_air_elementals": (summon(opt("air_elemental"), range_=5, initiative="after", vanish=True, duration="1 hora"),
                                             ["summon an Air Elemental"] + ELEMENTAL),
    "stone_of_controlling_earth_elementals": (summon(opt("earth_elemental"), range_=30, initiative="after", vanish=True, duration="1 hora"),
                                              ["summon an Earth Elemental", "within 30 feet of yourself, obeys your commands, and takes its turn " + AFTER,
                                               "disappears after 1 hour"]),
    ("elemental_gem", "blue_sapphire"): (summon(opt("air_elemental"), range_=5, initiative="after", vanish=True, duration="1 hora"), ["Blue sapphire Air Elemental"] + ELEMENTAL),
    ("elemental_gem", "emerald"): (summon(opt("water_elemental"), range_=5, initiative="after", vanish=True, duration="1 hora"), ["Emerald Water Elemental"] + ELEMENTAL),
    ("elemental_gem", "red_corundum"): (summon(opt("fire_elemental"), range_=5, initiative="after", vanish=True, duration="1 hora"), ["Red corundum Fire Elemental"] + ELEMENTAL),
    ("elemental_gem", "yellow_diamond"): (summon(opt("earth_elemental"), range_=5, initiative="after", vanish=True, duration="1 hora"), ["Yellow diamond Earth Elemental"] + ELEMENTAL),
    ("figurine_of_wondrous_power", "bronze_griffon"): (summon(opt("griffon"), range_=60, initiative="after", vanish=True, duration="Até 6 horas"),
                                                       FIGURINE + ["It can become a Griffon for up to 6 hours"]),
    ("figurine_of_wondrous_power", "golden_lions"): (summon(opt("lion", 2), range_=60, initiative="after", vanish=True, duration="Até 1 hora"),
                                                     FIGURINE + ["You can use one figurine or both simultaneously", "Each can become a Lion for up to 1 hour"]),
    ("figurine_of_wondrous_power", "ivory_goats"): (summon(opt("giant_goat"), opt("riding_horse"), range_=60, initiative="after", vanish=True),
                                                    FIGURINE + ["This figurine can become a Giant Goat for up to 3 hours", "with the same statistics as a Riding Horse"]),
    ("figurine_of_wondrous_power", "marble_elephant"): (summon(opt("elephant"), range_=60, initiative="after", vanish=True, duration="Até 24 horas"),
                                                        FIGURINE + ["It can become an Elephant for up to 24 hours"]),
    ("figurine_of_wondrous_power", "obsidian_steed"): (summon(opt("nightmare"), range_=60, initiative="after", vanish=True, duration="Até 24 horas"),
                                                       FIGURINE + ["can become a Nightmare for up to 24 hours"]),
    ("figurine_of_wondrous_power", "onyx_dog"): (summon(opt("mastiff"), range_=60, initiative="after", vanish=True, duration="Até 6 horas"),
                                                 FIGURINE + ["can become a Mastiff for up to 6 hours"]),
    ("figurine_of_wondrous_power", "serpentine_owl"): (summon(opt("giant_owl"), range_=60, initiative="after", vanish=True, duration="Até 8 horas"),
                                                       FIGURINE + ["can become a Giant Owl for up to 8 hours"]),
    ("figurine_of_wondrous_power", "silver_raven"): (summon(opt("raven"), range_=60, initiative="after", vanish=True, duration="Até 12 horas"),
                                                     FIGURINE + ["can become a Raven for up to 12 hours"]),
    ("horn_of_valhalla", "silver"): (horn(2), HORN_TEXT + ["Silver 2 None"]),
    ("horn_of_valhalla", "brass"): (horn(3), HORN_TEXT + ["Brass 3"]),
    ("horn_of_valhalla", "bronze"): (horn(4), HORN_TEXT + ["Bronze 4"]),
    ("horn_of_valhalla", "iron"): (horn(5), HORN_TEXT + ["Iron 5"]),
    "ring_of_djinni_summoning": (summon(opt("djinni"), range_=120, initiative="own", vanish=True, concentration=True, duration="Concentração, até 1 hora"),
                                 ["The djinni appears in an unoccupied space you choose within 120 feet of yourself",
                                  "It remains as long as you maintain Concentration, to a maximum of 1 hour, or until it drops to 0 Hit Points"]),
    "efreeti_bottle": (summon(opt("efreeti"), range_=30, initiative="own", duration="1 hora (pela tabela)"),
                       ["an Efreeti appears in an unoccupied space within 30 feet of you", "the GM rolls on the following table"]),
    "staff_of_the_python": (summon(opt("giant_constrictor_snake"), range_=10, initiative="after"),
                            ["causing the staff to become a Giant Constrictor Snake in that space", "shares your Initiative count, taking its turn immediately after yours"]),
}

# Usos por amanhecer, como cargas (a invocação gasta uma): id -> (cargas, citação).
ITEM_CHARGES = {
    "bag_of_tricks": (3, "Once three fuzzy objects have been pulled from the bag, the bag can't be used again until the next dawn"),
    "bowl_of_commanding_water_elementals": (1, "The bowl can't be used this way again until the next dawn"),
    "brazier_of_commanding_fire_elementals": (1, "The brazier can't be used this way again until the next dawn"),
    "censer_of_controlling_air_elementals": (1, "The censer can't be used this way again until the next dawn"),
    "stone_of_controlling_earth_elementals": (1, "The stone can't be used this way again until the next dawn"),
}

# Itens que somem ao invocar: o Elemental Gem quebra.
CONSUMED = {"elemental_gem": "the gem ceases to be magical"}


def check(who, quotes, description, problems):
    flat = description.replace("\n", " ")
    for q in quotes:
        if q not in flat:
            problems.append(f"{who}: invocação curada sem o texto de apoio '{q}'")


def put(item, problems):
    """Põe a invocação no item e nas variantes, e as cargas por amanhecer; devolve as chaves usadas."""
    seen = set()
    for holder, key in [(item, item["id"])] + [(v, (item["id"], v["id"])) for v in item.get("variants", [])]:
        if key in ITEM_SUMMONS:
            seen.add(key)
            holder["summon"], quotes = ITEM_SUMMONS[key]
            check(str(key), quotes, item["description"], problems)
    if item["id"] in ITEM_CHARGES:
        seen.add(("charges", item["id"]))
        count, quote = ITEM_CHARGES[item["id"]]
        # As cargas que o item já tem (da magia que ele conjura) ficam.
        if "charges" not in item:
            item["charges"] = {"max": count, "regain": "all at dawn", "regainDice": str(count)}
        elif item["charges"]["max"] != count:
            problems.append(f"{item['id']}: cargas {item['charges']['max']}, a invocação pede {count}")
        check(item["id"], [quote], item["description"], problems)
    if item["id"] in CONSUMED:
        seen.add(("consumed", item["id"]))
        item["consumable"] = True
        check(item["id"], [CONSUMED[item["id"]]], item["description"], problems)
    return seen


ALL_KEYS = set(ITEM_SUMMONS) | {("charges", k) for k in ITEM_CHARGES} | {("consumed", k) for k in CONSUMED}


# Magias que trocam a forma (nota 0121): nome -> (forma, citações).
SPELL_FORMS = {
    "Shapechange": ({"target": "self", "excludeTypes": ["construct", "undead"], "maxCr": "level", "keepMental": True, "spells": True,
                     "reshape": True},
                    ["Challenge Rating no higher than your level or Challenge Rating", "it can't be a Construct or an Undead",
                     "you retain your creature type; alignment; personality; Intelligence, Wisdom, and Charisma scores",
                     "If you have the Spellcasting feature, you retain it too",
                     "until you take a Magic action to shape-shift into a different eligible form"]),
    # Nota 0124: as formas em outras criaturas.
    "Polymorph": ({"target": "other", "types": ["beast"], "maxCr": "target", "keepMental": False, "save": "wis",
                   "endsWithoutTempHp": True},
                  ["The target must succeed on a Wisdom saving throw or shape-shift into a Beast form",
                   "Challenge Rating equal to or less than the target's (or the target's level if it doesn't have a Challenge Rating)",
                   "retains its alignment, personality, creature type, Hit Points, and Hit Point Dice",
                   "The spell ends early on the target if it has no Temporary Hit Points left",
                   "it can't speak or cast spells", "The target's gear melds into the new form"]),
    "True Polymorph": ({"target": "other", "maxCr": "target", "keepMental": False, "save": "wis", "takesType": True},
                       ["An unwilling creature can make a Wisdom saving throw",
                        "Challenge Rating equal to or less than the target's Challenge Rating or level",
                        "it retains its Hit Points, Hit Point Dice, alignment, and personality",
                        "it can't speak or cast spells", "The target's gear melds into the new form"]),
    "Animal Shapes": ({"target": "other", "types": ["beast"], "maxSize": "large", "maxCr": 4, "keepMental": True, "many": True,
                       "reshape": True, "targetEnds": True},
                      ["Choose any number of willing creatures", "a Large or smaller Beast of your choice that has a Challenge Rating of 4 or lower",
                       "you can take a Magic action to transform the targets again",
                       "Intelligence, Wisdom, and Charisma scores", "it can't cast spells",
                       "until the target ends it as a Bonus Action"]),
}
