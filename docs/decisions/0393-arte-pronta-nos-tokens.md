# 0393 — Arte pronta nos tokens

## Contexto

Toda imagem de token era tratada como retrato: disco colorido, recorte circular, moldura e seta de frente. Um token já pronto ganhava uma segunda moldura, e uma figura vista de cima perdia as pontas no recorte. No 2D, imagens que não eram quadradas saíam esticadas, e as grandes, serrilhadas quando reduzidas.

## Decisão

`canvas/token-artwork.ts` lê a transparência das bordas da imagem, uma vez, e a classifica para os mapas 2D e 3D:

- **Arte pronta** (nenhum lado com mais da metade coberta): aparece inteira, sem disco, moldura nem seta. A orientação é a da própria imagem.
- **Retrato** (o resto): continua recortado no disco com moldura, agora sem deformar no 2D.

A imagem do token usa mipmaps. No 3D, a textura do retrato passa de 256 para 512 px, e a base colorida continua no chão. Morto escurece a arte e mantém o X; oculto mantém a transparência e o rótulo.

## Alternativas descartadas

- **Só uma opção manual por token:** exigiria mudar o protocolo e o banco, e reconfigurar os tokens que já existem. A escolha manual pode vir depois, como exceção à detecção.
- **Remover fundos opacos:** apagaria partes claras do desenho.
- **Mipmaps em toda imagem:** o fundo do mapa pode ser enorme e gastaria mais memória.

## Consequências

- Os tokens existentes mudam sozinhos, sem alterar o protocolo nem a campanha.
- Uma arte pronta com fundo opaco (JPEG, por exemplo) continua como retrato.
- A arte pronta sem disco não mostra no 2D a cor que separa jogadores dos demais.
- No 3D em perspectiva, a figura vista de cima fica em pé, como os retratos.
