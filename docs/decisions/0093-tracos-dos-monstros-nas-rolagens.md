# 0093 — Traços dos monstros nas rolagens

## Contexto

Primeiro PR da frente de monstros da Fase 10 (nota 0092): as regras do d20 dos traços (Pack Tactics, Blood Frenzy, Bloodied Frenzy, Bloodied Fury, Blurred Form, Greater Magic Resistance, Reflective Carapace).

Na leitura do código apareceu uma lacuna maior: os efeitos declarados nos traços do bloco não chegavam às rolagens do Host. As rolagens do monstro olhavam só os efeitos de magia do token (`spellEffects`, nota 0062). A Magic Resistance de 27 criaturas, o sucesso automático da Greater Magic Resistance e as sensibilidades à luz existiam nos dados, mas não valiam.

Escolha do usuário: o Pack Tactics é decidido pelo mapa.

## Decisão

- **Os traços entram nas rolagens:** ataque, salvaguarda e iniciativa do monstro somam `advantage`, `disadvantage` e `d20_rule` dos traços (`creatureTraitRoll`), e os ataques contra ele, o `attacks_against` deles. Diferente dos efeitos de magia, eles têm `when`, avaliado com o estado do monstro e a rolagem; o desconhecido, ou com `note`, vira lembrete.
- **Predicados novos** (`docs/effects-spec.md`, seção 2): `bloodied` (o próprio monstro Sangrando), `targetInjured` (o alvo já perdeu PV), `allyNearTarget` (um aliado de quem ataca, sem estar Incapacitado, a até 5 ft do alvo) e `attackRange` (corpo a corpo ou à distância, também na magia).
- **Aliado é o mesmo lado da mesa:** personagens e tokens com dono são o lado dos jogadores; o resto, o do mestre. O Pack Tactics do lobo conta outro lobo, não o goblin da Ana ao lado do alvo.
- **`attacks_against` com `mode: "miss"`:** o ataque erra sozinho, mesmo com 20 natural (`autoMiss` no `resolveAttack`), com "Erra sozinho" no chat. A Greater Magic Resistance usa `{ "attackKind": "spell" }`; o Reflective Carapace, os ataques de magia à distância, com o 1d6 da magia que volta como lembrete.
- **Avaliador de predicados num módulo próprio** (`engine/predicates.ts`), reexportado pela ficha, para os efeitos de monstro usarem sem import circular.
- O importador de monstros aceita mais de uma redação do mesmo traço (o Bloodied Fury do javali é só corpo a corpo num bloco e todo ataque no outro).

## Alternativas descartadas

- **Pack Tactics como lembrete:** o mapa já tem as posições, e a regra é objetiva; o lembrete fica só quando o Host não sabe (atacante fora do mapa).
- **Avaliar os traços só onde a magia já entrava** (sem `when`): perderia a Magic Resistance, que é justamente condicional (contra magia).

## Limites conhecidos

- O Magic Missile contra o Tarrasque fica como parcial do backlog (`#magic_missile`).
- Ataques de monstro "corpo a corpo ou à distância" não sabem qual foi: os predicados de alcance viram lembrete.
- O `minimum_total` pelo valor de um atributo, num monstro, fica com o mestre (nenhum bloco do SRD usa).
- Testes de atributo do monstro não são rolados pelo Host; as Desvantagens nos testes (Sunlight Sensitivity) continuam só nos dados.
