# 0273 — Máximo de jogadores

## Contexto

O Host aceitava até 8 jogadores remotos. A nota 0021 escolheu esse número sem dizer o motivo e afirmava que o Host podia mudá-lo, mas nenhuma tela oferecia isso.

## Decisão

- Ao hospedar, o mestre escolhe **"Máximo de jogadores"**, de 1 a 20. O padrão continua 8, e o app lembra a última escolha.
- O limite conta só os jogadores conectados ao mesmo tempo, sem o mestre. Ele vale até a mesa ser encerrada.
- Acima de 8, a tela avisa que os mapas podem demorar a chegar a todos.
- O protocolo não muda: a recusa `session_full` já existia.

## Medição

`src/main/net/player-count.bench.test.ts` mede o trabalho do Host numa jogada: mover um token, filtrar a visão de cada jogador e preparar as mensagens. Usa o mapa 3D do esgoto com névoa, uma ficha de nível 7 por jogador e 40 criaturas. Para repetir: `VTT_BENCH_PLAYERS=1 pnpm test src/main/net/player-count.bench.test.ts --disableConsoleIntercept`.

| Jogadores | Metade das jogadas até | 95% das jogadas até |
|---|---|---|
| 4 | 19 ms | 23 ms |
| 8 | 26 ms | 38 ms |
| 12 | 35 ms | 47 ms |
| 20 | 52 ms | 67 ms |

Números de um computador só (dezembro de 2026); servem para comparar as linhas entre si.

O processamento não impede 20 jogadores. O que mais pesa é o envio de imagens, que cresce com o número de jogadores: um mapa de 5 MB soma 40 MB para 8 pessoas e 100 MB para 20. Com 20 Mbps de envio, são cerca de 16 s e 40 s.

A medição não inclui a rede, a gravação da campanha nem a tela do mestre.

## Alternativas descartadas

- **Só aumentar o padrão:** a maioria dos grupos não precisa, e o aviso perderia o sentido.
- **Sem limite:** um endereço divulgado por engano deixaria entrar qualquer quantidade de conexões.
- **Mudar com a mesa aberta:** exigiria decidir quem sai ao diminuir. Reabrir a mesa resolve.
