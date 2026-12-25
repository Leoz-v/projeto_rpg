# 0367 — Mescla do solo base configurável

## Contexto
O terreno usa a média RS2 de materiais de transição suave em uma janela quadrada de 10 × 10 células (deslocamentos -4 a +5 em cada eixo). A cor HSL ponderada pela crominância e os parâmetros de variação resultantes são calculados uma vez por célula, por meio da tabela de somas prefixadas de materiais autorais. Uma mancha pequena de outro solo pode ficar visualmente diluída.

## Decisão
Expor no pincel Solo base os controles Alcance (1–21 células por eixo) e Intensidade (0–100%), com as predefinições Sem mescla (1, 0%), Sutil (3, 50%), Natural (5, 100%), Clássico RS2 (10, 100%) e Difuso (17, 100%). O alcance altera a janela de consulta, não o pincel; a intensidade interpola entre o pigmento/variação do material local e o resultado RS2. Alcance 1 ou intensidade 0 desabilita a mescla; 100% no alcance 10 mantém exatamente o resultado anterior. Revestimentos de formas definidas continuam sem essa mescla.

A aparência é propriedade do mapa e pode ser independente entre Superfície e Interior. A configuração opcional `underlayBlend: { windowSize, strength }` no snapshot de cada terreno é normalizada na leitura, omitida quando clássica e preservada ao exportar, salvar e carregar o mapa. O formato de dados anterior continua válido; não há alteração de IDs, geometria, colisão, protocolo de sessão ou regras. As versões atualizadas dos clientes usam o mesmo documento para renderizar a aparência.

## Consequências
A janela variável continua usando uma consulta O(1) à mesma tabela de somas prefixadas; ajustar o alcance não reconstrói a tabela. A pintura invalida apenas os chunks que dependem da janela ativa; alterar a configuração invalida os chunks da camada, sem refazer a geometria auxiliar de alturas. Os controles são reversíveis no histórico e alteram a aparência de toda a camada, inclusive as áreas já pintadas. Ao desfazer/refazer, a interface é atualizada após finalizar a transação para refletir as revisões e botões corretos.
