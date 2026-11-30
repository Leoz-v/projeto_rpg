# 0097 — Efeitos diretos e Swallow

## Contexto

Último PR da frente de monstros da Fase 10 (nota 0092), segunda parte do 10d. Seis ações de monstro faziam algo direto e eram só texto:
- War Cry e Shimmering Shield: PV temporários e um bônus.
- Vanish: Invisível.
- Psychic Drain: cura e Consume Memories.
- Rampage: um ataque a mais.
- Swallow: em sete blocos (Behir, Kraken, Purple Worm, Remorhaz, Tarrasque, sapo gigante e sapo enorme). Os cinco primeiros já rolavam a salvaguarda, mas não engoliam nem digeriam.

Escolhas do usuário:
- O Swallow é automático.
- O alvo do War Cry e do Shimmering Shield é escolhido no mapa.

## Decisão

- **`boost` na ação de texto.** Tem:
  - o alvo (`self`, `other`, `self_or_other`) e o alcance;
  - os PV temporários rolados;
  - efeitos simples até o início ou o fim do próximo turno do monstro;
  - condições no alvo;
  - a cura do próprio monstro;
  - a ação seguinte contra o alvo (Rampage, Consume Memories).
  O importador monta pelo texto, com a curadoria de cada uma.
- **Intenção `monster.act`** (mestre ou quem controla o token) e entrada `monster_action`. O painel do mestre lista essas ações em "Efeitos", com o alvo do mapa ou "em si".
- **`swallow` na ação** (de salvaguarda ou de texto), lido do texto pelo importador. Tem:
  - o tamanho máximo;
  - quantos o monstro engole de uma vez;
  - as condições;
  - a digestão (o dano e se é no início ou no fim do turno);
  - a nota da regurgitação.
- **Engolir:**
  - Só quem o monstro agarra (Agarrado com o `by` dele; o posto à mão, sem `by`, vale).
  - O alvo sai de Agarrado e recebe as condições com `by` e `swallowed`.
  - Na salvaguarda, a falha engole, com `fromSave`. Uma Cutting Words que vire o resultado desfaz as condições.
- **Digestão:** no turno do monstro, o dano vai em quem ele engoliu, numa `trait_damage` com proposta. A entrada ganha `more` para mais de um tipo (ácido e fogo do Remorhaz).

## Alternativas descartadas

- **Swallow só com a salvaguarda e as condições:** o dano a cada turno ficaria com o mestre. O usuário escolheu o automático, e a digestão é o mesmo caminho do Barbed Hide (nota 0094).
- **War Cry sempre no próprio monstro:** o texto permite outra criatura, e o mapa já dá o alvo.

## Limites conhecidos

- Regurgitar (o dano de dentro passa do limite num turno, com uma salvaguarda de CON) e sair do corpo morto ficam como nota para o mestre.
- O sapo cospe o alvo depois da digestão; tirar as condições fica com o mestre.
- O Vanish termina ao atacar ou com o fim da Concentração: quem tira o Invisível é o mestre.
- As condições do Psychic Drain (alguém Enfeitiçado ou Agarrado) e do Rampage (logo depois de ferir quem estava Sangrando) são notas.
- A frente de monstros fecha com três partes pendentes: o Magic Missile contra o Tarrasque, o Hellfire Spellcasting (duas magias) e o Counterspell da Protective Magic.
