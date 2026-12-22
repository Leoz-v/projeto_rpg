# 0295 - Arte dos pacotes ativos

## Contexto

A instalação local preserva imagens verificadas, mas as regras ativas
precisam levar a mesma apresentação às fichas, ao compêndio e ao mapa.

## Decisão

Os fragmentos de regras da nota 0294 passam a aceitar um mapa opcional de
arte por identidade de definição. São incluídos somente hashes de imagens
já verificadas e armazenadas; suplementos, caminhos locais e URLs de origem
não são transmitidos. O cliente valida que cada entrada de arte pertence
ao próprio fragmento. Um pacote ativo autoriza o acesso a essas imagens
pelo protocolo existente de assets; pacotes apenas instalados não concedem
essa autorização.

A apresentação nativa resolve imagens em consultas de compêndio, catálogos
de itens e magias, fichas de personagem e de NPC, sem alterar o motor.
Na criação de um token NPC, o Host seleciona uma variante válida a partir
do identificador do token (preserva pesos definidos na origem, sem usar o
gerador de dados de jogo). A imagem explícita do mestre tem prioridade,
e o retrato da ficha pode ser diferente da imagem do token. Alterações
posteriores de retrato não são sobrescritas.

Uma revisão ativa pode receber novos fragmentos com arte, desde que a
identidade e todas as regras permaneçam iguais. Não é uma atualização de
versão nem uma edição de conteúdo. O protocolo passa a 264.

## Consequências

Imagens são carregadas sob demanda e o snapshot continua limitado aos
descritores, não aos arquivos de imagem. A normalização de formatos não
suportados, a integração de arte das cópias homebrew e o backup portável
de todos os assets continuam etapas posteriores.
