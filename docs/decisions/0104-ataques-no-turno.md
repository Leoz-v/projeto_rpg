# 0104 — Ataques no turno

## Contexto

O grupo "ataques no turno" da frente de características (nota 0092) tem cerca de 40 entradas. Escolhas do usuário, em 01/12/2026:
- **Divisão em três PRs:**
  - 12b1: quantos ataques (Extra Attack, Action Surge, Pacto da Lâmina, Two-Weapon Fighting e o ataque extra da Light);
  - 12b2: o que muda um ataque;
  - 12b3: as reações e o resto.
- **Extra Attack e Action Surge:** o Host conta os ataques da ação Attack no turno, no combate, e passar do limite só avisa.
- **De onde vem o ataque:** é escolhido no próprio ataque.
  - "Ação Attack": o padrão, que conta.
  - "Ataque extra (Light)": Ação Bônus, sem o modificador positivo no dano, a menos que tenha Two-Weapon Fighting.
  - "Outro": reação ou característica, que não conta.
  
  Fora do próprio turno, nunca conta.
- **Pacto da Lâmina:** botão no inventário para vincular uma arma corpo a corpo. Vincular outra desfaz o vínculo anterior.

Antes, o Extra Attack, o Action Surge (só o recurso), o Two-Weapon Fighting, o Pacto da Lâmina, o Thirsting Blade e o Devouring Blade eram só texto.

## Decisão

- **Efeitos novos** (docs/effects-spec.md 3.49 a 3.51):
  - `extra_attack`: ataques por ação Attack, com `pactWeapon` para a arma do pacto;
  - `two_weapon_fighting`;
  - `pact_weapon`: o atributo e os tipos de dano à escolha.
- **Mudanças em efeitos que já existiam:**
  - `attack_rider` ganha `pactWeapon` (Lifedrinker);
  - `feature_use` ganha a parte `extra_action`: o Action Surge vira uma característica usável que gasta o recurso.
- **Na ficha:**
  - `attackAction`: os ataques por ação, os da arma do pacto e o Two-Weapon Fighting;
  - `pactWeapon`;
  - em cada ataque, `light` e `pact` (os tipos de dano à escolha).
  
  A arma vinculada usa o maior atributo entre o dela e o do pacto, e tem proficiência.
- **O motor tem as regras** (`attacksPerAction`, `lightAttackDamageBonus`). O Host só conta, em `combat.turnAttacks`, que vale só no turno anotado:
  - os ataques;
  - as ações;
  - se já fez o ataque extra da Light.
- **Protocolo** (`PROTOCOL_VERSION = 65`):
  - `attack.make` ganha `use` e `damageType`;
  - `inventory.update` ganha `pact`;
  - `turnAttacks` entra no combate.
  
  O inventário ganha `pact`, opcional no JSON: não precisa de migração.
- **Registro:** o `attack_roll` anota "Ação Attack: ataque N de M" e, além do limite, um lembrete para a mesa conferir.

## Alternativas descartadas

- **Bloquear o ataque além do limite:** o usuário escolheu só avisar. Há casos que a ficha não conhece (efeitos de magia, itens, o mestre).
- **Contar todo ataque no turno:** confundiria o ataque extra da Light e o Flurry of Blows com a ação Attack.
- **Arma do pacto como escolha na construção:** a arma muda na mesa (conjurada, trocada, mágica). O vínculo é estado do inventário.

## Limites conhecidos

- O Nick (o ataque extra da Light dentro da ação Attack) e a exigência de outra arma Light ficam com a mesa, por lembrete.
- A arma do pacto conjurada entra como item comum no inventário (o mestre ou o jogador a adiciona). O fim do vínculo por distância ou morte fica com a mesa.
- O Action Surge "não para a ação Magic" e "uma vez por turno" ficam como nota.
- A cura do Lifedrinker (o Dado de Vida) passou para o 12b3.
