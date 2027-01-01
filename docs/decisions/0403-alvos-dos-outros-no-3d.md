# 0403 — Alvos dos outros jogadores no mapa 3D

Completa a [nota 0122](0122-mira-de-tokens.md).

## Contexto

A marcação de alvo é sincronizada, mas os indicadores dos outros jogadores só existiam no mapa 2D. No 3D, cada um via apenas a própria marca, e a mesa achava que a marcação falhava. Uma marcação recusada pelo Host também não mostrava nada.

## Decisão

- `canvas/target-pips.ts` desenha as bolinhas e os retratos nos dois mapas, com as mesmas preferências. No 3D, ficam na camada projetada na tela, no canto do token, e param de encolher quando a câmera se afasta.
- `use-other-targets.ts` calcula para os dois mapas quem mira cada token, a partir do estado que o Host já filtrou.
- A recusa de `token.target` aparece no aviso do mapa.

## Alternativas descartadas

- **Desenhar na própria peça 3D:** de longe ou de lado, a marca ficaria ilegível ou escondida.

## Consequências

- Um indicador novo de token precisa existir nos dois mapas. Um teste no app compara a tela antes e depois da marca no 2D e no 3D.
