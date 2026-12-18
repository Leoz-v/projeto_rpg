# 0254 — Recuperar um vínculo de jogador

## Contexto

Uma campanha antiga ou uma reinstalação exigia alterações manuais no SQLite.

## Decisão

O jogador mostra a chave pública local. O mestre confirma o jogador e a chave por outro canal e autoriza a troca no lobby com a campanha fechada. O jogador informa o ID antigo ao entrar se mudou de instalação.

## Alternativas descartadas

Não aceitamos reivindicação automática por nome ou senha da mesa. Trocar o ID global afetaria outras campanhas.

## Consequências

Substitui o procedimento manual da nota 0228. O vínculo vale só nessa campanha. O desafio normal continua obrigatório e a chave privada não sai do processo principal.
