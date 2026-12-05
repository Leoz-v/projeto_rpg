"""Importa as regras de fabricação do SRD 5.2.1 para JSON (nota 0135).

Requisitos: Python 3.10+ e `pdftotext` (poppler) no PATH. Lê os `tools.json`, `weapons.json`,
`armor.json` e `gear.json` já gerados.

Uso (a partir da raiz do repositório):
    python packages/rules-engine/srd-source/tools/import_crafting.py [pdf] [saida.json]

Sem argumentos, lê `srd-source/SRD_CC_v5.2.1.pdf` e grava `src/srd/data/crafting.json`.

Do PDF vêm as tabelas "Spell Scroll Costs" (p. 103) e "Magic Item Crafting Time and Cost" e "Magic Item
Tools" (p. 207), e o texto das quatro seções (itens comuns, Potions of Healing, Spell Scrolls e itens
mágicos). O que cada ferramenta faz vem do `tools.json` ("Craft"): cada nome vira o id do item, e as
regras por categoria ("Any Melee weapon (except ...)") viram a lista dos itens que cabem nelas.
"""

import json
import re
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
DATA = HERE.parent.parent / "src" / "srd" / "data"
PDF = sys.argv[1] if len(sys.argv) > 1 else str(HERE.parent / "SRD_CC_v5.2.1.pdf")
OUT = sys.argv[2] if len(sys.argv) > 2 else str(DATA / "crafting.json")


def text(first, last):
    args = ["pdftotext", "-q", "-raw", "-enc", "UTF-8", "-f", str(first), "-l", str(last), PDF, "-"]
    out = subprocess.run(args, capture_output=True, check=True).stdout.decode("utf-8")
    out = out.replace("\f", "\n").replace("’", "'").replace("‘", "'").replace("“", '"').replace("”", '"').replace("–", "-").replace("—", " - ")
    lines = [re.sub(r" {2,}", " ", l.strip()) for l in out.split("\n")]
    return [l for l in lines if l and not re.fullmatch(r"\d+|System Reference Document 5\.2(\.1)?", l)]


def flat(lines):
    out = ""
    for s in lines:
        if out.endswith("-") and s[:1].islower():
            out = out[:-1] + s
        else:
            out = (out + " " + s).strip()
    return out


def section(lines, start, end):
    i = lines.index(start)
    j = lines.index(end, i + 1)
    return lines[i + 1:j]


def load(name):
    with open(DATA / f"{name}.json", encoding="utf-8") as fh:
        return json.load(fh)


problems = []

# --- p. 103: itens comuns, Potions of Healing e Spell Scrolls.
P103 = text(103, 103)
NONMAGICAL = flat(section(P103, "Crafting Nonmagical Items", "Brewing Potions of Healing"))
POTIONS = flat(section(P103, "Brewing Potions of Healing", "Scribing Spell Scrolls"))
scroll_lines = P103[P103.index("Scribing Spell Scrolls") + 1:]
SCROLL_ROW = re.compile(r"^(Cantrip|\d) (\d+) days? ([\d,]+) GP$")
scroll_costs = []
scroll_text = []
for line in scroll_lines:
    m = SCROLL_ROW.match(line)
    if m:
        level = 0 if m.group(1) == "Cantrip" else int(m.group(1))
        scroll_costs.append({"level": level, "days": int(m.group(2)), "costGp": int(m.group(3).replace(",", ""))})
    elif line not in ("Spell Scroll Costs", "Spell Level Time Cost"):
        scroll_text.append(line)
SCROLLS = flat(scroll_text)
if [r["level"] for r in scroll_costs] != list(range(10)):
    problems.append(f"a tabela de pergaminhos não tem os 10 círculos: {[r['level'] for r in scroll_costs]}")
for quote in (
    "you need raw materials worth half its purchase cost (round down)",
    "divide its purchase cost in GP by 10 (round a fraction up to a day)",
    "Divide the time needed to create an item by the number of characters working on it. Normally, only one other character can assist you, but the GM might allow more assistants.",
    "You must use the required tool to make an item and have proficiency with that tool. Anyone who helps you must also have proficiency with it.",
):
    if quote not in NONMAGICAL:
        problems.append(f"citação dos itens comuns não encontrada: {quote[:50]}")
if "proficiency with the Herbalism Kit can create a Potion of Healing. Doing so requires using that kit and 25 GP of raw material over the course of 1 day" not in POTIONS:
    problems.append("a regra da Potion of Healing não bate (Herbalism Kit, 25 GP, 1 dia)")
for quote in ("you must have proficiency in the Arcana skill or with Calligrapher's Supplies and have the spell prepared on each day of the inscription", "The scroll's spell uses your spell save DC and spell attack bonus."):
    if quote not in SCROLLS:
        problems.append(f"citação dos pergaminhos não encontrada: {quote[:50]}")

# --- pp. 206-207: itens mágicos.
P206 = text(206, 207)
start = P206.index("Crafting Magic Items")
magic_lines = P206[start + 1:P206.index("Sentient Magic Items")]
RARITY_ROW = re.compile(r"^(Common|Uncommon|Rare|Very Rare|Legendary) (\d+) days ([\d,]+) GP$")
magic_costs = []
magic_text = []
in_tools = False
for line in magic_lines:
    m = RARITY_ROW.match(line)
    if m:
        magic_costs.append({"rarity": m.group(1).lower().replace(" ", "_"), "days": int(m.group(2)), "costGp": int(m.group(3).replace(",", ""))})
        continue
    if line == "Magic Item Tools":
        in_tools = True
        continue
    if line == "Spells":
        in_tools = False
    if in_tools or line in ("Magic Item Crafting Time and Cost", "Item Rarity Time* Cost*"):
        continue
    magic_text.append(line)
MAGIC = flat(magic_text)
if [r["rarity"] for r in magic_costs] != ["common", "uncommon", "rare", "very_rare", "legendary"]:
    problems.append(f"a tabela de itens mágicos não tem as 5 raridades: {magic_costs}")
for quote in (
    "To craft a magic item, you and any assistants must have proficiency in the Arcana skill.",
    "you must have all those spells prepared every day you spend crafting the item.",
    "In a city, there is a 75 percent chance that the materials are available, and in any other settlement, that chance is 25 percent. If materials aren't available, you must wait at least 7 days before checking on the availability again.",
    "you must also pay that entire cost or craft that item",
    "*The time and cost are halved for a consumable item other than a Spell Scroll",
):
    if quote not in MAGIC:
        problems.append(f"citação dos itens mágicos não encontrada: {quote[:50]}")
TOOLS_TEXT = flat(section(P206, "Magic Item Tools", "Spells"))
# A ferramenta de cada categoria (curada, com a linha da tabela conferida). `base`: a do item em que se baseia.
MAGIC_TOOLS = {
    "armor": ({"base": True}, "Armor Leatherworker's Tools, Smith's Tools, or Weaver's Tools depending on the kind of armor"),
    "potion": ({"tools": ["alchemists_supplies", "herbalism_kit"]}, "Potion Alchemist's Supplies or Herbalism Kit"),
    "ring": ({"tools": ["jewelers_tools"]}, "Ring Jeweler's Tools"),
    "rod": ({"tools": ["woodcarvers_tools"]}, "Rod Woodcarver's Tools"),
    "scroll": ({"tools": ["calligraphers_supplies"]}, "Scroll Calligrapher's Supplies"),
    "staff": ({"tools": ["woodcarvers_tools"]}, "Staff Woodcarver's Tools"),
    "wand": ({"tools": ["woodcarvers_tools"]}, "Wand Woodcarver's Tools"),
    "weapon": ({"base": True}, "Weapon Leatherworker's Tools, Smith's Tools, or Woodcarver's Tools depending on the kind of weapon"),
    "wondrous": ({"tools": ["tinkers_tools"], "base": True}, "Wondrous Item Tinker's Tools or the tool required to make the nonmagical item on which the magic item is based"),
}
magic_tools = {}
for category, (rule, quote) in MAGIC_TOOLS.items():
    if quote not in TOOLS_TEXT:
        problems.append(f"linha da tabela de ferramentas não encontrada: {category}")
    magic_tools[category] = {"tools": rule.get("tools", []), **({"base": True} if rule.get("base") else {})}

# --- O que cada ferramenta faz (tools.json), resolvido para os ids dos itens.
tools = load("tools")
weapons = load("weapons")
armor = load("armor")
gear = load("gear")
by_name = {x["name"].lower(): x["id"] for x in [*weapons, *armor, *gear]}
FAMILIES = {"arcane focus": "arcane_focus_", "holy symbol": "holy_symbol_", "druidic focus": "druidic_focus_"}
# Os que têm regra própria de fabricação.
SPECIAL = {"spell scroll", "potion of healing"}


def resolve(name):
    low = name.lower()
    if low in SPECIAL:
        return []
    m = re.fullmatch(r"any melee weapon \(except (.+)\)", low)
    if m:
        skip = {s.strip() for s in re.split(r",\s*(?:and\s+)?|\s+and\s+", m.group(1))}
        return [w["id"] for w in weapons if w["attackKind"] == "melee" and w["name"].lower() not in skip]
    m = re.fullmatch(r"ranged weapons \(except (.+)\)", low)
    if m:
        skip = {s.strip() for s in re.split(r",\s*(?:and\s+)?|\s+and\s+", m.group(1))}
        return [w["id"] for w in weapons if w["attackKind"] == "ranged" and w["name"].lower() not in skip]
    m = re.fullmatch(r"(light|medium|heavy) armor(?: \(except (.+)\))?", low)
    if m:
        skip = {m.group(2)} if m.group(2) else set()
        return [a["id"] for a in armor if a.get("category") == m.group(1) and a["name"].split(" ")[0].lower() not in skip]
    if low in FAMILIES:
        return [x["id"] for x in gear if x["id"].startswith(FAMILIES[low])]
    if low in by_name:
        return [by_name[low]]
    problems.append(f"item da ferramenta não encontrado: {name}")
    return []


craftable = {}
for tool in tools:
    for name in tool.get("craft", []):
        for item_id in resolve(name):
            craftable.setdefault(item_id, []).append(tool["id"])
nonmagical = [{"itemId": item_id, "tools": sorted(set(ts))} for item_id, ts in sorted(craftable.items())]
# Conferências: os exemplos do texto e as regras por categoria.
ids = {e["itemId"]: e["tools"] for e in nonmagical}
for item_id, tool_id in (("plate_armor", "smiths_tools"), ("heavy_crossbow", "woodcarvers_tools"), ("longsword", "smiths_tools"), ("club", "carpenters_tools"), ("chain_shirt", "smiths_tools"), ("arrows", "woodcarvers_tools")):
    if tool_id not in ids.get(item_id, []):
        problems.append(f"{item_id} deveria sair de {tool_id}")
for item_id in ("hide_armor", "whip", "pistol", "musket", "sling"):
    if "smiths_tools" in ids.get(item_id, []) or "woodcarvers_tools" in ids.get(item_id, []):
        problems.append(f"{item_id} está nas exceções da ferramenta")

data = {
    "nonmagical": nonmagical,
    "potionOfHealing": {"toolId": "herbalism_kit", "days": 1, "costGp": 25},
    "scrollCosts": scroll_costs,
    "magicItemCosts": magic_costs,
    "magicItemTools": magic_tools,
    "description": {"nonmagical": NONMAGICAL, "potions": POTIONS, "scrolls": SCROLLS, "magic": MAGIC},
}
with open(OUT, "w", encoding="utf-8", newline="\n") as fh:
    json.dump(data, fh, indent=2, ensure_ascii=False)
    fh.write("\n")
print("itens comuns:", len(nonmagical), "pergaminhos:", len(scroll_costs), "raridades:", len(magic_costs))
print("problemas:", len(problems))
for p in problems:
    print(" -", p)
sys.exit(1 if problems else 0)
