# 0086 — Regras passivas na rolagem e o plano das reações

## Contexto

O último grupo da Fase 9 (nota 0074): reações e mudanças na rolagem, que ficaram para depois das outras características. Levantadas pelo mecanismo, são cinco tipos: regras passivas (Evasion, Elusive, Savage Attacker), o que se faz depois da própria falha (Indomitable, Stroke of Luck, Dark One's Own Luck), reações ao sofrer dano (Uncanny Dodge, Deflect Attacks, Stone's Endurance, Superior Hunter's Defense), cair a 0 PV (Relentless Rage, Relentless Endurance) e reações à rolagem dos outros (Cutting Words, Countercharm, Improve Fate).

## Decisão

Escolhas do usuário:

- **PR 6 em quatro partes:** 6a, as passivas (esta nota); 6b, depois da própria falha; 6c, reações ao dano e cair a 0 PV; 6d, na rolagem dos outros.
- **Reações ao dano por botão na proposta:** enquanto o mestre não aplicou o dano, o dono do alvo vê as reações no ataque e a proposta muda. A mesa não trava; o mestre espera o jogador.
- **Uma reação por rodada, bloqueada no combate** (como o "uma vez por turno"); fora do combate, vale sempre.

No 6a, tudo automático:

- Efeito novo **`evasion`** (`docs/effects-spec.md` 3.36): nas salvaguardas do atributo com metade no sucesso, o sucesso não sofre dano e a falha sofre metade. A ficha lista os atributos (`evasion`), já sem eles com Incapacitado (`when` com `hasCondition`); no traço do Assassin, o Host confere ao rolar. Vale em toda salvaguarda que passa pelo Host (`save.force`, magias, características, itens, ações de monstro).
- **`attacks_against` com `no_advantage`** (Elusive): o ataque contra o alvo perde toda Vantagem, inclusive a declarada e a da ficha de quem ataca, com as anuladas num lembrete.
- Efeito novo **`damage_twice`** (3.37, Savage Attacker): no acerto com arma, os dados dela rolam duas vezes e fica o maior (o jogador sempre escolheria o maior). Uma vez por turno no combate, pelos usos do turno (`usedRiders`, nota 0077). Os dois totais vão nas notas.
- Curadoria: Evasion do Monge e do Ladino, Elusive, Savage Attacker e a Evasion do Assassin (`import_monsters.py`). Backlog: 707.
- Os personagens de referência com o talento (Guerreiro, Ladino) passaram a rolar um dado a mais no acerto; os testes antigos ganharam esse dado.

## Alternativas descartadas

- **Savage Attacker como escolha do jogador depois de ver as duas rolagens:** a escolha é sempre o maior total; perguntar só atrasa a mesa.
- **Evasion como Resistência ao dano:** muda a falha também quando o sucesso não sofre metade, e o SRD só fala das salvaguardas de metade.
- **Elusive como Desvantagem contra o alvo:** anularia Vantagem com Desvantagem, mas também impediria a Desvantagem de valer sozinha.

## Limites conhecidos

- O Savage Attacker não vale na rolagem de dano solta (`roll.damage`), só no ataque contra um alvo.
- A Evasion só vale nas salvaguardas que o Host rola; a rolagem solta da ficha não tem dano.
