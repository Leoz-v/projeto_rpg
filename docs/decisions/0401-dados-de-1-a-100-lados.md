# 0401 — Dados de 1 a 100 lados no chat

## Contexto

As fórmulas do chat só aceitavam d3, d4, d6, d8, d10, d12, d20 e d100, embora o motor role qualquer tamanho. Um `/r 1d7` era recusado.

## Decisão

- `dice.roll`, `dice.tray_roll_start` e as rolagens escritas nas descrições aceitam dados de 1 a 100 lados. `PROTOCOL_VERSION = 312`.
- A rolagem rápida ganha um campo para digitar o número de lados, que usa a mesma quantidade e a mesma visibilidade dos botões.
- Um dado sem forma 3D não tem peça para arremessar: a rolagem inteira vai direto ao chat, mesmo com `/tray` ou com o arremesso ligado. `SHAPED_DIE_SIDES` lista os que têm forma.
- Os visuais de dados da campanha continuam só para os tamanhos que já tinham.

## Alternativas descartadas

- **Criar formas 3D para todos os tamanhos:** muitos não têm um sólido justo, e a maioria ficaria ilegível.
- **Mostrar o dado com a forma mais próxima:** um d7 desenhado como d8 confunde.

## Consequências

- Os dados das regras (armas, magias, criaturas e tabelas) seguem com os tamanhos do SRD em `DiceSchema`.
- Numa fórmula que mistura os dois tipos, como `1d20+1d7`, nenhum dado aparece em 3D.
