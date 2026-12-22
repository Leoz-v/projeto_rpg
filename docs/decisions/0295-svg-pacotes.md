# 0295 - Importação segura de SVG em pacotes

## Contexto

O exportador pode referenciar ícones e ilustrações em SVG. O AssetStore
aceita imagens rasterizadas, nunca documentos XML executáveis. Um ícone
de fallback compartilhado por várias magias não deve desaparecer.

## Decisão

Na instalação, o worker valida primeiro o SHA-256 do SVG original e
rasteriza arte vetorial estática para PNG transparente com
@resvg/resvg-wasm 2.6.2. O módulo WASM não recebe fontes locais nem
resolução de arquivos ou URLs. Documentos ativos, entidades XML, HTML,
imagens incorporadas e referências externas são rejeitados.
O SVG é limitado a 1 MiB, dimensões originais de até 16384 e saída de até
1024 pixels por lado. O cache usa o SHA-256 do PNG resultante e a
biblioteca mantém a associação com o caminho indexado original.

Instalar novamente uma revisão não altera regras ou metadados da origem:
somente atualiza a associação de assets verificados, sem rebaixar uma
imagem já suportada. O mestre pode atualizar arte da revisão ativa
pela operação da nota 0293. Assim os pacotes existentes não precisam
ser removidos, recriados ou reexportados.

## Alternativas descartadas

Servir SVG bruto no protocolo vtt-asset ou inseri-lo no DOM expõe
superfícies desnecessárias; converter no worker mantém o contrato de
assets rasterizados e a segurança do renderer.

## Consequências

Nenhuma mudança de protocolo ou do esquema de regras é necessária.
A dependência WASM é distribuída sem modificações, sob sua licença
MPL-2.0, com origem e licença incluídas nos recursos do aplicativo.
A licença dos arquivos do projeto permanece a mesma.
Formatos não compatíveis continuam sinalizados na biblioteca.
