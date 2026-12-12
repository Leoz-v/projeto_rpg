# 0230 — Visibilidade das filas de combate

## Contexto

O mapa filtra tokens por sentidos, névoa, iluminação e oclusão. As filas de ataques e danos não acompanhavam todas essas mudanças e podiam identificar um alvo que o jogador não conseguia identificar no mapa.

## Decisão

O Host projeta as filas por jogador com a mesma detecção do mapa, tanto no snapshot quanto antes e depois de cada patch. A projeção exige detecção precisa para propostas e mantém a visibilidade da rolagem original. Quem decide um ataque com inspiração mantém uma opção de decisão contra um sinal impreciso, mas sem o nome do alvo nem notas de rolagem. Salvaguardas com consequências privadas usam um cartão reduzido para o dono. As filas completas permanecem no Host e na visão do mestre.

## Consequências

Esconder ou revelar um alvo altera as filas dos jogadores mesmo sem uma operação de combate no patch. A janela do chat não afeta a visibilidade das propostas. O histórico de chat e a execução de ações não mudam; o formato do protocolo também não muda.
