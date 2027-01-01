# Mapas e editor 3D

Motor e editor de mapas 3D (`@pixi/3d`): terreno, líquidos, props, iluminação e estúdio do mestre.

- **Mescla do solo base 3D:** alcance, intensidade, variação de cores e escala das manchas são aparência do mapa, independentes por camada e gravados opcionalmente no snapshot. O padrão reproduz a janela RS2 10 × 10; a tabela de somas prefixadas mantém a consulta O(1), e a invalidação dos chunks respeita a janela escolhida. Presets e desfazer/refazer não alteram os materiais, revestimentos ou colisão (nota 0367).
- O Estúdio 3D usa rótulos pt-BR para materiais, formas, líquidos, modelos distribuídos e mensagens; a busca mantém os nomes originais e aceita termos em português sem acentos. Chaves e valores internos não são traduzidos (nota 0366).
- Geometria usada pelo Host: nota 0245, no guia do main. Efeitos nativos em 3D: nota 0380, no guia do renderer.
- Sem aceleração de vídeo (`softwareRendering.ts`), as cenas abrem sem oclusão de ambiente nem suavização. A cena redesenha o tempo todo, então um efeito novo por quadro pesa mesmo com ela parada (nota 0388).
- No editor, Ctrl+C copia os objetos selecionados e Ctrl+V usa a seleção principal como âncora no cursor da camada ativa. Valide e carregue o grupo inteiro antes de inserir as cópias com novos IDs e registrar uma única ação no histórico (nota 0391).
- A organização de objetos usa o principal para alinhar e nivelar, e preserva os extremos ao distribuir. Os controles de giro em Y compartilham o pivô e validam o grupo inteiro antes de mover as peças (nota 0392).
- **Peças dos tokens:** retrato em pé, de frente para a câmera, sobre um pedestal que gira com o token; arte pronta e mortos ficam deitados. Só o pedestal faz sombra: um corpo alto taparia a luz que o token carrega (nota 0396).
- **Miniaturas:** `render/tokenMiniature.ts` carrega o GLB de `token.miniature`, encaixa na base e alterna parado e andando. A peça padrão vale enquanto o modelo não chega ou se falhar (nota 0397).
- Durante o arrasto, a peça acompanha o gesto e pousa da posição atual. Shift ao soltar preserva o posicionamento livre. Em 2D e 3D, a régua em Linha iniciada numa peça controlada já planeja a rota. Quem confirma pelo botão ou por Espaço vê um salto por trecho na perspectiva e na ortográfica. O Host recebe uma única intenção `token.route` (notas 0405 e 0407).
- Aparência → Base 3D escolhe `look.baseFinish` por token. A prévia e o pedestal usam os acabamentos de `canvas/token-base-finish.ts`, com nogueira escura como padrão (nota 0406).
- Traçados (9) separa desenho e seleção por camada. `paths` guarda os pontos e as mudanças geradas para permitir ajustes depois de reabrir o mapa. Terreno, líquidos, objetos e traçado formam uma única ação reversível (nota 0399).
- O pincel automático e os traçados usam `tools/terrainAutoTiler.ts` e `tools/shapeFitter.ts` do RedSol com as 12 formas RS2. A adaptação para a grade finita fica em `tools/autoTiler.ts`.
