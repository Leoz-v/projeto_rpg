# 0291 — Modo avançado: camadas dos efeitos

## Contexto

O modo simples do estúdio (notas 0289 e 0290) ajusta os efeitos que o app já tem. O usuário quis montar efeitos próprios, com mais controle.

## Decisão

- **Camadas por cima do efeito principal.** `MapEffect.advanced` guarda até 12 camadas e se o efeito principal aparece. Um efeito simples passa ao avançado sem perder nada, e quem não usa camadas não vê diferença.
- **Sete desenhos:** clarão, anel, fumaça, partículas, raios de luz, descargas e círculo mágico. Todos saem do pincel que a mesa já usa (`canvas/fx-layers.ts`), sem imagens, scripts nem shaders do usuário.
- **Cada camada diz onde** (em quem lança, no projétil, no alvo ou área), **quando** (da saída ou do acerto, com espera e duração), **como** (tamanho no começo e no fim, giro, subida, cor, tinta) e **com que som.**
- **Tamanho relativo:** 100% é a borda do token ou da área. Numa área, anel, fumaça e partículas seguem a forma exata.
- **Linha do tempo** sob a prévia: a barra seleciona e arrasta; os controles fazem o mesmo pelo teclado.
- O efeito só de impacto passa a informar quem o lançou quando há camadas, se o jogador vê essa criatura.

## Alternativas descartadas

- **Editor de nós ou curvas livres:** mais poder, mas difícil de aprender e de validar.
- **Trocar o efeito principal por camadas:** reescreveria os efeitos atuais, já aprovados.

## Consequências

`PROTOCOL_VERSION` sobe para 261; o banco não muda. As camadas somam até 240 peças por efeito, e muitos efeitos ao mesmo tempo dividem as peças, para a mesa não travar. Quem pede menos movimento vê o contorno parado, sem camadas. As descargas mudam de forma sem piscar.
