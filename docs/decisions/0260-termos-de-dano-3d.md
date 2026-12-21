# 0260: Termos de dano nos dados 3D

> **Migração MIT:** o comportamento abaixo é a especificação de referência do port anterior. A implementação nativa preserva o Host, protocolo e controles originais, mas substitui o executor gráfico de forma independente. Não se presume que todas as animações, física, efeitos ou biblioteca visual já estejam disponíveis. Ver src/renderer/src/dice/README.md.

## Contexto

O motor de regras entrega as faces físicas em ordem e a expressão usada para cada parte de dano. Antes, os gatilhos compostos não distinguiam dois termos iguais de um único termo com vários dados.

## Decisão

O Host associa os termos às faces já roladas na criação da entrada de chat. O crítico mantém a expressão dobrada pelo motor. As faces fixadas pela regra não são animadas; a segunda rolagem da arma, se descartada, é exibida como inativa. Tipos de dano diferentes continuam separados. O renderer confere a correspondência com as faces que recebeu, sem interpretar a expressão ou inferir faces. A projeção remove os termos adicionais quando as fontes ou alvos não podem ser identificados pelo jogador.

## Consequências

O protocolo sobe para 213. Entradas antigas e rolagens incompletas preservam a animação sem ativar gatilhos de composição. Uma alteração posterior por metamagia não reaproveita os termos da rolagem original. A resolução do dano continua no motor de regras, sem mudança nas regras ou no RNG.
