# 0223. Limites de envio de assets ao Host

## Contexto

O limite de 32 MiB por imagem não limitava a memória ocupada pelo conjunto de envios simultâneos. Além disso, os pedaços mantinham a reserva viva ao renovar o prazo.

## Decisão

O Host reserva memória antes de montar a imagem, incluindo espaço para a cópia final. Cada conexão pode ter até dois envios e reservar 64 MiB. A mesa aceita até oito envios e 128 MiB reservados no total. Os limites de bytes e de quantidade valem ao mesmo tempo. O Host limita também a taxa de início de novos envios e o trabalho de montagem, tanto por conexão quanto na mesa inteira.

A reserva é liberada na conclusão, em falha, ao desconectar, ao encerrar a mesa ou após 30 segundos a partir do primeiro pedaço aceito. A assinatura da imagem é conferida antes de gravá-la. Os campos e respostas do protocolo não mudam. Não há espera ou fila de novos envios no Host.

## Consequências

Um cliente continua podendo enviar uma imagem de 32 MiB. Se os limites forem atingidos, deve aguardar e tentar novamente. As cotas se aplicam aos envios recebidos de jogadores, não ao armazenamento local ou à entrega de imagens já armazenadas.
