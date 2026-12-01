# 0106 — As reações e o resto dos ataques

## Contexto

O 12b3 fecha o grupo "ataques no turno" (notas 0104 e 0105). Ele cobre as reações (Retaliation, Storm's Thunder, Slow Fall, Multiattack Defense) e o que sobrou: a cura do Lifedrinker, Horde Breaker, Superior Hunter's Prey, Overcome Defenses, Tactical Mind, os usos do Monk's Focus e o Heightened Focus, Smite of Protection.

Escolhas do usuário, em 01/12/2026:
- **Retaliation e Storm's Thunder:** um botão no dano recebido, como o Stone's Endurance. O Host sabe quem causou o dano e confere a distância.
- **Lifedrinker:** um botão depois do acerto para gastar o Dado de Vida.
- **Horde Breaker e Superior Hunter's Prey:** um botão no ataque, com a escolha do segundo alvo. O Host confere a distância e o "uma vez por turno".
- **Multiattack Defense:** automática no combate.

## Decisão

- **`damage_reaction`** (docs/effects-spec.md 3.38):
  - `reduce` fica opcional e ganha `flat` (Slow Fall: 5 por nível, só no dano de concussão, com a nota "só de queda");
  - ganha `strikeBack`, o revide em quem causou o dano (o atacante do `attack_roll`), a até `within` ft:
    - `damage` rola o dano nele, como proposta (Storm's Thunder);
    - `attack` faz um ataque corpo a corpo com a arma escolhida, que não conta na ação Attack (Retaliation). O ataque roda depois da reação, com a Reação já gasta.
- **Uso no acerto** (`onHit`):
  - `miss`: vale também num ataque que errou;
  - `markedBy`: só se o alvo tem a sua marca;
  - `secondTarget`: outra criatura a até `within` ft do alvo do ataque.
- **Partes novas:**
  - `hit_die`: o maior Dado de Vida disponível, mais CON, no mínimo 1;
  - `weapon_attack`: o ataque com a mesma arma. Roda depois do uso, para o "uma vez por turno" e o ataque não se sobrescreverem;
  - `mark_damage`: o dado da marca no segundo alvo, já com o Foe Slayer.
- **Efeitos novos** (3.55 e 3.56):
  - `hit_defense`: o acerto cria o efeito `defended` no combate, até o fim do turno da vez. Ele dá Desvantagem a quem acertou nos ataques seguintes contra o personagem e não se gasta;
  - `ignore_resistance`: os ataques do personagem tiram a Resistência do alvo a esses tipos, com nota.
- **Dados:**
  - Tactical Mind é um uso próprio (o Second Wind, 1d10, não gasto se ainda falhar);
  - Patient Defense e Step of the Wind viram características que gastam Focus. O Heightened Focus as substitui: três golpes, PV temporários de dois dados de Artes Marciais;
  - Smite of Protection é uma nota no Divine Smite.
- **Protocolo** (`PROTOCOL_VERSION = 67`):
  - `instanceId` no `damage.react`;
  - o efeito `defended`.

## Alternativas descartadas

- **Lembretes no dano recebido:** o usuário escolheu o botão. O Host já tinha a proposta e o atacante.
- **Marcar o Dado de Vida do Lifedrinker antes de rolar:** decidir depois do acerto é como a regra diz e evita gastar à toa.
- **Overwhelming Strike agora:** o dano é o valor do atributo que o talento aumentou, uma escolha da construção que o efeito não lê. Fica no backlog.
- **A imunidade do Mindless Rage:** um segundo estado no uso da Rage substituiria o primeiro. Fica no backlog até o estado aceitar efeitos de outra fonte.

## Limites conhecidos

- **Revide (Retaliation, Storm's Thunder):**
  - só no dano de um ataque. Dano de salvaguarda, aura ou traço não tem o atacante no registro;
  - sem os tokens no mapa, a distância fica com a mesa, por nota.
- **Slow Fall:** o Host não sabe o que é queda. Vale em qualquer dano de concussão, e a nota pede para conferir.
- **Horde Breaker:**
  - o "no alcance da arma" e o "que você não atacou neste turno" ficam como nota;
  - o segundo ataque não leva o dano extra marcado.
- **Multiattack Defense:** só os ataques com arma e de monstro criam o efeito. O acerto de uma magia de ataque, não.
- **Overcome Defenses:** só nos ataques com arma. O dano de magia continua com a Resistência.
