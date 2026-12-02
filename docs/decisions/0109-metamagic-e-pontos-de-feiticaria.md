# 0109 — Metamagic e os Pontos de Feitiçaria

## Contexto

O 12c da frente de características trata do Feiticeiro: as opções de Metamagic, o Font of Magic, o Sorcerous Restoration, o Sorcery Incarnate, o Arcane Apotheosis e, do Evocador, o Overchannel. Ele foi dividido em dois PRs:
- **12c1 (esta nota):** a Metamagic escolhida ao conjurar e os pontos.
- **12c2:** o que muda os dados já rolados (Empowered e Seeking Spell) e o dano máximo do Overchannel.

Escolhas do usuário:
- **Antes:** a Metamagic se escolhe na janela de conjurar, antes de rolar; Empowered e Seeking são um botão depois da rolagem.
- **Em 01/12/2026:**
  - **Font of Magic:** as conversões ficam no painel de espaços.
  - **Sorcerous Restoration:** um botão durante o descanso curto.
  - **Distant, Subtle, Quickened e a duração do Extended:** gastam os pontos e deixam nota.
  - **Overchannel (12c2):** o dano Necrótico em quem conjura é uma proposta para o mestre.

## Decisão

- **Efeitos novos** (docs/effects-spec.md, 3.57 a 3.60):
  - `metamagic`: uma opção conhecida, com o custo no recurso;
  - `metamagic_boost`: enquanto o estado de `whileFeature` (o Innate Sorcery) está ativo, `second_option` permite duas opções na mesma magia (Sorcery Incarnate) e `free_once_per_turn` dá uma opção sem custo por turno (Arcane Apotheosis);
  - `slot_conversion`: um espaço gasto vira pontos iguais ao círculo, sem passar do máximo; os pontos criam um espaço dos círculos listados, a partir do nível na escala da fonte (Font of Magic);
  - `feature_use_cost`: o custo de um uso quando os usos dele acabam (Sorcery Incarnate: 2 pontos no Innate Sorcery).
- **Nos usos de característica:** `during: "short_rest"` (só durante um descanso curto de quem usa) e `amount` na parte `regain` (até tanto, pelo nível; Sorcerous Restoration, metade do nível).
- **No motor:** o módulo `metamagic.ts` (subcaminho `rules-engine/metamagic`) confere o que cada opção exige:
  - Careful e Heightened: uma salvaguarda;
  - Distant: um alcance em pés ou de Toque;
  - Extended: de 1 minuto a menos de 24 horas;
  - Quickened: tempo de conjuração de uma ação;
  - Transmuted: dano de ácido, frio, fogo, elétrico, veneno ou trovão, para outro desses tipos;
  - Twinned: magia de círculo que ganha alvos em círculos maiores.

  O módulo também aplica o limite por magia e o custo, com a mais cara saindo de graça no Arcane Apotheosis. Numa magia só de texto, as opções que dependem das partes valem com nota ("a mesa aplica").
- **Ao conjurar, o Host:**
  - gasta os pontos;
  - sobe um círculo nas partes (Twinned) e troca o tipo do dano (Transmuted);
  - grava `advantage` na Concentração (Extended);
  - anota a opção sem custo nos usos do turno, só no turno de quem conjura;
  - guarda as opções no `spell_cast`.
- **Na salvaguarda da magia:** `careful` lista os alvos que passam sozinhos e sem dano, até o modificador de CAR (mínimo 1); `heightened` dá Desvantagem a um alvo. Os dois só valem se a magia foi conjurada com a opção.
- **Font of Magic:**
  - `spell_slot.convert` e `spell_slot.create`;
  - `created` nos espaços gastos, somado ao total e zerado no descanso longo;
  - uma entrada `spell_slot` (`converted` ou `created`) com os pontos.
- **Protocolo:** `PROTOCOL_VERSION = 68`.

## Alternativas descartadas

- **Conferir o Quickened no turno** (recusar uma segunda magia de 1º círculo ou mais): pediria anotar as magias de cada turno. O usuário escolheu a nota.
- **Recuperar os pontos sozinho no fim do descanso curto:** gastaria o uso quando o jogador talvez quisesse guardar.
- **Os pontos da conversão passando do máximo:** o estado guarda os gastos, não os pontos. A conversão para no máximo e devolve só o que cabe.
- **Uma opção de Metamagic na janela que o Host não confere:** mesmo nas magias só de texto, o Host confere o que dá (o alcance, a duração, o tempo de conjuração) e cobra.

## Limites conhecidos

- **Twinned:** vale em qualquer magia com `count` por círculo, inclusive nas que ganham projéteis (Magic Missile, Scorching Ray), não só alvos.
- **Careful e Heightened:** valem nas salvaguardas da conjuração. As repetidas pela mesa no fim do turno não são conferidas.
- **Arcane Apotheosis fora do combate:** sem turno, a opção sem custo não tem limite, e uma nota pede para conferir.
- **Distant, Subtle, Quickened e a duração do Extended:** só a nota. O alcance do gabarito no mapa não muda.
- **Opções de Metamagic que vêm de um ajuste do mestre:** a nota leva o nome do ajuste.
- **12c2:** Empowered, Seeking e Overchannel continuam no backlog.
