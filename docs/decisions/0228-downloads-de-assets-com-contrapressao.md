# 0228. Downloads de assets com contrapressão

## Contexto

O Host lia todo o asset de forma síncrona, codificava todos os pedaços em Base64 de uma vez e os acrescentava à fila do WebSocket. Um jogador com conexão lenta podia manter muitos frames de asset em memória.

## Decisão

O Host abre o arquivo de forma assíncrona e lê um pedaço de até 512 KiB por vez. A extensão não é necessária: o tipo vem da assinatura da imagem ou do primeiro caractere do JSON já validado ao armazenar. Não há leitura síncrona nem nova análise do documento JSON no envio. O cliente ainda confere o tamanho e o SHA-256 antes de usar o conteúdo.

Cada jogador tem um download ativo, fila de até 32 pedidos, aproximadamente 8 MiB/s de dados brutos e até oito pedidos por segundo após a rajada inicial. Pedidos repetidos ainda ativos não iniciam cópias. A fila guarda apenas hashes e identificadores; o Host só lê o próximo pedaço quando o WebSocket tem espaço, e espera a escrita do frame anterior. Após 25 segundos, ao cair a conexão ou ao fechar o Host, o download é cancelado e seu arquivo é fechado assim que a operação de leitura pendente termina.

O formato de `AssetChunk`, o máximo de 32 MiB por asset e o protocolo não mudam. A fila de downloads não bloqueia chat, estado da mesa nem downloads de outros jogadores.
