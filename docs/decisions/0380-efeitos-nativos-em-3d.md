# 0380 — Efeitos nativos em 3D e prévia 3D no estúdio

## Contexto

No mapa 3D (`Map3DView`), os efeitos de ataques e magias (`CombatFx`) eram desenhados como camada 2D sobreposta na `hudLayer` via projeção `FxLens`. Isso causava cinco problemas práticos na visão inclinada:

1. A subida (`rise`) das camadas avançadas subtraía de `y`, deslizando a camada pelo chão no eixo Z em vez de subir verticalmente em `+Y`.
2. O halo circular (`brush.ring`) dos círculos mágicos (`sigil`) era um sprite plano voltado para a tela, descolando das linhas projetadas no chão.
3. Camadas de solo presas a tokens (`sigil`, `ring`) eram desenhadas em espaço de tela 2D sobre o retrato, em vez de apoiadas no chão em volta da base do token.
4. Por viver na `hudLayer`, nenhum efeito respeitava oclusão de profundidade por paredes/objetos 3D nem recorte pela névoa de guerra.
5. O Estúdio de efeitos só exibia prévia em 2D plano, sem permitir conferir o resultado em 3D.

## Decisão

- **Backend 3D nativo (`canvas3d/render/fxRenderer3d.ts`):** `FxBrush` aceita um `FxSink3d` opcional e passa a separar elevação vertical (`lift`, aplicada em 2D como `-y` e em 3D como `+Y`) de orientação de plano (`ground` no plano XZ vs. `air` no espaço 3D). No mapa 3D (`TokenRenderer3d`), `FxRenderer3d` desenha as mesmas chamadas do pincel diretamente sob `sceneMgr.overlayRoot` em quatro malhas dinâmicas (`hazeQuads`, `inkTris`, `lightQuads`, `shineTris`) com `depthTest: true`, `depthMask: false` e modos `normal`/`add`. Os números de dano e avisos (`combatFx.labels`) permanecem na `hudLayer` acima da névoa.
- **Recorte pela visão (`fxVisionClipBit`):** os quatro materiais 3D amostram `fog3d.surfaceVisionTexture` e recortam fragmentos em células fora da visão atual dos jogadores (preservando a visão geral do mestre).
- **Âncoras 3D por token (`FxAnchor.map`):** tokens informam posição/raio em unidades do mapa mais `groundY` e `bodyY`, permitindo que `sigil`, `ring` e ondas de solo fiquem apoiados no chão (`groundY + 0.07`) enquanto projéteis, golpes e partículas flutuam na altura do corpo e sobem pelo eixo `+Y`.
- **Prévia 3D no Estúdio (`canvas3d/render/effectStage3d.ts`):** o Estúdio de efeitos ganha a opção **Visão 3D** (com câmera orbital e opção **Parede** para testar oclusão de profundidade), reutilizando exatamente o mesmo `CombatFx` + `FxRenderer3d` da mesa e preservando o instante do relógio ao alternar entre 2D e 3D.

## Alternativas descartadas

- **Manter os efeitos na `hudLayer` 2D e simular profundidade na CPU:** não recortaria corretamente por paredes, relevo nem névoa de guerra e exigiria duplicar projeção de polígonos.
- **Reescrever os efeitos separadamente para 3D:** quebraria a paridade entre 2D, 3D e o Estúdio de efeitos.

## Consequências

Sem mudança em `PROTOCOL_VERSION` nem no banco da campanha. Os efeitos 2D (`MapStage` e prévia 2D do estúdio) permanecem inalterados e garantidos pela suíte existente (`effect-presets.test.ts`). O palco 3D do estúdio é carregado sob demanda ao ativar a visão 3D.
