# 0397 — Miniaturas 3D dos tokens

## Contexto

Os mapas 3D só tinham a peça padrão (nota 0396). O grupo quer usar os próprios modelos de criaturas, e os modelos das pastas locais do editor não chegam aos jogadores.

## Decisão

- **Contrato:** o token ganha `miniature` (`model`, `scale`, `rotation`, `lift`), editado só pelo mestre em **Aparência**. `PROTOCOL_VERSION = 309` e uma coluna nova em `tokens`.
- **Arquivo:** o modelo é um asset GLB por SHA-256 (`model/gltf-binary`), baixado do Host como as imagens. `assets/glb.ts` só aceita glTF 2 com tudo embutido, até 16 MiB, 100 mil triângulos e 256 ossos, sem compressão Draco, Meshopt ou KTX2. Endereço externo é recusado: faria a tela de cada jogador buscar algo na rede.
- **Encaixe:** o modelo se ajusta à base do token pela altura ou pela largura, qualquer que seja a unidade dele; o mestre corrige tamanho, giro e altura.
- **Animação:** `render/tokenMiniature.ts` reconhece pelo nome as animações de parado e de andar, e passa de uma à outra enquanto o token desliza. Luzes dentro do arquivo são descartadas.
- **Na mesa:** a miniatura gira com o token. Morta, fica tombada e imóvel; oculta, translúcida. A vista de topo mostra o token plano. Enquanto o modelo baixa, ou se falhar, vale a peça padrão.
- **Reaproveitar:** um token novo do mesmo personagem ou monstro nasce com a miniatura do que já existe na campanha.

## Alternativas descartadas

- **Embutir criaturas no app:** aumentaria o instalador e exigiria escolher e conferir licenças.
- **Aceitar FBX e OBJ:** costumam depender de texturas em outros arquivos.
- **Jogador enviar o próprio modelo:** o envio de jogadores só aceita imagem e vídeo (nota 0379). Fica para depois, se fizer falta.

## Consequências

- Quem carrega uma luz não projeta sombra da miniatura, que taparia a própria tocha.
- Oito modelos de cerca de 600 triângulos não baixaram os quadros num computador com placa de vídeo. Sem placa, caíram de 11 para cerca de 7 por segundo.
- Se nenhum token com a miniatura restar na campanha, ela precisa ser escolhida de novo.
- A animação de ataque ainda não é usada, e não há como escolher à mão a animação de um modelo com nomes incomuns.
