# 0295 — Pacotes ativos de regras da campanha

## Contexto

A biblioteca local instalada não deve replicar livros inteiros em rascunhos
ou no snapshot multiplayer. O motor do Host e os clientes precisam consultar
as mesmas regras nativas quando o mestre habilita uma revisão.

## Decisão

Cada campanha guarda apenas descritores das revisões ativas (origem, versão,
contagem, bytes e hashes de fragmentos). A preparação roda em worker, gera
JSON de regras nativas em fragmentos de até 512 KB e usa o AssetStore
endereçado pelo conteúdo. Não inclui suplementos, referências brutas,
metadados privados, imagens ou programas de automação. Até 16 origens,
50 mil registros e 128 MB de regras ativas; cada revisão até 64 MB.

O Host valida os fragmentos, identidade, contagem, limites e referências
antes do Intent content.enable_package. O estado e a autorização de
downloads incluem os hashes apenas enquanto o pacote está ativo. O jogador
baixa os fragmentos ausentes pelo protocolo de assets existente, verifica
hashes e schemas e somente então recebe a visão atualizada. O mesmo ocorre
na entrada da mesa e na reabertura da campanha. Falhas não produzem um
catálogo parcialmente utilizável.

A precedência do catálogo é SRD, definições publicadas da campanha e
regras do pacote. Edições publicadas nunca são sobrescritas ao ativar a
origem. O mestre pode desativar uma revisão (content.disable_package), mas
a operação é recusada se regras removidas forem citadas no estado vivo ou
se houver combate/ações pendentes. O arquivo instalado não é excluído.

## Consequências

As regras ativas já aparecem no compêndio, criação de personagem e consultas
do motor sem consumir o limite homebrew. O protocolo passa a 264, e o
banco de campanha ganha uma migração para os descritores. O backup de
recuperação reconhece os hashes necessários; reabrir em outra instalação
exige o cache de assets correspondente. Troca atômica de versão, cópia
portátil dos assets, metadados de ilustrações nas fichas e automações
continuam etapas posteriores. Conteúdo escolhido pelo mestre é compartilhado
somente com jogadores da mesa autenticada.
