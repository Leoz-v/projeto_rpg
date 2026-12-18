# 0257 — Transferência de grupo entre cenas

Ao abrir outro mapa, os tokens continuam na cena anterior. Em **Cenas da campanha**, o mestre pode agora selecionar os tokens do grupo, marcar uma célula de chegada e conferir a distribuição antes de confirmar.

A primeira versão aceita destinos 2D e funciona apenas enquanto não há combate nem preparação de iniciativa. A posição escolhida é reservada ao primeiro token; os demais ocupam espaços livres próximos, levando em conta seus tamanhos. A transferência é reposicionamento, não caminhada: não percorre o mapa nem dispara efeitos de movimento. Montarias e cavaleiros precisam ser separados antes da transferência. No destino, a elevação volta a zero e os tokens saem do estado subaquático; luzes presas aos tokens os acompanham.

O Host recalcula a prévia antes de mover os tokens originais e ativar a nova cena no mesmo patch. Uma posição ocupada, prévia desatualizada ou combinação sem espaço não deixa efeito parcial. Trocar de cena sem mover tokens continua disponível. Não há migração de campanha.
