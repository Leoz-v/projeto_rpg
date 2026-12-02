# 0117 — Itens no ataque e nas reações

## Contexto

O 13c é o último dos três PRs da frente de itens (nota 0115). Restavam 13 itens que atacam, mudam um ataque ou reagem. Escolha do usuário (02/12/2026), a recomendada:
- **automatizar 8:** Wand of Paralysis, Rope of Entanglement, Iron Bands, Ring of the Ram, Gloves of Missile Snaring, Staff of Withering, Sword of Wounding e Oathbow;
- **deixar 5 com a mesa, com nota:** Dancing Sword (a espada voa e ataca sozinha), Rod of Absorption (a energia absorvida e os espaços criados com ela), Ammunition of Slaying (o tipo de criatura escolhido pelo mestre), Mace of Disruption (destruir com 25 PV ou menos depois do dano) e as reações do Staff of Charming (refletir e resistir ao Encantamento).

O app não tem a salvaguarda repetida no fim de cada turno. Nem as magias (Hold Person) repetem hoje: a repetição fica com a mesa, com nota.

## Decisão

- **No dano extra (`attack_rider`):**
  - `marked`: só contra o alvo que quem ataca marcou (o inimigo jurado do Oathbow, pela parte `mark` de um uso do item);
  - `onHitSave`: no acerto em que o dano extra entra, o alvo rola a salvaguarda (Staff of Withering, Sword of Wounding). O Host usa o caminho das opções do dano extra (nota 0085): um `feature_used` ("<item>: acerto") com a falha nas notas e a `save_roll`;
  - a Sword of Wounding passou de `extra_damage` para `attack_rider` automático, para ter a salvaguarda.
- **Na Vantagem no ataque (`attack_advantage`):**
  - `against.marked`: o alvo marcado;
  - `scope: "weapon"`: só com a arma que concede (Oathbow).
- **Na reação ao dano (`damage_reaction`):**
  - `attackRange` e `weaponOnly`: só contra ataques desse alcance, com arma (Gloves of Missile Snaring);
  - o Host e a tela conferem pelo `attack_roll` da proposta (o alcance e se tem `spellOf`).
- **No uso de item:**
  - a parte `attack`: a jogada de ataque de quem usa, com o bônus do item (Ring of the Ram +7) ou o modificador mais a proficiência (Iron Bands); no acerto, o dano vezes as cargas (`perCharge`) e as condições; `maxSize` recusa alvo grande demais;
  - `maxCharges`: quem usa escolhe quantas cargas gastar (`charges` no `item.use`).
  - O ataque do item usa o estado do d20 dos ataques de magia da ficha (as Vantagens e Desvantagens gerais).
- **Wand of Paralysis e Rope of Entanglement:** a salvaguarda do uso de item que já existia, com a duração e a repetição no texto.
- **Protocolo:** `PROTOCOL_VERSION = 75`.

## Alternativas descartadas

- **Uma opção do dano extra para a salvaguarda** (o caminho do Cunning Strike): pediria marcar a opção em todo ataque, e a salvaguarda é obrigatória.
- **Ammunition of Slaying com uma variante por tipo de criatura:** catorze variantes, e a munição deixa de ser mágica depois do dano; a mesa decide melhor.
- **A Desvantagem com as outras armas enquanto o inimigo jurado vive:** fica como nota no dano extra do Oathbow.

## Limites conhecidos

- **Salvaguardas repetidas:** a da Wand of Paralysis e a da Sword of Wounding ficam com a mesa.
- **O efeito da falha:** a Desvantagem do Staff of Withering e o "não recupera PV" da Sword of Wounding são notas.
- **Oathbow:** o fim do juramento (a morte ou 7 dias) fica com a mesa; marcar outro troca.
- **Iron Bands:** quebrar e soltar ficam com a mesa; a condição sai à mão.
- **Ring of the Ram:** o empurrão de 5 ft por carga e o uso de quebrar objetos ficam com a mesa.
