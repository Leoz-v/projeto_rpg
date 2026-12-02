# 0116 — Itens na ficha e na defesa

## Contexto

O 13b é o segundo dos três PRs da frente de itens (nota 0115). Ele cobre os itens que mudam a ficha ou a defesa de quem os usa:
- **Adamantine Armor:** o crítico contra quem veste vira acerto normal;
- **Arrow-Catching Shield:** +2 na CA contra ataques à distância;
- **Shield of Missile Attraction:** Resistência ao dano de armas à distância, com uma maldição;
- **Cloak of Invisibility e Ring of Invisibility:** ficar Invisível (com cargas, ou à vontade);
- **Periapt of Health:** cura uma vez por amanhecer e Vantagem nas salvaguardas contra Envenenado;
- **Periapt of Wound Closure:** a Salvaguarda contra a Morte de 9 ou menos vale 10, e o Dado de Vida cura o dobro;
- **Potion of Vitality:** os Dados de Vida no máximo por 24 horas;
- **Pearl of Power:** recupera um espaço de até 3º círculo, uma vez por amanhecer;
- **Oil of Sharpness:** a arma corpo a corpo não mágica vira +3;
- **Ammunition +1/+2/+3;**
- **Ring of Evasion:** com uma carga, a salvaguarda de DES que falhou passa;
- **Animated Shield.**

Decisões tomadas na implementação (o usuário aprovou a divisão em 02/12/2026):
- **Animated Shield** fica com a mesa: o escudo equipado já conta na CA, e "mãos livres" é narrativa.
- **Ammunition +N:** a munição equipada dá o bônus nos ataques à distância com armas de munição.
- **Oil of Sharpness:** um ajuste na arma escolhida, como o Magic Weapon.
- **Ring of Evasion:** um uso próprio, como os da nota 0087, pago com as cargas do anel.

## Decisão

- **Efeitos novos** (docs/effects-spec.md):
  - `defense_against` (3.69): CA e Resistência contra um alcance, só com arma ou não;
  - `crit_immunity` (3.70);
  - `hit_die_healing` (3.71): o dobro ou o máximo, no descanso curto e no Lifedrinker.
- **`self_inspiration`:**
  - `charges` no lugar do `resource` (as cargas do item que concede);
  - `use: "succeed"` (a salvaguarda passa, sem mudar o d20);
  - `ability` (só nas salvaguardas desse atributo). A salvaguarda forçada e a de Concentração passam o atributo para a espera.
- **Uso de item:**
  - a parte `recover_slot` recupera o maior espaço gasto até o círculo;
  - a parte `buff` com `weapon` vai numa arma do alvo, escolhida no `item.use` (`weaponId`, na tela entre as armas corpo a corpo de quem usa).
- **Nos ataques:** a CA e a Resistência contra o alcance (o ataque de magia não é "com arma") e o crítico que vira acerto normal (`noCritical` no `resolveAttack`).
- **Dados:** "uma vez por amanhecer" vira uma carga que volta ao amanhecer (Periapt of Health, Pearl of Power), como na nota 0115.
- **Protocolo:** `PROTOCOL_VERSION = 74`.

## Alternativas descartadas

- **Animated Shield como estado:** não muda nenhum número que o app calcula.
- **A munição gasta pelo Host a cada ataque:** o app não acompanha a munição usada; a nota pede para gastar uma ao acertar.
- **O Ring of Evasion como reação ao dano:** ele muda o resultado da salvaguarda (e o que a falha impõe), não só o dano.
- **Escolher o espaço na Pearl of Power:** o maior espaço gasto é sempre a melhor escolha.

## Limites conhecidos

- **As reações para virar o alvo** (Arrow-Catching Shield, a maldição do Shield of Missile Attraction): ficam como nota; o mestre troca o alvo.
- **Ring of Evasion:** vale nas salvaguardas que esperam (públicas, contra token visível); a Reação no combate não é conferida.
- **Oil of Sharpness:** na tela, só as armas de quem usa; a munição coberta pelo óleo fica com a mesa.
- **Potion of Vitality:** o efeito dos Dados de Vida não acaba sozinho em 24 horas; o dono o encerra.
- **Ammunition +N:** vale com qualquer arma de munição enquanto a munição estiver equipada.
