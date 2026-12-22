# 0291 — Biblioteca instalada e publicação em grupo

## Contexto

O limite de homebrew não é um limite de tamanho de livro. A prévia
e importação em rascunhos não devem colocar todos os registros no estado
multiplayer. A publicação de classes e magias também pode exigir ciclos.

## Decisão

- O mestre pode publicar rascunhos selecionados em uma única revisão
  (content.publish_batch, protocolo 261). O Host valida revisões, IDs e
  referências no catálogo prospectivo, sem aplicar parcialmente.
- A biblioteca local de revisões imutáveis vive em studio-compendium.db,
  com migrações SQLite próprias, índice de busca e coleções. A instalação
  roda no worker de prévia, relê os arquivos e confere a impressão digital
  antes de gravar. Repetir a mesma revisão é idempotente. Versões diferentes
  coexistem, sem substituir dados nem edições da campanha.
- Registros nativos e referências ficam disponíveis na biblioteca, com
  detalhes de diário, tabela e inventário em texto inerte. O mestre pode
  copiar seleções com fechamento transitivo das dependências por meio
  da importação atômica existente. Só a seleção ocupa o limite homebrew.
- A instalação verifica o SHA-256 das imagens indexadas e a assinatura de
  PNG/JPEG/WebP e usa o cache de assets existente; outros formatos são
  preservados como metadados, nunca servidos diretamente. O limite inicial
  de bytes de imagem por instalação é 2 GB. A prévia de imagens é local.
- Programas de automação são preservados de forma inerte, sem execução.

## Consequências

Uma biblioteca maior que o limite homebrew já pode ser instalada,
pesquisada e usada seletivamente. Ainda não é uma biblioteca habilitada
automaticamente por campanha, não sincroniza todos os pacotes aos jogadores
e não aplica imagens nas fichas ou tokens importados. A sincronização
autorizada e a persistência de revisões ativas pela campanha são posteriores.
