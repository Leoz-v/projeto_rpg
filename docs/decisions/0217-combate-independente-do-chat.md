# 0217 — Turnos independentes do chat

## Contexto

A [decisão 0216](0216-interface-da-mesa.md) separou a atividade da mesa das ferramentas do mestre. A ordem dos turnos ainda disputava altura com as mensagens e desaparecia ao recolher a conversa.

## Decisão

Durante o combate, reservar uma linha sob o mapa para rodada, participantes e passagem de turno. A lista acompanha o combatente ativo e permite selecionar tokens. A engrenagem do mestre abre os ajustes de iniciativa, entrada, remoção e encerramento. A preparação continua em Encontros.

O mapa 2D publica o nível de zoom para o controle React por `useSyncExternalStore`. O Pixi continua dono da câmera. Deslocar o mapa sem alterar o zoom não atualiza o componente.

## Alternativas descartadas

Manter o controle no chat continuaria exigindo abrir a conversa. Sobrepor a faixa ao mapa cobriria casas e poderia interceptar o arraste de tokens.

## Consequências

A área do mapa perde cerca de 70 px de altura enquanto durar o combate. Os painéis laterais mantêm sua altura. A mesa usa a visão já filtrada pelo Host e as mesmas intenções. Nenhuma alteração de protocolo ou banco.
