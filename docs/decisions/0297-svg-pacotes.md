# 0297 - Suporte nativo a SVG estático

## Contexto

Ícones e ilustrações vetoriais de pacotes também são usados como retratos
e tokens. Rasterizar a cada instalação perde a representação original.
O AssetStore precisa aceitar SVG diretamente sem executar conteúdo ativo.

## Decisão

O AssetStore valida o XML integral, usando um parser com namespaces e
uma lista de elementos vetoriais estáticos. Rejeita scripts, entidades
externas, HTML, animações, eventos, recursos externos e raster incorporado.
O tamanho é limitado a 1 MiB e as dimensões declaradas são limitadas.
O hash e os bytes originais ficam intactos: a imagem é servida por
vtt-asset:// com MIME image/svg+xml, nosniff e política CSP com sandbox.
Não se injeta SVG no DOM; as telas continuam carregando imagens por URL.

O protocolo passa a 266 e permite SVG tanto em downloads quanto uploads
validados pelo Host. O worker do Compendium Studio verifica o hash da
origem e usa o mesmo AssetStore. Reinstalar uma revisão atualiza somente
associações de arte verificadas; não precisa remover o pacote ou mudar
as regras. Se uma instalação de desenvolvimento tinha rasterizado o
ícone, reinstalá-lo e atualizar a apresentação da revisão troca a referência
pelo hash original do SVG.

## Alternativas descartadas

A rasterização para PNG introduzia uma dependência WASM e eliminava a
representação vetorial. Servir XML arbitrário também não é aceitável.
A validação de documentos estáticos e a CSP preservam o formato e
evitam executar conteúdo importado.

## Consequências

PNG, JPEG, WebP, áudio e mapas JSON continuam suportados. SVG estático
serve diretamente para compêndio, retratos, tokens e mapas 2D/3D sem
alterar os esquemas de regras.
