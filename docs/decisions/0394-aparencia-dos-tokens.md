# 0394 — Aparência dos tokens

## Contexto

A nota 0393 reconhece a arte pronta pela transparência, mas a detecção pode errar, um rosto pode ficar fora do centro e todo retrato tinha a mesma moldura redonda.

## Decisão

O token ganha `look`, opcional: estilo (automático, retrato ou arte pronta), forma (redonda ou quadrada), moldura (clássica, fina, ornamentada ou nenhuma), cor, zoom e deslocamento. O mestre e os donos do token o editam em **Aparência**, no menu do token, com prévia; o mapa só muda ao salvar. `PROTOCOL_VERSION = 308` e uma coluna nova em `tokens`.

As molduras são medidas em `canvas/token-frame.ts`, desenhadas pelo PixiJS no 2D e por canvas no 3D e na prévia. Forma, moldura e cor só valem para retratos. A arte pronta com zoom pode passar da área do token, sem mudar o espaço que a criatura ocupa.

Um token novo com a mesma imagem de outro já ajustado na campanha nasce com a aparência dele.

## Alternativas descartadas

- **Gerar uma imagem nova já recortada:** perderia o original e duplicaria arquivos a cada ajuste.
- **Guardar o ajuste no personagem ou no monstro:** não cobre tokens genéricos, e o mesmo monstro pode usar imagens diferentes.
- **Aplicar no mapa a cada movimento do controle:** enviaria muitas mudanças para toda a mesa.

## Consequências

- Campanhas antigas continuam iguais: sem `look`, vale o padrão.
- Ajustar um token não muda os que já estão no mapa com a mesma imagem.
- No 3D, a seleção continua redonda também nos tokens quadrados.
