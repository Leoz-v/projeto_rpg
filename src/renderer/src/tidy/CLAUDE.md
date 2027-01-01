# Fichas (Tidy 5e Sheets, Quadrone)

Leia também o [`AGENTS.md`](AGENTS.md) desta pasta: fidelidade ao original e licenças das artes.

O código, CSS e assets da ficha Quadrone ficam em `src/renderer/src/tidy/`. O VTT compila e testa a ficha junto com o renderer, sem pacote, bundle separado ou pin do fork ([decisão 0215](../../../../docs/decisions/0215-tidy-no-renderer.md)).

- `src/renderer/src/components/TidySheetHost.tsx` integra as fichas. O Host valida as `Intent` e controla regras, permissões e persistência; os contratos ficam em `src/shared/`.
- Testes de ferramenta são derivados no motor e rolados pelo Host pelo mesmo fluxo de `roll.d20`; a perícia relevante é contextual (nota 0236).
- Fichas de personagem usam `characterId`; fichas de monstros usam a identidade do token selecionado, não o ID do compêndio.
- Os fluxos de ficha, inventário e NPCs, o catálogo homebrew do mestre e a preparação diária do Druida estão documentados nas [decisões do projeto](../../../../docs/decisions/) (0153–0215).

## Fichas de NPC

- A leitura autorizada apresenta o bloco, as anotações e o inventário, sem controles de jogo. A busca no compêndio fica reservada ao mestre (nota 0403).

- **Edição do bloco de NPC:** a ficha React usa o bloqueio de edição da Quadrone; o mestre salva uma variante publicada da campanha vinculada apenas ao token selecionado, fora de combate, sem alterar a definição original nem o estado de combate da instância (nota 0274). Biografias públicas são separadas das privadas e seguem a identificação precisa do NPC (nota 0281). Diário paginado usa o editor React compartilhado, com revisões, ordem e visibilidade por página (nota 0282). Salvaguardas e perícias preservam totais publicados; treinamento e atributos de perícias são declarados no bloco (notas 0279 e 0286). Ferramentas usam treinamento declarado ou inventário da instância e testes autorizados pelo Host (nota 0287).
- **Grimório de NPC:** usa a mesma apresentação de catálogo e tabelas React da ficha de personagem, com usos, CD, bônus, círculo e ações do bloco; sem espaços ou preparação fictícios (nota 0275).
- **Cabeçalho de NPC:** proficiência e XP do bloco; CA, deslocamentos e sentidos efetivos do token pelo Host; descanso, retrato independente da ficha (modo Token usa a imagem do mapa, nota 0280) e PV individuais (máximo efetivo com ajuste temporário separado, nota 0283) e Dados de Vida do bloco no descanso curto (nota 0284) e concentração autorizados pelo Host; salvaguardas contra a morte e lealdade manual opcional (privada ao mestre) por token para PdMs importantes (nota 0276).

## Fichas de item e de magia

- **Fichas de item (Quadrone):** edição de definições nativas e apresentação de cópias distinguem dados de regras, recursos de inventário e aparência. Detalhes e cabeçalho dão acesso aos controles da instância; prosa compartilhada segura e efeitos legíveis são reutilizados nas fichas de atores. A identificação é do mestre; a aparência de uma cópia identificada pode ser editada pelo dono autorizado do personagem, com validação do Host e de acesso à imagem (nota 0362).
- O contrato Studio mantém alvos anteriores ao atualizar a árvore de schemas (nota 0363).
- A edição de rascunhos usa um único editor com campos físicos diretos, o chat formata itens como cartões de regras e o inventário agrupa pela classificação visível, preservando o inspetor da instância quando muda de seção (nota 0364).
- O editor localiza campos, opções e erros de validação em pt-BR, inclusive alvos parametrizados; nomes e conteúdo importado permanecem no idioma de origem e os códigos do motor não mudam (nota 0365).
- As fichas de magia usam cabeçalho comum com emblema da escola, círculo base/efetivo, listas do catálogo e retrato editável em rascunhos autorizados; a origem do conjurador continua separada. Referências vivas preservam a origem exata, mostram publicação e recursos reais, e o preparo reutiliza o painel revisionado do Host. As abas Detalhes e Atividades usam o layout compacto Quadrone, componentes e suprimentos nativos em linha, e tabela de partes da resolução com configuração adicional (nota 0368).
- A conjuração tem seletores nativos de quantidade/unidade, condição textual e duração limitada; o modo texto personalizado preserva os valores de origem e o motor lê as grafias inglesas nativas, incluindo unidades abreviadas do Studio; a validação de reação usa alcance exato em pés e a edição explícita sincroniza durações reconhecidas com concentração, e Metamagia/áreas compartilham a interpretação estrita de segundos inteiros; editor, filtros de magias, ações e tooltips compartilham a projeção textual de tempo de conjuração. Referências de magias distinguem organização local da definição: o mestre abre o editor de uma entrada publicada ou de origem SRD/Studio, gravando revisão local com o mesmo id; clonar cria um rascunho separado (notas 0369 e 0370).
- As atividades das referências vivas de magia abrem a conjuração completa pelo fluxo existente do personagem/NPC; usos, tempo e fórmulas usam colunas responsivas e projeções sem novos custos ou regras (nota 0371).
- A seção Alvos edita a quantidade nativa de cada parte e o acréscimo por círculo; Área de efeito expõe formas, dimensões em pés, origem e múltiplos gabaritos suportados, sem criar outro modelo de alvo (nota 0372).
- O limite de 20 alvos/aplicações é validado em todos os círculos e patamares; áreas múltiplas da mesma parte podem ser posicionadas separadamente, com seleção unificada, duração compartilhada e resolução sem duplicação. O cilindro continua usando a projeção horizontal; altura é descritiva (nota 0373).
- A aba Efeitos das magias edita as declarações das próprias partes de resolução (condições, bônus, escolhas, escalas e gatilhos), sem documentos de efeito independentes. Fichas de referência PC/NPC/Compêndio mostram as mesmas declarações com origem, duração e resumo; não há aplicação, transferência ou supressão fictícias (nota 0374).
- As referências de magias de atores mostram atributo, CD, ataque, método e reservas reais com recuperação. Conjurar de uma linha de classe ou concessão mantém as rotas e atributos daquela origem; escolher sem origem usa a preferência revisionada existente. As reservas continuam compartilhadas segundo o motor e o Host (nota 0375).
- Referências NPC e Compêndio compartilham cartões de magia pelo chat nativo, sem conjuração; cartões da biblioteca mostram escola/ritual/concentração e o primeiro editor preserva a imagem da entrada original (nota 0376).
- O menu do cabeçalho centraliza as ações de definição de magias sem ocupar a coluna lateral; a fonte distribuída atende ambos os temas, e referências PC/NPC exibem a descrição alternativa de chat em seção própria (nota 0377).
- A gramática de conjuração também projeta valores conhecidos em pt-BR nos campos de leitura, atividades, efeitos e biblioteca, preservando as strings canônicas e condições; o editor identifica quantidade/unidade e conserva os decimais de origem (nota 0378).

## Ficha de encontro

- **Ficha de encontro (Quadrone):** classe de dificuldade e orçamento do grupo de referência, estatísticas publicadas e editor visual da composição/variantes/posições no modo edição. O Host continua responsável pela colocação, sorteio e saque; o resumo de tokens existentes não muda identidades nem recursos ([nota 0330](../../../../docs/decisions/0330-ficha-encontro-composicao.md)).
- Pré-rolagem de quantidades por fórmula e retrato independente com asset verificado ([nota 0331](../../../../docs/decisions/0331-encontro-quantidades-retrato.md)).
- Aba de combate própria, preparação com pré-rolagem, inclusão, visibilidade e eventos sem token ([nota 0332](../../../../docs/decisions/0332-ficha-encontro-combate.md)).
- Planos persistentes por variante com iniciativa anterior à colocação e remapeamento dos membros ([nota 0333](../../../../docs/decisions/0333-planos-de-combate.md)).
- Ações dos membros, referências e PV individuais preparados antes de colocar tokens ([nota 0334](../../../../docs/decisions/0334-pv-membros-encontro.md)).
- Inventário do tesouro com metadados de estoque, ações por entrada, moedas e apresentação configurável ([nota 0335](../../../../docs/decisions/0335-tesouro-ficha-encontro.md)).
- Resumo e descrição privados independentes, edição/cópia na aba própria e distribuição de saque pelo cabeçalho; XP permanece orçamento de encontro, não saldo de progressão ([nota 0336](../../../../docs/decisions/0336-resumo-descricao-encontro.md)).
- Tabela de membros com seções e colunas responsivas, pins locais e estatísticas efetivas autorizadas do NPC ([nota 0337](../../../../docs/decisions/0337-preferencias-membros-encontro.md)).
- Arraste de criaturas do Compêndio adiciona à composição salva ou ao rascunho, sem criar tokens ([nota 0338](../../../../docs/decisions/0338-arraste-criaturas-encontro.md)).
- Layout de combate compartilhado entre plano e combate ativo com preferências locais e ordem autoritativa preservada ([nota 0339](../../../../docs/decisions/0339-layout-combate-encontro.md)).
- Marcadores vinculados reservam posições da variante e são substituídos atomicamente pelos tokens reais sem duplicar iniciativas ([nota 0340](../../../../docs/decisions/0340-marcadores-vinculados-encontro.md)); comparação e diferenças restantes em [auditoria de paridade](../../../../docs/encounter-sheet-parity.md).
