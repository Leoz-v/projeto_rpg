# 0089 — Usos ao cair a 0 PV

## Contexto

Parte 6c2 da Fase 9 (nota 0088): Relentless Endurance (Orc) e Relentless Rage (Bárbaro 11) valem quando o personagem cai a 0 PV sem morrer na hora. O Relentless Endurance já tinha o recurso contado, mas a mesa curava à mão; a Relentless Rage era só texto.

## Decisão

Escolhas do usuário:

- **Botão depois de cair, para o dono e o mestre, até a próxima mudança de PV.** O Host não usa sozinho: o jogador pode querer guardar o Relentless Endurance.
- **Relentless Rage:** o Host rola a salvaguarda de CON, CD 10 e +5 a cada uso, que volta a 10 no Descanso Curto ou Longo; no sucesso, os PV passam a 2 × o nível de Bárbaro.

No modelo:

- Efeito `zero_hp` (`docs/effects-spec.md` 3.39): `resource`, `hp` (`BonusValue`), `save` (`ability`, `dc`, `step`) e `whileFeature`. A ficha lista em `zeroHp`.
- A CD da Relentless Rage vem de um recurso que só conta os usos (máximo 20, `short_rest`): a base mais `step` por uso gasto (`zeroHpDc`). Sem estado novo no personagem, sem migração.
- A espera fica em `pendingZeroHp` (estado da sessão, não gravado), criada no `changeCharacterHp`, por onde passa toda mudança de PV de personagem, e trocada inteira a cada mudança (duas na mesma ação não removem a mesma chave). Guarda as opções do momento da queda (com a CD) e os estados que a queda encerra.
- Cair a 0 deixa Inconsciente, e isso já encerra a Rage na mesma ação. Por isso `whileFeature` é conferido antes, e a espera guarda a Rage (`restore`) para devolvê-la se o personagem voltar a ter PV.
- `zero_hp.resolve` (versão 53) decide e publica `zero_hp`. Os PV entram como cura a partir de 0, então o Inconsciente sai e a contagem da morte zera pelo caminho de sempre.
- Na tela, a espera aparece no fim do chat ("Grok caiu a 0 PV"), com "Usar …" e "Não usar". Backlog: 697.

## Alternativas descartadas

- **Aplicar sozinho:** tira do jogador a escolha de guardar o uso.
- **Segurar a queda (Inconsciente, Concentração, Rage) até a decisão:** pararia a mesa a cada queda e mexeria em todas as consequências; devolver a Rage é mais simples.
- **Um campo novo no personagem para a CD:** exigiria migração do banco; o recurso já volta no descanso.
- **Um predicado "com a Rage ativa":** o estado da característica já está no ajuste; `whileFeature` basta.

## Limites conhecidos

- A Concentração que a queda quebrou não volta.
- A salvaguarda da Relentless Rage não espera o dado de inspiração.
- O recurso da Relentless Rage aparece na ficha como "usos até o descanso" (20/20 no começo).
