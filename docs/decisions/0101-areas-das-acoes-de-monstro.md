# 0101 — Áreas das ações de monstro

## Contexto

Quarto PR da frente de áreas (nota 0092). Ainda sobravam traços e ações de monstro com área que eram só texto:
- as explosões ao morrer: Death Burst dos mefites e do Magmin, Death Throes do Balor;
- a salvaguarda no fim do turno do aboleth: Mucus Cloud;
- uma aura passiva: Aura of Authority do Hobgoblin Captain;
- os sopros e olhares com duas falhas: Paralyzing Breath dos dragões de prata, Petrifying Breath da Gorgon, Petrifying Gaze do Basilisk e da Medusa.

## Decisão

- **A `aura` (nota 0100) ganha dois momentos:**
  - `owner_death`: quando o dono morre, pela proposta ou pelo `hp.change` do mestre, quem está na Emanação faz a salvaguarda contra o dano, com `onSuccess` (metade).
  - `passive`: os efeitos valem nas rolagens do dono e dos aliados dele (o mesmo lado da mesa) dentro da Emanação. A Aura of Authority dá Vantagem nos ataques e nas salvaguardas, pelo mesmo caminho dos traços do bloco (nota 0093).
- **`owner_turn_end` aceita uma salvaguarda sem dano** (Mucus Cloud). A maldição fica como nota, só na falha.
- **As salvaguardas das auras vão todas de uma vez** (`rollSaves`, com o dano rolado uma vez), como as magias, e aceitam as reações dos outros.
- **Duas falhas:** a ação vira uma salvaguarda com a área (o gabarito da nota 0099 propõe os alvos) e impõe a condição da primeira falha. São o Incapacitado do Paralyzing Breath até o fim do próximo turno do alvo e o Impedido da Petrifying Breath e da Gaze. Ambos com o lembrete de repetir a salvaguarda. A segunda falha (Paralisado, Petrificado) fica com o mestre, como parte pendente no backlog.

## Alternativas descartadas

- **Contar as duas falhas no Host:** exigiria guardar, por alvo, quantas falhas houve e rolar a repetição no fim do turno. A primeira falha já é o grosso do efeito; a segunda é rara e o mestre resolve pela descrição.
- **Explodir só pela proposta:** o mestre também mata pelo `hp.change`. A explosão vale nos dois.

## Limites conhecidos

- As áreas que são cena ficam pendentes na frente de áreas: Darkness Aura, Ink Cloud, Create Whirlwind, Aberrant Ground, World-Shaking Movement, Deathly Teleport e o Roar da esfinge.
- "Se ele vê o reflexo no Cone" (Petrifying Gaze) fica com o mestre.
