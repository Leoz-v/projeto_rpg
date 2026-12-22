# 0268 — Compressão na rede e imagens que não se perdem

## Contexto

- O estado inicial de um jogador tem 214 KB numa campanha de teste, sem compressão. As imagens vão em Base64, 33% maiores que o arquivo.
- O prazo de 25 s de um download contava desde o pedido, com o tempo na fila do Host. O prazo do cliente (30 s) também corria na fila. Além da rajada de cerca de 33 pedidos, o Host recusava o excesso, às vezes sem responder. Um mapa com muitos tokens podia ficar sem imagens.
- No palco 2D, uma imagem que falhava ficava marcada como ausente até o palco ser recriado, e nenhuma imagem saía do cache.

## Decisão

- **Compressão:** o Host aceita `permessage-deflate` no nível 1, a partir de 1 KiB e sem contexto entre mensagens. O estado inicial cai para cerca de 43 KB, e as imagens perdem o excesso do Base64 (30 MiB: de 40 para 30 MiB na rede). O limite de 1 MiB por frame vale para o tamanho descomprimido.
- **Downloads no Host** (substitui os prazos e a recusa por taxa da nota 0246): o prazo começa quando o arquivo começa a sair da fila. São 25 s sem entregar um pedaço, ou 5 minutos no total. Passada a rajada, a fila anda a 8 pedidos/s em vez de recusá-los. A fila de 32, um download ativo por jogador e a taxa de 8 MiB/s continuam.
- **Downloads no cliente:** até 8 pedidos ao mesmo tempo; o resto espera sem prazo. Como o Host entrega um arquivo por vez, a resposta a qualquer pedido renova o prazo dos outros.
- **Palco 2D (`TextureCache`):** uma imagem que falhou é tentada mais três vezes (2, 6 e 20 s) e aparece quando chegar. Ao trocar de mapa, sai do cache o que não foi usado no mapa atual nem no anterior. A memória da GPU continua com a coleta do PixiJS.

## Alternativas descartadas

- **Frames binários para imagens:** o mesmo ganho de tamanho, mas com mudança de protocolo.
- **Destruir as texturas ao sair do cache:** um sprite ainda na tela poderia usar uma textura destruída.

## Consequências

- O protocolo não muda. Um app que não oferece compressão entra do mesmo jeito.
- Comprimir custa CPU: cerca de 40 ms por MiB de imagem, somando as duas pontas, fora da thread principal.
