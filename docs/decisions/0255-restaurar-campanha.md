# 0255 — Restaurar uma cópia de recuperação

## Contexto

O mestre podia exportar o estado em memória após uma falha de gravação, mas só recuperá-lo manualmente.

## Decisão

O processo principal valida o arquivo v1 e mostra um resumo antes de gravar a cópia. A campanha recebe um ID novo e só entra na lista após gravação e leitura de conferência.

## Alternativas descartadas

Substituir o arquivo em uso arriscaria o último estado íntegro. O arquivo não comprova a identidade de nenhum jogador.

## Consequências

Não altera a original. Os vínculos de identidade deverão ser aprovados novamente. Imagens e cenas dependem do cache local. Decisões pendentes e conexões seguem as regras normais de reabertura.
