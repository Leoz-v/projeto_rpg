# 0098 — Áreas de efeito nos dados

## Contexto

Primeiro PR da frente de áreas da Fase 10 (nota 0092). As magias e os sopros não guardavam a forma da área (esfera, cone, linha…), e o mestre marcava os alvos à mão.

Escolhas do usuário para a frente:
- o gabarito é compartilhado no mapa de todos;
- a criatura está na área se qualquer célula do espaço dela está;
- as auras do início do turno são automáticas;
- só o mapa 2D por agora.

Este PR traz só os dados e a geometria. O gabarito na tela e a proposta de alvos vêm no 11b.

## Decisão

- **`AreaSchema`** (`schemas/area.ts`):
  - `sphere` e `cylinder` (raio, altura), centrados num ponto;
  - `cone` (comprimento), a partir de quem conjura;
  - `line` (comprimento, largura), a partir de quem conjura;
  - `cube` (lado), num ponto ou a partir de quem conjura (Thunderwave);
  - `emanation` (raio), em volta de quem a emite;
  - `count`, quando há várias áreas (as quatro esferas do Meteor Swarm, os dez cubos do Fire Storm).
- **Onde a área entra:** em `Spell.area` e na ação de salvaguarda do monstro (`area`). O leitor `srd-source/tools/areas.py` acha o primeiro padrão de área no texto:
  - nas magias, a descrição;
  - nos monstros, a oração do alvo ("each creature in a 60-foot Cone").
  As magias em que o tamanho é de um objeto ou de uma ilusão ("no larger than a 10-foot Cube") ficam de fora por id. Resultado: 65 magias e 97 ações de monstro.
- **Geometria em `rules-engine/areas`** (sem dependências, para o mapa também usar):
  - Um gabarito posicionado (`placeArea`) é um círculo, um cone, uma linha, um quadrado alinhado ao grid ou uma emanação em volta do espaço.
  - Uma célula está na área se o centro dela está dentro da forma (`cellInArea`), e a criatura, se qualquer célula do espaço dela está (`footprintInArea`).
  - O Cone tem a largura igual à distância da origem (meia abertura de atan(1/2)). O Cone e a Linha começam na borda do espaço de quem conjura. A Emanação não inclui o próprio espaço.

## Alternativas descartadas

- **Medir as áreas pela regra de distância do grid** (diagonal = 5 ft, como `distanceFeet`): a Fireball viraria um quadrado de 40 ft, diferente do círculo que todos veem no gabarito. A forma desenhada é a referência; a distância entre criaturas (alcance, auras "a até 10 ft") continua pela regra do grid.
- **Centro do token** para estar na área: o usuário escolheu qualquer célula, que não deixa de fora as criaturas grandes na borda.
- **Ler a área de todo "Cube" e "Sphere" do texto:** pegaria tamanhos de objetos e ilusões. A lista de exclusão por id é curta e explícita.

## Limites conhecidos

- As paredes (Wall of Fire, Wall of Ice) e as áreas à escolha (Control Water, Guards and Wards) não têm gabarito.
- As ações de texto dos monstros com área (Paralyzing Breath, as auras) entram no 11c.
- A altura do Cilindro é só dado: o mapa 2D não a usa.
