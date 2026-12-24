# 0357 — Descrição alternativa de chat e ficha possuída de NPC

## Contexto

Tidy Quadrone `Tidy5eItemSheetQuadrone.svelte.ts` projeta descrição normal, não identificada e de chat nos tipos que permitem seções personalizadas. A lista de exceções contém antecedente, classe, subclasse, instalação e espécie. O motor já permite compartilhar texto no chat da mesa e rolar a partir das fichas, mas a descrição alternativa ainda não existia como dado nativo. A ficha de item de NPC também exibia apenas o resumo de capacidades, omitindo a descrição publicada.

## Decisão

`chatDescription?: string` até 2.000 unidades UTF-16 em item, magia, talento e característica declarada. O editor de definição oferece texto e prévia, publicação e revisão validam o campo. O botão explícito de compartilhar usa o chat nativo, a descrição alternativa não vazia (ou a descrição normal), e o limite de mensagem existente. Compartilhamento de magia na ficha de personagem e NPC e de característica usa a mesma alternativa. Itens não identificados enviam somente o nome e o texto de identificação alternativos, inclusive quando o mestre visualiza a definição verdadeira. Não se executam macros, HTML de Foundry ou rolagens pela descrição de chat. O conteúdo privado rascunhado não oferece compartilhamento de compêndio.

A ficha aberta da cópia de NPC consulta a definição nativa via contentTemplate por ID; listas de busca não carregam o documento completo. A projeção usa os campos publicados e a variante resolvida, preservando saldo, identidade, atividades que o NPC de fato pode executar e identificação narrativa. Não se concede ação pela aparência.

## Limites

A descrição de chat não é um sistema de mensagens estruturadas com operações de combate. Não se copiam campos de documentos Foundry sem equivalente; renome continua associação à facção. A auditoria pós-0356 registrou como diferenças seguintes: personalização de nome/descrição/arte da cópia já identificada (sem editar catálogo), bônus próprio de teste de ferramenta além de proficiência e suprimentos materiais de magia. Não se confunde com os recursos já implementados.

## Consequências

Protocolo 298; campos opcionais persistidos nos JSONs existentes. Sem novas tabelas nem regras de D&D.
