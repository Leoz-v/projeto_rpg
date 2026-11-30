# 0091 — Usos nas salvaguardas dos outros

## Contexto

Parte 6d2 da Fase 9, a última (nota 0090): Countercharm (Bardo 7) e o Improve Fate (Boon of Fate) nas salvaguardas forçadas (`save_roll`), que o Host rola e cujas consequências já aplica na hora: condições, efeitos de magia e a proposta de dano.

Escolha do usuário (nota 0090): o uso fica depois, por botão na entrada do chat, e o Host refaz a conta; o Countercharm que dá certo desfaz a condição imposta por aquela salvaguarda e troca o dano pendente pelo do sucesso.

## Decisão

- **`roll_reaction` com `apply: "reroll"`** (`docs/effects-spec.md` 3.40): rola a salvaguarda que falhou de novo, sem dados próprios, com `advantage` (a Vantagem anula a Desvantagem, como sempre) e só contra efeitos que impõem uma das condições de `against`. `resource` passou a ser opcional: o Countercharm só custa a Reação.
- **Por alvo:** `roll.react` leva `targetTokenId` na `save_roll` (versão 55). Uma vez por entrada, parte e alvo; o botão aparece em cada resultado.
- **A entrada guarda o que a falha faz:** `save_roll` ganhou `failure` (o mesmo `impose`, `spell` e `item` da falha que espera a Resistência Lendária), `against` e `declared`. Assim o Host rola de novo com as mesmas Vantagens circunstanciais e aplica a falha que aparece depois.
- **Condições marcadas:** a condição imposta pela falha leva `fromSave` (a `save_roll`). A falha que vira sucesso tira só essas (com as que saem junto, como o Impedido do Agarrado) e os efeitos da magia no alvo; o sucesso que vira falha aplica `failure` como a falha aceita (com Resistência Lendária, espera o mestre em `pendingSaves`).
- **O dano** é refeito pelas defesas atuais do alvo, com o corte de um Cutting Words já usado no dano da entrada.
- **Não muda** enquanto a falha espera o mestre ou a inspiração, nem depois de uma Resistência Lendária usada. O dado de inspiração já usado conta como o resultado atual.
- Na tela, o resultado do alvo mostra o total e o sucesso novos; a proposta é procurada pela entrada e pelo alvo (o id pode ser novo).
- Curadoria: Countercharm no Bardo 7. O backlog volta a bater com o script (o Relentless Endurance saiu dele): 694.

## Alternativas descartadas

- **Desfazer pelo log do chat** (as `condition_changed` depois da salvaguarda): frágil; a marca na própria condição é exata.
- **Esperar o Bardo antes de aplicar a falha:** pararia toda salvaguarda forçada com um Bardo de nível 7 na mesa (o mesmo motivo da nota 0090).

## Limites conhecidos

- O que a condição já encerrou (a Concentração de quem ficou Incapacitado) não volta: o chat avisa o mestre.
- Condições postas à mão pelo botão (efeito informado, Topple) ficam com o mestre; o botão some quando o resultado vira sucesso e aparece quando vira falha.
- Salvaguardas de Concentração e contra a Morte ficam de fora (as próprias já têm a inspiração, nota 0080).
- Os efeitos de magia saem pela magia e por quem conjurou: o mesmo alvo com a mesma magia de outra conjuração perde os dois (a mesma magia já não se acumula, nota 0062).
- Um dano com reação ao dano já usada (Uncanny Dodge) não é trocado: o mestre acerta o valor.
- O alcance de 30 ft e "que você vê" ficam com a mesa, como nota.
