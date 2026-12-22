# 0290 — Efeitos da campanha e sons importados

## Contexto

O estúdio (nota 0289) só experimentava. O usuário pediu para salvar os efeitos, ligá-los a magias e armas e importar áudios próprios, como já faz com mapas e imagens.

## Decisão

- **Uma parte do estado, `mapEffects`,** guarda os efeitos, os vínculos e os sons, numa coluna do banco da campanha. Só o mestre altera.
- **Os vínculos ficam fora do conteúdo:** ligar um efeito à Fireball do SRD não a copia nem a altera. Uma arma mágica sem efeito próprio usa o da arma em que se baseia. Vale para personagens e para armas do inventário de NPCs.
- **O Host anota o efeito na entrada do chat** (`mapEffect`), e cada tela o desenha. Assim os jogadores não precisam da lista de vínculos, que revelaria os planos do mestre. Eles recebem só os efeitos em uso, sem os nomes.
- **Precedência:** efeito da campanha, depois `Spell.animation` (nota 0278), depois o automático pelo dano. Um efeito excluído volta ao automático.
- **O áudio é um asset como os outros:** SHA-256, cache local e download sob demanda pela mesma fila. Formatos MP3, OGG, WAV e FLAC, reconhecidos pelo conteúdo, com até 8 MiB e 20 segundos. A duração é conferida na tela do mestre, porque só o navegador decodifica. Enquanto o som não chega, toca o sintetizado da matéria.

## Alternativas descartadas

- **Efeito dentro da magia ou da arma:** exigiria uma cópia homebrew de cada entrada do SRD.
- **Enviar os vínculos e resolver em cada tela:** mais simples, mas mostraria aos jogadores magias e armas que ainda não viram.
- **Jogadores importarem sons:** o usuário decidiu que só o mestre cria efeitos.

## Consequências

`PROTOCOL_VERSION` sobe para 260 e o banco da campanha ganha uma migração. O áudio importado é responsabilidade de quem importa, como as imagens, e não entra na distribuição do app. O JSON de recuperação leva os efeitos, mas não os arquivos de som, como já ocorre com as imagens. Ações de monstros que não são armas do inventário seguem no automático. Música e som ambiente ficam de fora.
