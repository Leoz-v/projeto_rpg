# 0294 - Materialização das referências do Compendium Studio

## Contexto

O formato v2 preserva diários, tabelas, modelos de atores e pastas, mas
esses registros não são definições do motor. Uma biblioteca instalada
precisa permitir seu uso sem executar documentos Foundry ou despejar
dados privados no estado da campanha.

## Decisão

O mestre navega as pastas de origem pela hierarquia do catálogo local (com
índice por pasta). A interface distingue referências utilizáveis de
referências incompatíveis.

As ações leem a revisão instalada no Host, validam o formato e enviam um
intent limitado, somente para o mestre:

- Diário: copia páginas de texto, em ordem, ao diário nativo de personagem
  ou NPC; divide páginas longas sem perder texto, inclui nomes de vínculos
  resolvidos e informa vínculos não resolvidos. A operação é atômica e
  respeita os limites do diário; visibilidade privada por padrão.
- Tabela: aceita fórmulas numéricas limitadas com intervalos distintos ou
  pesos positivos explícitos. O Host usa o RNG do motor e grava a rolagem
  auditável com o resultado escolhido no chat, público ou secreto. Não
  executa scripts nem concede itens automaticamente.
- Modelo de personagem: cria um rascunho nativo editável com o retrato
  verificado, dono escolhido e notas de origem. Não copia valores finais
  para atributos-base, recursos gastos, permissões, itens sem vínculo nem
  escolhas de progressão que o motor não consiga reconstruir.

O protocolo passa a 264; a biblioteca local ganha índice de pastas
(migração 3). Não é necessário ativar a revisão de regras para utilizar
uma referência instalada, e nenhuma referência inteira é publicada.

## Alternativas descartadas

Tratar um documento Foundry como ficha final ou executar sua fórmula
arbitrária violaria a autoridade do motor. Uma rolagem no renderer
também não poderia ser auditada ou filtrada pelo Host.

## Consequências

O histórico e os diários usam a persistência normal da campanha.
Não há compartilhamento implícito do pacote instalado. Páginas especiais
e imagens internas de diário permanecem referências, e tabelas sem
reposição, com fórmulas dinâmicas ou faixas sobrepostas são sinalizadas
como incompatíveis. NPCs com bloco válido usam o bestiário; modelos de
outros tipos e reconstrução completa de personagem ainda requerem
mapeamento declarativo e dependências revisadas.
