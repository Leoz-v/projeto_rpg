"""Áreas de efeito (nota 0098): a forma e o tamanho lidos do texto do SRD 5.2.1.

`parse_area(texto)` devolve o primeiro padrão de área do texto, no formato do
`AreaSchema` do motor, ou `None`. Usado pelos importadores de magias e de
monstros; as magias em que o tamanho é de um objeto ("no larger than a 10-foot
Cube") ficam de fora por id, em `import_spells.py`.
"""
import re

_PATTERNS = [
    (r"(\d+)-foot-radius,? (\d+)-foot[- ](?:high|tall) Cylinder", lambda m: {"shape": "cylinder", "radius": int(m[1]), "height": int(m[2])}),
    (r"(\d+)-foot-(?:high|tall),? (\d+)-foot-radius Cylinder", lambda m: {"shape": "cylinder", "radius": int(m[2]), "height": int(m[1])}),
    (r"Cylinder that is (\d+) feet tall with a (\d+)-foot radius", lambda m: {"shape": "cylinder", "radius": int(m[2]), "height": int(m[1])}),
    (r"(\d+)-foot-radius (?:Sphere|circle)", lambda m: {"shape": "sphere", "radius": int(m[1])}),
    (r"spreading to a radius of (\d+) feet", lambda m: {"shape": "sphere", "radius": int(m[1])}),
    # Um quadrado no chão (Entangle, Grease, Black Tentacles): o Cubo visto de cima.
    (r"(\d+)-foot square (?:on ground|within range|centered)", lambda m: {"shape": "cube", "size": int(m[1]), "origin": "point"}),
    (r"(\d+)-foot Cone", lambda m: {"shape": "cone", "length": int(m[1])}),
    (r"(\d+)-foot Emanation", lambda m: {"shape": "emanation", "radius": int(m[1])}),
    (r"Line (?:of [\w ]+? )?(\d+) feet long and (\d+) feet wide", lambda m: {"shape": "line", "length": int(m[1]), "width": int(m[2])}),
    (r"(\d+)-foot-long, (\d+)-foot-wide Line", lambda m: {"shape": "line", "length": int(m[1]), "width": int(m[2])}),
    (r"(\d+)-foot-wide, (\d+)-foot-long Line", lambda m: {"shape": "line", "length": int(m[2]), "width": int(m[1])}),
    (r"(\d+)-foot Cube( originating from (?:you|the [\w -]+))?", lambda m: {"shape": "cube", "size": int(m[1]), "origin": "self" if m[2] else "point"}),
]


def normalize(text):
    """Junta as quebras do PDF: `10foot`, `footwide`, `foothigh`."""
    text = " ".join(text.split())
    text = re.sub(r"(\d+)foot\b", r"\1-foot", text)
    return re.sub(r"foot(wide|high|tall|long)\b", r"foot-\1", text)


def parse_area(text):
    flat = normalize(text)
    best = None
    for pattern, build in _PATTERNS:
        m = re.search(pattern, flat)
        if m and (best is None or m.start() < best[0]):
            best = (m.start(), build(m))
    return best[1] if best else None
