"""Curadoria de usar itens (Fase 9, nota 0074), usada por `import_gear.py` e `import_magic_items.py`.

Cada item (ou variante, com a chave `(id, variante)`) tem o uso (`use`, no formato de
`schemas/item-use.ts`) e as citações do SRD que o apoiam: o importador confere que cada uma aparece
na descrição. O que não cabe no uso fica no texto do item, que vai para o chat.
"""

TYPES = [("acid", "Ácido"), ("cold", "Frio"), ("fire", "Fogo"), ("force", "Energia"), ("lightning", "Elétrico"), ("necrotic", "Necrótico"),
         ("poison", "Veneno"), ("psychic", "Psíquico"), ("radiant", "Radiante"), ("thunder", "Trovejante")]
PHYSICAL = ["bludgeoning", "piercing", "slashing"]


def use(*parts, many=False, duration=None, area=None, charges=None, max_charges=None):
    u = {"targets": "many"} if many else {}
    if duration:
        u["duration"] = duration
    u["parts"] = list(parts)
    # A área para o gabarito no mapa e as cargas gastas por uso (nota 0102).
    if area:
        u["area"] = area
    if charges:
        u["charges"] = charges
    # Quem usa escolhe gastar até `maxCharges` (Ring of the Ram; nota 0117).
    if max_charges:
        u["maxCharges"] = max_charges
    return u


def heal(dice, temporary=False):
    return {"kind": "heal", "dice": dice, **({"temporary": True} if temporary else {})}


def restore(*conditions, exhaustion=False):
    return {"kind": "restore", **({"conditions": list(conditions)} if conditions else {}), **({"exhaustion": True} if exhaustion else {})}


def buff(*effects, options=()):
    return {"kind": "buff", **({"effects": list(effects)} if effects else {}), **({"options": list(options)} if options else {})}


def cond(*conditions):
    return {"kind": "condition", "conditions": list(conditions)}


def dmg(dice, type_):
    return {"dice": dice, "type": type_}


def save(ability, dc, *damage, on_fail=(), only=(), exempt=(), half=False):
    p = {"kind": "save", "ability": ability, "dc": dc}
    if damage:
        p["damage"] = list(damage)
    if half:
        p["onSuccess"] = "half"
    if on_fail:
        p["onFailConditions"] = list(on_fail)
    if only:
        p["onlyTypes"] = list(only)
    if exempt:
        p["exceptTypes"] = list(exempt)
    return p


def resist(t):
    return {"type": "resistance", "damageType": t}


def bonus(target):
    return {"type": "d20_bonus", "dice": "1d4", "target": target}


def adv(target, **more):
    return {"type": "advantage", "target": target, **more}


DEX_DC = {"ability": "dex"}
DEX_DC_TEXT = "Dexterity saving throw (DC 8 plus your Dexterity modifier and Proficiency Bonus)"

# Equipamento de aventura: id -> (uso, citações).
GEAR_USE = {
    "acid": (use(save("dex", DEX_DC, dmg("2d6", "acid"))), [DEX_DC_TEXT, "or take 2d6 Acid damage"]),
    "alchemists_fire": (use(save("dex", DEX_DC, dmg("1d4", "fire"))), [DEX_DC_TEXT, "or take 1d4 Fire damage"]),
    "holy_water": (use(save("dex", DEX_DC, dmg("2d8", "radiant"), only=("fiend", "undead"))),
                   [DEX_DC_TEXT, "or take 2d8 Radiant damage if it is a Fiend or an Undead"]),
    "antitoxin": (use(buff(adv("save.all", when={"against": {"condition": "poisoned"}})), duration="1 hora"),
                  ["Advantage on saving throws to avoid or end the Poisoned condition for 1 hour"]),
}

# Itens mágicos: id ou (id, variante) -> (uso, citações).
MAGIC_USE = {
    ("potion_of_healing", "healing"): (use(heal("2d4+2")), ["Potion of Healing 2d4 + 2 Common"]),
    ("potion_of_healing", "greater"): (use(heal("4d4+4")), ["(greater) 4d4 + 4 Uncommon"]),
    ("potion_of_healing", "superior"): (use(heal("8d4+8")), ["(superior) 8d4 + 8 Rare"]),
    ("potion_of_healing", "supreme"): (use(heal("10d4+20")), ["(supreme) 10d4 + 20 Very Rare"]),
    "elixir_of_health": (use(restore("blinded", "deafened", "paralyzed", "poisoned")),
                         ["the following conditions end on you: Blinded, Deafened, Paralyzed, and Poisoned"]),
    # Os efeitos da magia Bless (`spell_resolution.py`).
    "potion_of_heroism": (use(heal("10", temporary=True), buff(bonus("attack.all"), bonus("save.all")), duration="1 hora"),
                          ["you gain 10 Temporary Hit Points that last for 1 hour", "under the effect of the Bless spell"]),
    "potion_of_invisibility": (use(cond("invisible"), duration="1 hora; acaba ao atacar, causar dano ou conjurar"),
                               ["you have the Invisible condition for 1 hour"]),
    "potion_of_invulnerability": (use(buff(*[resist(t) for t in PHYSICAL + [t for t, _ in TYPES]]), duration="1 minuto"),
                                  ["For 1 minute after you drink this potion, you have Resistance to all damage"]),
    "potion_of_resistance": (use(buff(options=[{"label": pt, "effects": [resist(t)]} for t, pt in TYPES]), duration="1 hora"),
                             ["you have Resistance to one type of damage for 1 hour"]),
    **{("potion_of_giant_strength", vid): (use(buff({"type": "set_minimum_score", "ability": "str", "value": value}), duration="1 hora"),
                                           ["your Strength score changes for 1 hour", f"{label} {value}"])
       for vid, label, value in [("hill", "(hill)", 21), ("frost_or_stone", "(frost or stone)", 23), ("fire", "(fire)", 25),
                                 ("cloud", "(cloud)", 27), ("storm", "(storm)", 29)]},
    # Os efeitos da magia Enlarge/Reduce.
    "potion_of_growth": (use(buff(adv("check.str"), adv("save.str"), {"type": "extra_damage", "dice": "1d4"}, {"type": "size_change", "steps": 1}), duration="10 minutos"),
                         ['you gain the "enlarge" effect of the Enlarge/Reduce spell for 10 minutes']),
    "potion_of_diminution": (use(buff({"type": "disadvantage", "target": "check.str"}, {"type": "disadvantage", "target": "save.str"},
                                      {"type": "damage_penalty", "dice": "1d4", "weapon": True, "minimum": 1}, {"type": "size_change", "steps": -1}),
                                 duration="1d4 horas"),
                             ['you gain the "reduce" effect of the Enlarge/Reduce spell for 1d4 hours']),
    # Os efeitos da magia Haste.
    "potion_of_speed": (use(buff({"type": "flat_bonus", "target": "ac", "value": 2}, adv("save.dex"),
                                 {"type": "reminder", "on": "turn_start",
                                  "note": "Haste: Deslocamento dobrado e uma ação a mais neste turno (Atacar com um ataque, Disparada, "
                                          "Desengajar, Esconder ou Usar)."}), duration="1 minuto"),
                        ["you gain the effect of the Haste spell for 1 minute"]),
    "potion_of_climbing": (use(buff({"type": "grant_speed", "speed": "climb", "value": "walk"},
                                    adv("skill.athletics", note="Só para escalar.")), duration="1 hora"),
                           ["you gain a Climb Speed equal to your Speed for 1 hour", "Advantage on Strength (Athletics) checks to climb"]),
    "potion_of_flying": (use(buff({"type": "grant_speed", "speed": "fly", "value": "walk"}), duration="1 hora"),
                         ["you gain a Fly Speed equal to your Speed for 1 hour"]),
    "potion_of_poison": (use({"kind": "damage", "damage": [dmg("4d6", "poison")]}, save("con", 13, on_fail=("poisoned",)), duration="1 hora"),
                         ["you take 4d6 Poison damage and must succeed on a DC 13 Constitution saving throw or have the Poisoned condition for 1 hour"]),
    "potion_of_vitality": (use(restore("poisoned", exhaustion=True), buff({"type": "hit_die_healing", "maximum": True}), duration="24 horas (Dados de Vida no máximo)"),
                           ["it removes any Exhaustion levels you have and ends the Poisoned condition on you",
                            "you regain the maximum number of Hit Points for any Hit Point Die you spend"]),
    # Na ficha e na defesa (nota 0116).
    "cloak_of_invisibility": (use(cond("invisible"), duration="1 hora, ou até baixar o capuz ou tirar a capa", charges=1),
                              ["expend 1 charge to give yourself the Invisible condition for 1 hour"]),
    "ring_of_invisibility": (use(cond("invisible"), duration="Até tirar o anel ou ficar visível com uma Ação Bônus"),
                             ["take a Magic action to give yourself the Invisible condition"]),
    "oil_of_sharpness": (use({"kind": "buff", "effects": [{"type": "flat_bonus", "target": "attack.weapon", "value": 3}, {"type": "flat_bonus", "target": "damage.weapon", "value": 3}],
                              "weapon": {"nonmagical": True, "damageTypes": ["slashing", "piercing"]}}),
                         ["Melee weapons that are nonmagical and deal Slashing or Piercing damage are affected", "turning the coated weapon into a +3 Weapon"]),
    "pearl_of_power": (use({"kind": "recover_slot", "maxLevel": 3}, charges=1), ["regain one expended spell slot of level 3 or lower"]),
    "periapt_of_health": (use(heal("2d4+2"), charges=1), ["take a Magic action to regain 2d4 + 2 Hit Points"]),
    # No ataque e nas reações (nota 0117).
    "iron_bands": (use({"kind": "attack", "range": "ranged", "bonusFrom": [{"ability": "dex"}, {"proficiency": 1}], "onHitConditions": ["restrained"], "maxSize": "huge"},
                       duration="Até você soltar com uma Ação Bônus (teste de FOR CD 20 para quebrar)", charges=1),
                   ["throw the sphere at a Huge or smaller creature", "an attack bonus equal to your Dexterity modifier plus your Proficiency Bonus",
                    "On a hit, the target has the Restrained condition"]),
    "ring_of_the_ram": (use({"kind": "attack", "range": "ranged", "spell": True, "bonus": 7, "damage": [dmg("2d10", "force")], "perCharge": True}, charges=1, max_charges=3),
                        ["expend 1 to 3 charges to make a ranged spell attack", "makes its attack roll with a +7 bonus", "for each charge you spend, the target takes 2d10 Force damage"]),
    "rope_of_entanglement": (use(save("dex", 15, on_fail=("restrained",)), duration="Até soltar a corda (teste de FOR ou DES CD 15 para escapar)"),
                             ["must succeed on a DC 15 Dexterity saving throw or have the Restrained condition"]),
    "wand_of_paralysis": (use(save("con", 15, on_fail=("paralyzed",)), duration="1 minuto (repete a salvaguarda no fim de cada turno dele)", charges=1),
                          ["DC 15 Constitution saving throw or have the Paralyzed condition for 1 minute"]),
    "dust_of_disappearance": (use(cond("invisible"), many=True, duration="2d4 minutos; acaba ao atacar, causar dano ou conjurar"),
                              ["have the Invisible condition for 2d4 minutes"]),
    "dust_of_sneezing_and_choking": (use(save("con", 15, on_fail=("incapacitated",), exempt=("construct", "elemental", "ooze", "plant", "undead")),
                                         many=True, duration="repete a salvaguarda no fim de cada turno"),
                                     ["DC 15 Constitution saving throw", "Constructs, Elementals, Oozes, Plants, and Undead succeed on the save automatically",
                                      "it has the Incapacitated condition"]),
    "bead_of_force": (use(save("dex", 15, dmg("5d4", "force")), many=True),
                      ["must succeed on a DC 15 Dexterity saving throw or take 5d4 Force damage"]),
    # Itens com área (nota 0102): o gabarito no mapa propõe os alvos; "à sua escolha" fica para quem usa desmarcar.
    "horn_of_blasting": (use(save("con", 15, dmg("5d8", "thunder"), on_fail=("deafened",), half=True), many=True, duration="Ensurdecido por 1 minuto",
                             area={"shape": "cone", "length": 30}),
                         ["blast in a 30-foot Cone", "DC 15 Constitution saving throw", "takes 5d8 Thunder damage and has the Deafened condition for 1 minute",
                          "takes half as much damage only"]),
    "mace_of_terror": (use(save("wis", 15, on_fail=("frightened",)), many=True, duration="1 minuto", area={"shape": "emanation", "radius": 30}, charges=1),
                       ["expend 1 charge to release a wave of terror", "Each creature of your choice within 30 feet of you must succeed on a DC 15 Wisdom saving throw",
                        "have the Frightened condition for 1 minute"]),
    "pipes_of_haunting": (use(save("wis", 15, on_fail=("frightened",)), many=True, duration="1 minuto; repete a salvaguarda no fim de cada turno",
                              area={"shape": "emanation", "radius": 30}, charges=1),
                          ["expend 1 charge to create an eerie, spellbinding tune", "Each creature of your choice within 30 feet of you must succeed on a DC 15 Wisdom saving throw",
                           "have the Frightened condition for 1 minute"]),
    "rod_of_rulership": (use(save("wis", 15, on_fail=("charmed",)), many=True, duration="8 horas; uma vez até o amanhecer",
                             area={"shape": "emanation", "radius": 120}),
                         ["each creature of your choice that you can see within 120 feet", "DC 15 Wisdom saving throw or have the Charmed condition for 8 hours"]),
    "javelin_of_lightning": (use(save("dex", 13, dmg("4d6", "lightning"), half=True), many=True, area={"shape": "line", "length": 120, "width": 5}),
                             ["This bolt forms a 5-foot-wide Line between you and the target", "DC 13 Dexterity saving throw, taking 4d6 Lightning damage on a failed save or half as much damage on a successful one"]),
}


# Venenos (nota 0127): os de ferimento cobrem uma arma (ou munição) que cause dano perfurante ou cortante, e a salvaguarda
# entra no primeiro acerto, uma vez; os de contato, ingestão e inalação são usados no alvo (inalação: um cubo de 5 ft).
# As durações longas, as salvaguardas repetidas e o efeito à meia-noite ficam com o mestre, pelo texto.
INJURY_WEAPON = {"damageTypes": ["piercing", "slashing"], "ranged": True}
CUBE_5 = {"shape": "cube", "size": 5, "origin": "point"}


def coat(rider, duration=None):
    """O veneno na arma: um `attack_rider` da arma, entregue uma vez (`consumed`)."""
    return use({"kind": "buff", "effects": [{"type": "attack_rider", "mode": "auto", "scope": "weapon", "consumed": True, **rider}], "weapon": INJURY_WEAPON},
               duration=duration)


def injury(id_, name, dc, damage=None, conditions=(), fail_note=None):
    save_ = {"ability": "con", "dc": dc, **({"conditions": list(conditions)} if conditions else {})}
    if damage:
        save_["damage"] = {"dice": damage, "type": "poison"}
        save_["onSuccess"] = "half"
    if fail_note:
        save_["failNote"] = fail_note
    return coat({"id": id_, "name": name, "dice": "0", "onHitSave": save_}, duration="Até o acerto ou ser lavado")


POISON_USE = {
    "basic_poison": (coat({"id": "basic_poison", "name": "Basic Poison", "dice": "1d4", "damageType": "poison"}, duration="1 minuto ou até o dano"),
                     ["coat one weapon or up to three pieces of ammunition", "takes an extra 1d4 Poison damage"]),
    "assassins_blood": (use(save("con", 10, dmg("1d12", "poison"), on_fail=("poisoned",), half=True), duration="Envenenado por 24 horas"),
                        ["DC 10 Constitution saving throw", "takes 6 (1d12) Poison damage and has the Poisoned condition for 24 hours",
                         "takes half as much damage only"]),
    "burnt_othur_fumes": (use(save("con", 13, dmg("3d6", "poison")), many=True, area=CUBE_5,
                              duration="Repete a salvaguarda no início de cada turno: 1d6 a cada falha; termina com três sucessos (o mestre conduz)"),
                          ["DC 13 Constitution saving throw or take 10 (3d6) Poison damage", "repeat the save at the start of each of its turns"]),
    "crawler_mucus": (use(save("con", 13, on_fail=("poisoned", "paralyzed")), duration="1 minuto; repete a salvaguarda no fim de cada turno (o mestre tira)"),
                      ["DC 13 Constitution saving throw or have the Poisoned condition for 1 minute", "also has the Paralyzed condition while Poisoned"]),
    "essence_of_ether": (use(save("con", 15, on_fail=("poisoned", "unconscious")), many=True, area=CUBE_5,
                             duration="8 horas; acorda com dano ou sacudido (o mestre tira)"),
                         ["DC 15 Constitution saving throw or have the Poisoned condition for 8 hours", "also has the Unconscious condition while Poisoned"]),
    "malice": (use(save("con", 15, on_fail=("poisoned", "blinded")), many=True, area=CUBE_5, duration="1 hora"),
               ["DC 15 Constitution saving throw or have the Poisoned condition for 1 hour", "also has the Blinded condition while Poisoned"]),
    "oil_of_taggit": (use(save("con", 13, on_fail=("poisoned", "unconscious")), duration="24 horas; acorda com dano (o mestre tira)"),
                      ["DC 13 Constitution saving throw or have the Poisoned condition for 24 hours", "also has the Unconscious condition while Poisoned"]),
    "pale_tincture": (use(save("con", 16, dmg("1d6", "poison"), on_fail=("poisoned",)),
                          duration="Repete a salvaguarda a cada 24 horas (1d6 na falha); sete sucessos encerram (o mestre conduz)"),
                      ["DC 16 Constitution saving throw or take 3 (1d6) Poison damage and have the Poisoned condition"]),
    "purple_worm_poison": (injury("purple_worm_poison", "Purple Worm Poison", 21, "10d6"),
                           ["DC 21 Constitution saving throw, taking 35 (10d6) Poison damage on a failed save or half as much damage"]),
    "serpent_venom": (injury("serpent_venom", "Serpent Venom", 11, "3d6"),
                      ["DC 11 Constitution saving throw, taking 10 (3d6) Poison damage on a failed save or half as much damage"]),
    "spiders_sting": (injury("spiders_sting", "Spider's Sting", 13, conditions=("poisoned",),
                             fail_note="Por 1 hora; falhando por 5 ou mais, também Inconsciente enquanto Envenenado (acorda com dano ou sacudido)"),
                      ["DC 13 Constitution saving throw or have the Poisoned condition for 1 hour", "fails the save by 5 or more"]),
    "torpor": (use(save("con", 15, on_fail=("poisoned",)), duration="4d6 horas; o deslocamento cai pela metade enquanto Envenenado (o mestre aplica)"),
               ["DC 15 Constitution saving throw or have the Poisoned condition for 4d6 hours", "Speed is halved"]),
    "truth_serum": (use(save("con", 11, on_fail=("poisoned",)), duration="1 hora; não consegue mentir de propósito"),
                    ["DC 11 Constitution saving throw or have the Poisoned condition for 1 hour", "can't knowingly communicate a lie"]),
    "wyvern_poison": (injury("wyvern_poison", "Wyvern Poison", 14, "7d6"),
                      ["DC 14 Constitution saving throw, taking 24 (7d6) Poison damage on a failed save or half as much damage"]),
}

# O Basic Poison está na tabela de equipamento (pp. 93-100), não entre os venenos de exemplo.
GEAR_USE["basic_poison"] = POISON_USE.pop("basic_poison")


def check(who, quotes, description, problems):
    flat = " ".join(description.split())
    for quote in quotes:
        if quote not in flat:
            problems.append(f"{who}: uso curado sem o texto de apoio '{quote}'")


def put(item, curated, problems):
    """Põe o uso no item e nas variantes; devolve as chaves usadas."""
    seen = set()
    for holder, key in [(item, item["id"])] + [(v, (item["id"], v["id"])) for v in item.get("variants", [])]:
        if key in curated:
            seen.add(key)
            holder["use"], quotes = curated[key]
            check(str(key), quotes, item["description"], problems)
    return seen
