# 0325 — Interrupção por círculo ou teste de atributo

## Contexto

O Studio exporta duas regras para Counterspell. A regra por salvaguarda
de Constituição devolve o espaço da magia anulada. A outra compara o círculo
da conjuração com o da reação e mantém os gastos. Escolher pela tradução ou
pelo nome da magia poderia aplicar a regra errada.

## Decisão

O importador reconhece o programa completo com a comparação de círculos,
a anulação sem reembolso nos dois ramos e o teste de atributo de conjuração
de quem reage. Se a condição, o cálculo da CD ou os custos divergirem,
o importador recusa essa automação. A magia nativa continua usando a
salvaguarda da nota 0138.

O Host registra o círculo efetivo em cada nova conjuração. Antes de gastar
a reação, verifica se a outra criatura está visível a até 60 ft e se a magia
ainda pode ser interrompida. O programa por círculo dispensa a condição de
componentes do perfil por salvaguarda.

Por exemplo, o mago do SRD lança Bola de Fogo no 4º círculo, embora a magia
seja do 3º. O chat oferece duas possibilidades para quem reage.

- Com um espaço de 4º círculo ou superior, a magia é anulada automaticamente.
  A Vantagem transferida da nota 0323 continua disponível.
- Com um espaço de 3º círculo, o Host faz um teste com o atributo de
  conjuração contra CD 14 (10 + 4). A Vantagem transferida pode ser usada
  nesse teste. Se o total ficar abaixo de 14, a magia continua e o mesmo
  personagem não pode repetir a tentativa contra essa conjuração.

A reação e o recurso escolhido são gastos mesmo na falha. A anulação impede
o uso das partes da magia e encerra apenas a Concentração ligada àquela
conjuração. Nenhum dos dois ramos devolve espaço ou ação ao alvo.

## Compatibilidade

O protocolo 276 vincula a anulação à entrada da reação ou à salvaguarda.
Os campos novos são opcionais para carregar históricos anteriores. Em entradas
antigas, o espaço comum registra o círculo e uma conjuração gratuita ou ritual
de personagem usa o círculo base. Sem o círculo efetivo de uma conjuração
antiga de monstro, item ou Pacto, a mesa precisa resolver essa interrupção
manualmente. Recalcular pela ficha atual poderia alterar o resultado.
