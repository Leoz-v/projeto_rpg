# 0227. Snapshot e patch multipartes

## Contexto

A janela do chat limita o histórico enviado na entrada, mas campanhas com mapas e fichas detalhados ainda podiam ultrapassar 1 MiB de estado visível. Patches grandes estão sujeitos ao mesmo limite do WebSocket.

## Decisão

Mantemos o limite de 1 MiB por frame. O Host filtra o estado para cada jogador antes de dividi-lo em partes de 512 KiB brutos (Base64). O cliente monta somente uma transferência por conexão, com até 32 MiB e prazo de 30 segundos. Ele valida e publica a mensagem completa numa única revisão. Mensagens pequenas continuam num frame; um patch acima do teto tenta um snapshot antes de encerrar a conexão. Uma fila de estado que crescer além do limite por jogador não derruba a mesa inteira.

A mudança exige o protocolo 162 em ambos os lados, sem migração de banco ou mudança no fluxo de VPN. Campanhas com mais de 32 MiB de estado visível ainda exigem reduzir o conteúdo enviado; a mensagem de erro distingue esse caso de uma conexão lenta.
