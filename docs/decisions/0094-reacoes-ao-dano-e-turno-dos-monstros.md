# 0094 — Reações ao dano e turno dos monstros

## Contexto

Segundo PR da frente de monstros da Fase 10 (nota 0092): os traços que reagem ao dano sofrido (Acid, Fire e Lightning Absorption, Undead Fortitude, Aversion to Fire, Freeze, Corrosive Form, Swarm) e os do início do turno (Regeneration, Berserk, Barbed Hide), 11 traços em 24 blocos.

Escolha do usuário: o Undead Fortitude é automático. Ao cair a 0 PV, o Host rola a salvaguarda de CON contra CD 5 + o dano, fora do dano Radiante e do Acerto Crítico.

## Decisão

- **Seis efeitos novos, só de monstro** (`docs/effects-spec.md`, 3.41 a 3.46): `damage_absorption`, `zero_hp_save`, `on_damage`, `no_healing`, `contact_damage` e `turn_start_roll`. O `turn_start_heal` ganha `fromZero` (o Troll regenera a 0 PV) e `suppressedBy` (o Ácido e o Fogo param a regeneração no turno seguinte). As regras ficam no motor (`engine/monster-reactions.ts`); o Host rola, aplica e registra (`session/monster-damage.ts`).
- **A absorção usa o dano antes das defesas:** os golems são imunes ao tipo que absorvem, então o dano da proposta é 0. As partes da proposta passam a guardar `incoming`. Um dano zerado que o alvo absorve ainda vira proposta (`worthProposing`), para o mestre aplicar a cura.
- **Undead Fortitude:** só no dano aplicado pela proposta, quando o Host sabe os tipos e se foi crítico. A salvaguarda vai ao chat com `failure.zeroHp`. Uma reação que vire o resultado (Cutting Words, Improve Fate; nota 0091) derruba o monstro a 0 PV ou o devolve a 1 PV, se os PV não mudaram desde então.
- **Efeitos até o fim do próximo turno** (Aversion to Fire, Freeze, a Regeneration suspensa) entram no token como os de magia (`spellEffects`), com a duração do combate. Fora do combate, ficam com o mestre, com nota. O `on_damage` aceita só `flat_bonus`, `advantage`, `disadvantage` e `reminder`: a união com todos os efeitos, repetida dentro de um efeito, passava do tamanho que o compilador escreve nas declarações do protocolo (TS7056).
- **Dano de contato numa entrada nova, `trait_damage`:** o Corrosive Form em quem acerta corpo a corpo e o Barbed Hide no início do turno. O dano é rolado uma vez; cada alvo, depois das defesas, vira proposta ao mestre.
- **Quem agarra fica na condição:** as condições postas por uma ação de monstro guardam `by` (o token). O Barbed Hide acha por ela quem o diabo agarra e quem o agarra. Sem `by` (o Agarrado posto à mão), lembrete.
- **Berserk:** o estado é um efeito no token, com o lembrete do que o golem faz. O Host não rola de novo com ele ativo, e o estado sai no início do turno em que o golem não está mais Sangrando.
- **Swarm:** barra as curas que o Host aplica (magias, características, itens, absorção, regeneração). O `hp.change` do mestre continua valendo, como override.

## Alternativas descartadas

- **Undead Fortitude como lembrete ou pergunta ao mestre:** o usuário escolheu o automático. A regra é objetiva, e o Host já sabe o tipo do dano e o crítico pela proposta.
- **A absorção sem `incoming`, pela Imunidade do bloco:** só funciona para quem é imune. O Shambling Mound é imune, mas um bloco caseiro que absorva sem imunidade receberia o dano e a cura juntos.
- **`on_damage` com qualquer efeito:** custaria anotar o `EffectSchema` inteiro, e um alias de `z.infer` não leva o nome à declaração. Os traços do SRD só precisam de Desvantagem e lembrete.
- **Barbed Hide como lembrete sempre:** o `by` é barato e também servirá às reações e ao escape do Agarrado.

## Limites conhecidos

- O deslocamento do Freeze e a arma corroída do Corrosive Form são lembretes: o Host não controla o deslocamento nem o estado das armas.
- O ataque de monstro "corpo a corpo ou à distância" não sabe qual foi: o dano do Corrosive Form vira lembrete.
- O criador do Flesh Golem que acalma o Berserk fica com o mestre (encerra o efeito no token).
- O `hp.change` do mestre não rola o Undead Fortitude nem a absorção: não tem tipo de dano.
- O Cutting Words que corta o dano de uma proposta até 0 a tira, e a absorção não acontece.
