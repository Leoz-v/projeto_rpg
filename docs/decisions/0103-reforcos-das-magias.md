# 0103 — Reforços das magias

## Contexto

Primeiro PR da frente de características (nota 0092). Escolhas do usuário para a frente, em 01/12/2026:
- **Ordem:** 12a (dano e cura de magia, e as invocações que reforçam truques), 12b (ataques no turno), 12c (Metamagic e Pontos de Feitiçaria) e 12d (recursos convertidos e características com área).
- **Agonizing Blast, Repelling Blast e Eldritch Spear:** uma escolha pendente, ao pegar a invocação, de um truque de bruxo conhecido que cause dano. O reforço vale só para esse truque.

Antes, Potent Cantrip, Empowered Evocation, Disciple of Life, Blessed Healer, Supreme Healing e o Potent Spellcasting do clérigo e do druida eram só texto. A opção Potent Spellcasting não concedia nada.

## Decisão

- **Efeito novo `spell_boost`** (docs/effects-spec.md 3.48), com duas partes:
  - um filtro da magia: `spellId`, `classId` (truque ou magia daquela classe na ficha), `school`, `cantrip` e `slot`;
  - um bônus: `damage` (o modificador; `once` numa rolagem só), `half_on_miss`, `healing`, `max_healing`, `self_heal`, `temp_hp`, `range` ou `note`.
- **O motor aplica ao conjurar** (`applySpellBoosts`), sobre as partes já resolvidas, e cada reforço deixa uma nota no `spell_cast`. As partes no chat já saem reforçadas, então o `spell.effect` não muda. A ficha calcula o modificador e o alcance (`spellBoosts`).
- **O que é escolha de quem conjura vira parte de cura a mais:**
  - Blessed Healer: os PV de quem conjura, se curou outra criatura;
  - Improved Blessed Strikes: os PV temporários para você ou outra criatura a até 60 ft.
  
  Quem conjura aplica essas partes pelo botão de sempre.
- **Empowered Evocation numa magia de vários raios** soma só no primeiro (`bonusOnce` nas partes `attack` e `damage`, `PROTOCOL_VERSION = 64`).
- **Escolha nova `known_spell`:** uma magia que o personagem já conhece pela classe, com `requires: "damage"` ou `"attack"`. Gera o `spell_boost` com a magia escolhida. Repetir a invocação pede outra magia. O id da escolha leva o da lista de invocações (`invocations_2_agonizing_blast_spell`), porque as listas se repetem por nível.
- **Remanejado na triagem:**
  - o Pacto da Lâmina, Thirsting Blade, Devouring Blade e a cura do Lifedrinker foram para o 12b (ataques);
  - o Overchannel foi para o 12c (escolha ao conjurar, como a Metamagic);
  - Magical Cunning, Eldritch Master, Preserve Life e Gift of the Protectors foram para o 12d (recursos).

## Alternativas descartadas

- **Um tipo de efeito para cada característica:** seriam sete tipos com o mesmo filtro. Um tipo com o bônus como união deixa o catálogo menor.
- **Aplicar na hora de rolar** (no `spell.effect`): o Host recalcularia a ficha de quem conjurou a cada parte. Ao conjurar, as partes ficam no chat como foram conjuradas, como os dados do círculo.
- **Agonizing Blast automático no Eldritch Blast:** é mais simples, mas não cobre outros truques. O usuário escolheu a escolha pendente.

## Limites conhecidos

- O empurrão do Repelling Blast e o alcance do Eldritch Spear e do Improved Elemental Fury são notas: o Host não move tokens nem confere o alcance.
- Os PV do Blessed Healer valem "se curou outra criatura", e o Improved Blessed Strikes vale "se causou dano". O Host oferece a parte, e a mesa confere.
- A Disciple of Life conta o círculo do espaço. A magia conjurada por item não ganha os reforços.
