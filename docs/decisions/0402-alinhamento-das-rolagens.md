# 0402 — Alinhamento das rolagens no chat

## Contexto

Cada resultado era uma fila que quebrava onde coubesse. Conforme a largura da coluna, o total, o veredito e os tipos de dano mudavam de lugar, e a nota de resistência vinha depois do total que ela explica.

## Decisão

- **O total termina sempre na margem direita.** O veredito ("acertou", "falha") fica antes dele, no mesmo bloco (`.roll-score`): sem espaço, os dois descem juntos.
- **Dano em colunas** (`DamageBreakdown`): fórmula, dados e tipo com subtotal. Depois vêm as defesas e, por último, a linha "Dano" com o total. O subtotal só aparece quando difere do total ou há mais de um tipo.
- O mesmo componente atende ataques, dano avulso, salvaguardas, traços e magias.
- Palavras ao lado do total, como "de cura", usam letra menor que o número.

## Alternativas descartadas

- **Mudar o desenho por largura da coluna:** a quebra depende também do conteúdo, como dois d20 ou um veredito longo.

## Consequências

- Um cartão novo de rolagem usa `.roll-score` para total e veredito e `DamageBreakdown` para dano. Um teste no app mede as margens nas larguras mínima, média e máxima da coluna.
