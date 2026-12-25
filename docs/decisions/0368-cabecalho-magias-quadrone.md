# 0368 — Cabeçalho das fichas de magia Quadrone

## Contexto

Na referência Tidy Quadrone (`379920345`, `SpellSheet.svelte` e `Sidebar.svelte`), o retrato fica na moldura lateral, o símbolo da escola ocupa o canto direito ao lado do nome e círculo, e as listas de classe aparecem abaixo da identidade. A origem da magia de um ator é informação distinta das classes cujo catálogo contém a magia.

## Decisão

Usar o mesmo cabeçalho React para as fichas de consulta, rascunho e referências de PC/NPC. O emblema usa os SVGs existentes, com tooltip e rótulo em pt-BR; o truque conserva o círculo zero e o NPC conserva o círculo efetivo do bloco, distinguindo-o do círculo da definição. A barra lateral de magia tem espaço para o retrato enquadrado. Em edição autorizada de rascunho, clicar na arte (inclusive no ícone substituto) abre o seletor existente; em consulta, abre a prévia da imagem. Não se altera o retrato, a arte ou as permissões de outros tipos de ficha.

A projeção local `SpellPresentation.classNames` resolve as listas declaradas pela magia no catálogo efetivo, sem inferir classes a partir do ator nem traduzir nomes de conteúdo. A origem da referência continua separada na barra lateral; rascunhos preservam a apresentação do nível, escola e classes válidos mesmo enquanto outro campo está incompleto. Não há alteração de schema persistido, protocolo de rede, regras de conjuração ou recursos do personagem.

## Validação

Testes de projeção e fluxo Electron cobrem a ficha do Compêndio, o rascunho com arte publicada, a referência de personagem e a referência de NPC com círculo efetivo diferente.
