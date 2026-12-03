# 0120 — Monstros que criam criaturas

## Contexto

O 21b é a segunda parte da frente de invocações e formas (nota 0119). Restavam quatro entradas de monstro que criam criaturas: Animate Trees (Treant), Create Specter (Wraith), Split (Black Pudding e Ochre Jelly) e Loathsome Limbs (Troll). Os blocos de todas as criaturas criadas já estão no compêndio.

Escolhas do usuário (03/12/2026), todas as recomendadas:
- **Split:** um botão do mestre na entrada do dano que o disparou, como as reações dos monstros (nota 0095);
- **Loathsome Limbs:** automático, no fim de cada turno;
- **Animate Trees e Create Specter:** um botão na ação do monstro, com o posicionamento no mapa do 21a.

## Decisão

- **Animate Trees e Create Specter:**
  - o `summon` da nota 0119 vai nas ações de texto;
  - a invocação ganha `withSummoner` (a criatura sai quando quem invocou morre ou sai da mesa: as árvores do Treant), `maxActive` (os sete Specters do Wraith) e `note`;
  - o `summon.place` aceita `from: { tokenId, actionId }`: só o mestre, com o uso da ação. As criaturas ficam com os donos do token do monstro (o mestre).
- **Split:** a ação de texto ganha `split` (os tamanhos, `minHp` e os tipos de dano).
  - O motor (`engine/monster-summons.ts`) diz quando o dano dispara: o monstro é de um dos tamanhos, tem `minHp` PV ou mais depois do dano, e ficou Sangrando com ele ou foi submetido a um dos tipos. Conta mesmo quando a imunidade zera o dano: o Black Pudding é imune a Cortante e Elétrico, e o dano zerado ainda vira proposta.
  - O motor também calcula as duas metades: um tamanho menores, com metade dos PV atuais cada (arredondada para baixo).
  - O `damage_applied` traz `split` quando o dano dispara e a Reação não foi gasta. O mestre usa `monster.split`, uma vez por entrada.
  - O Host troca o monstro por dois, no espaço dele e ao lado, com as condições dele e na iniciativa dele, e gasta a Reação das duas metades.
- **Loathsome Limbs:** o efeito de traço `severed_limb` (3.72).
  - O combate soma em `turnDamage` o dano por tipo dos monstros com o efeito.
  - No `combat.next`, antes de passar o turno, o monstro Sangrando com o mínimo do tipo perde um membro. O membro nasce no espaço dele e age logo depois dele (`follows`). O monstro ganha 1 nível de Exaustão; o contador fica em `uses.spent`, sem campo novo no banco.
  - Quando o monstro recupera PV, a Exaustão dos membros sai. Isso roda na passada depois de cada mudança, junto do `endedSummons`. A Regeneration do Troll no início do próprio turno também conta, como diz a regra.
- **Protocolo:** `PROTOCOL_VERSION = 77`. Sem migração no banco: o combate e o `summon` do token já são JSON.

## Alternativas descartadas

- **Split automático:** é uma Reação, e o mestre decide se o monstro a usa (como as outras reações dos monstros).
- **Contar o dano Cortante só no turno do Troll:** o texto diz "ends any turn"; vale o turno de qualquer combatente.
- **Um campo novo no token para os membros perdidos:** pediria migração; os usos do monstro já guardam contadores por id.

## Limites conhecidos

- **Animate Trees:** a árvore que se afasta mais de 120 ft do Treant e a duração de 1 dia ficam com o mestre. O bloco é o do Treant inteiro (com INT e CAR, a fala e a própria ação na nota).
- **Create Specter:** o cadáver de até 1 minuto não existe na mesa; o mestre confere.
- **Split:** só pelo dano aplicado de uma proposta (`damage.apply`). O `hp.change` manual não tem tipo e não oferece o Split. A segunda metade vai ao lado mesmo se o espaço estiver ocupado.
- **Loathsome Limbs:** só o dano aplicado de propostas entra na conta do turno. Fora de combate não há turno, e a regra não roda.
