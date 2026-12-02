# 0112 — Descanso, Inspiração Heroica e cura

## Contexto

O 12d2 é o segundo dos três PRs do 12d (nota 0111). Ele trata do descanso, do preparo e da cura, e dos dois restos do 12b:
- **Tireless:** o descanso curto tira 1 de Exaustão;
- **Resourceful** (Humano): a Inspiração Heroica no descanso longo. Ela não existia no app;
- **Memorize Spell e Ritual Adept:** o grimório do Mago;
- **Preserve Life:** cura dividida entre criaturas Sangrando, sem passar da metade dos PV;
- **Gift of the Protectors:** até CAR nomes; quem está no livro e cai a 0 PV fica com 1 PV, uma vez por descanso longo;
- **Overwhelming Strike:** o 20 natural soma o valor do atributo do talento;
- **Mindless Rage:** a imunidade a Enfeitiçado e Amedrontado durante a Rage.

Escolhas do usuário (02/12/2026):
- **Memorize Spell e Ritual Adept saem do backlog:** o app trata o grimório inteiro do Mago como preparado. Separar "no livro" de "preparada" fica para quando a mesa pedir ou para o redesenho da ficha (nota 0108).
- **Inspiração Heroica:** nos d20 do próprio personagem (teste, salvaguarda, ataque), com um marcador que o mestre dá e tira e que o Resourceful dá no descanso longo.
- **Gift of the Protectors:** o uso marca os tokens no mapa, e o Host aplica o 1 PV quando um marcado cai.

## Decisão

- **Inspiração Heroica:**
  - `heroicInspiration` no personagem, com uma coluna nova no banco da campanha (migração);
  - `heroic.set`, só o mestre;
  - o uso é um "uso próprio" de rolar de novo com o id `heroic_inspiration`, nos caminhos que já existiam (nota 0087): a rolagem da ficha, o ataque que espera e a salvaguarda que espera. Ela também faz esses dois esperarem. Não houve um caminho novo de rolagem.
- **Efeitos novos** (docs/effects-spec.md):
  - `rest_recovery` (3.64): Exaustão a menos ou a Inspiração Heroica no fim do descanso;
  - `zero_hp_ward` (3.65): o Gift of the Protectors;
  - `natural_20_damage` (3.66): o Overwhelming Strike. O atributo escolhido numa escolha `ability_score` de um item só agora fica guardado, como os das escolhas `ability`.
- **Partes:**
  - `split_heal`: o Preserve Life, com `amounts` no `feature.use`;
  - `mark` com `many`: marca todos os alvos e troca a lista.
  - A lista de alvos da cura dividida inclui o token de quem usa ("which can include you").
- **Estado de extensão:** um `feature_use_part` do tipo `buff` numa característica que já tem um estado soma os efeitos a ele (as imunidades do Mindless Rage ficam no ajuste da Rage e acabam com ela).
- **O 1 PV do Gift:**
  - **personagem:** vale no dano, antes das Salvaguardas contra a Morte;
  - **token de monstro:** vale no dano de uma proposta aplicada, como o Undead Fortitude. O `hp.change` manual do mestre não aciona os traços dos monstros.
- **Protocolo:** `PROTOCOL_VERSION = 71`; banco da campanha: mais uma migração.

## Alternativas descartadas

- **Inspiração Heroica em qualquer dado**, inclusive o de dano: mais trabalho e pouco uso. O d20 cobre o caso comum.
- **Só o marcador da Inspiração Heroica:** deixaria o uso inteiro com a mesa.
- **Modelar as magias preparadas do Mago neste PR:** mexe na criação de personagem e nas fichas de referência.
- **Gift of the Protectors só como nota:** o Host já conhece os PV e as marcas.
- **O estado do Mindless Rage num ajuste separado:** ficaria ativo depois que a Rage acabasse.

## Limites conhecidos

- **Inspiração Heroica:**
  - não rola dados de dano;
  - numa rolagem que passou (o ataque que acertou, a salvaguarda que salvou), só pela rolagem da ficha, porque os outros caminhos esperam só a falha;
  - dar a Inspiração Heroica a outro personagem fica com o mestre.
- **Gift of the Protectors:** num token de monstro, não vale no `hp.change` manual do mestre.
- **Overwhelming Strike:** vale sempre que o 20 natural acerta. Abrir mão do dano fica com o mestre (ajusta a proposta).
- **Preserve Life:** a distância de 30 ft fica com a mesa.
