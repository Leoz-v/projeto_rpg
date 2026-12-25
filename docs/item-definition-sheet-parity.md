# Paridade das fichas de definição Quadrone

Referência: [Tidy 5e Sheets `37992034572c9e3fad13cd12cd8905af092f7b5c`](https://github.com/kgar/foundry-vtt-tidy-5e-sheets/tree/37992034572c9e3fad13cd12cd8905af092f7b5c/src/sheets/quadrone/item). Foram comparados os 13 componentes de ficha, `tabs/Item*DetailsTab.svelte`, os controles de descrição, os cabeçalhos de quantidade/cargas/recarga e as tabelas de atividades, progressão e efeitos. A ficha React de personagem do VTT é referência para rótulos, controles, permissões e dados derivados.

O objetivo é paridade para os dados e operações que **existem no VTT**, não portar o sistema de documentos do Foundry ou introduzir uma segunda implementação de regras. As fichas deste trabalho usam React/TypeScript e os schemas nativos; o Host valida e salva as alterações com revisão.

## Cobertura

| Ficha Tidy | Equivalente nativo e edição | Diferenças sem equivalente direto |
| --- | --- | --- |
| Arma | Categoria, tipo de ataque, dano, versátil, alcance, munição, maestria, propriedades, custo, peso e efeitos; referências ao catálogo | Proficiência é derivada do personagem, com exceção por instância de arma (0354); uma definição não tem dono, quantidade ou saldo de usos. |
| Equipamento | Armadura/escudo, CA e limite DES declarados, força, sintonização, propriedades numéricas e mágicas por efeitos, item base e variantes | Treinamento por instância de armadura e escudo (0354); propriedades e identificação de documento do Foundry não são campos da definição. |
| Consumível | Uso declarativo e suas partes, alvos, consumo, cargas máximas, dados de recuperação, magias, variantes e efeitos | Sem saldo de cargas de instância na definição; sem editor genérico de regras arbitrárias de recuperação ou destruição do Foundry. |
| Ferramenta | Categoria, atributo, ação Utilizar, fabricação, peso, custo e efeitos | Proficiência por instância (0355), incluindo meia proficiência e especialização; não é propriedade da definição de ferramenta. |
| Saque | Oito categorias de saque, subtipo declarado, raridade, preço, peso, bugigangas e filtro do Compêndio (0356). | Propriedade mágica usa o tipo nativo `magic_item`, não um marcador de apresentação. |
| Magia | Círculo, escola, listas de classe, conjuração, alcance, duração, componentes, ritual, concentração, área, resolução, reação, invocação e transformação declarativas | Preparação e espaços pertencem à ficha do conjurador; componentes materiais não são o subsistema de suprimentos do Foundry. |
| Talento | Categoria, repetibilidade, pré-requisitos, concessões, efeitos e escolhas | Sem documentos de encantamento de item e flags próprias do Foundry. |
| Classe | Dado de Vida, atributos principais, requisito de multiclasse, conjuração, concessões iniciais/multiclasse e níveis | Nível atual/gasto de DV derivam da ficha e do descanso, não da definição. |
| Subclasse | Classe de origem e concessões por nível | Conjuração adicional só quando representável nos efeitos e concessões nativos. |
| Espécie | Tipo, tamanhos, deslocamento, sentidos e concessões por nível | Não atribui automaticamente opções de progressão que o personagem ainda não escolheu. |
| Antecedente | Atributos, talentos e proficiências com nomes, concessões e escolhas por nível | Equipamento inicial e escolhas condicionais agora usam as concessões físicas nativas (0353); sem documento arbitrário de Foundry. |
| Instalação | Ficha de Bastião instalado e modelos reutilizáveis; ordem, estado, ajudantes, defensores, recompensa, custo, prazos e notas | Ocupantes são contagens nativas, não atores individuais nem limites de ocupação por documento; sem área em quadrados/crafting genérico do Foundry. |
| Renome | Ficha de associação a facção, pontuação e patente; GM edita associação revisionada existente | Não existe um item independente de modificador de renome; não se cria cópia no inventário. |

## Comportamento de edição

- `ContentWorkspace` abre as sete famílias de definição do motor em `TidyItemSheet`, com edição, prévia, salvar/descartar, conflitos de revisão, validação e publicação; `NativeDefinitionFields` e `NativeDeclarationEditor` apresentam cada propriedade real em sua seção. A definição não se confunde com uma instância possuída.
- Progressão por nível e concessões, fórmulas/tipos de atividade e efeitos são configuráveis nos limites do schema. Atividades nomeadas de uso, ativação, custo em unidades/cargas e variantes compartilhando a reserva real do item são suportadas (nota 0349). Materiais do inventário, espaços de magia/Pacto e recursos da ficha também podem ser consumidos atomicamente (nota 0350). Cada atividade pode ter máximo independente, recuperação integral ou parcial no descanso curto/longo ou amanhecer e ajuste pelo mestre (0351). A reserva pertence à cópia, não à definição ou às cargas compartilhadas. NPCs também executam atividades compatíveis da sua cópia, com custos reais de material, usos limitados do bloco, cargas, usos independentes e recuperação (0352); espaços de magia e Pacto não existem na ficha de NPC. Concessões de equipamentos e moedas podem ser declaradas em qualquer fonte de progressão, inclusive opções e níveis; a ficha exibe o lote adquirido para entrega única pelo mestre (0353). Seletores de referência usam nomes do catálogo e respeitam IDs; efeitos de proficiência distinguem as categorias e exibem o alvo efetivamente concedido.
- A ficha da instância de arma, armadura ou escudo permite ao mestre escolher herdar o treinamento, treinado ou não treinado. O motor aplica a exceção ao ataque, maestria, CA de escudo e penalidades de armadura existentes, sem alterar a categoria ou a definição publicada (0354).
- As vistas de consulta mostram somente campos informados e abas de configuração que o tipo realmente possui, preservando zero e falso. Opções não escolhidas não são apresentadas como concessões aplicadas. O editor mantém campos opcionais acessíveis mesmo quando vazios.
- Descrição de chat alternativa é editável para itens, magias, talentos e características declaradas (0357). O compartilhamento usa o chat nativo; um item não identificado envia apenas seu nome/descrição alternativos inclusive pelo mestre. A ficha de item de NPC consulta a definição real pelo ID, não somente um resumo de capacidades.
- Descrição oferece copiar, editar e pré-visualizar a ênfase de texto nativa (mesmo renderer da biografia); não executa HTML ou links/macros de Foundry. Arte própria de definição é opcional e publicada com a referência validada de asset; não se expõe a arte de um rascunho aos jogadores.
- Prosa reutilizável de ficha (0358): títulos, listas, parágrafos, negrito, itálico e cópia em texto puro. A barra `SheetProseEditor` reutiliza a formatação de seleção nas definições, cópias, biografias de PC/NPC e descrição do encontro. Controles usam os padrões Quadrone existentes; não há dependência Svelte ou alteração das regras de D&D.

## Revisão final da referência (até 0363)

Releitura das treze abas `Item*DetailsTab.svelte`, `ItemDescriptionsTab.svelte`, `ItemName.svelte`, `ItemChargesSummary.svelte`, `ItemRechargeSummary.svelte` e do contexto `Tidy5eItemSheetQuadrone.svelte.ts`. A lista abaixo registra as operações implementadas e as diferenças de modelo que permanecem:

| Diferença observada | Estado nativo |
| --- | --- |
| Descrição alternativa para chat e compartilhamento da ficha | Implementados em 0357 para itens, magias e talentos/características, usando o chat da mesa. |
| Nome, descrição e imagem particular da cópia identificada | Implementado em 0358: nome, descrição e arte da cópia identificada, sem alterar definição, recursos ou ID. O dono de personagem pode editar a aparência identificada (0362). |
| Bônus próprio de teste da ferramenta e alcance explícito da arma | Implementado em 0359: bônus inteiro declarado na ferramenta e alcance corpo a corpo explícito na definição, usados pelo motor e Host para PC/NPC. |
| Tipo/subtipo dos consumíveis | Implementado em 0360: nove tipos, subtipos válidos de munição/venenos e filtro nativo do Compêndio. Não modifica as mecânicas de consumo existentes. |
| Componentes materiais de magia, custo/estoque/consumo | Implementado em 0361: materiais explicitamente vinculados ao catálogo, quantidade, valor do lote, reutilização ou consumo e saldo real; Host valida e gasta atomicamente. Componentes textuais legados e foco/bolsa sem requisito declarado continuam conduzidos pela mesa. |
| Instalações de bastião e renome | O modelo nativo usa contagens, ordens e associação a facção. Campos de estoque de instalação, ocupantes individuais e documento de renome do Foundry não têm equivalência direta. |
| Efeitos e atividades | As declarações e recursos implementados são executáveis. Documentos arbitrários, UUIDs, macros, encantamentos/flags do Foundry e efeitos de outras extensões não são apresentados como controles executáveis. |

## Acabamento da interação
- Detalhes recebe os controles de quantidade, estado, identificação e aparência da cópia; a descrição permanece voltada à leitura. Cabeçalho navega ao campo físico e permite copiar o nome; atalho junto à arte abre a personalização. A revisão do estoque de NPC não perde a identidade da ficha do item ou sua aba durante a consulta do bloco atualizado.
- Seções de descrição recolhíveis, formatação reutilizável ampliada e prévia segura; efeitos declarativos de itens e atores são descritos em linguagem legível. Preferências de abas respeitam o usuário sem esconder campos de edição indispensáveis (0362).
- O dono autorizado pode personalizar uma cópia identificada no inventário e em recipientes do personagem; identificação continua reservada ao mestre. O Host exige autorização e valida o arquivo.
- O alvo do contrato Studio foi atualizado para a árvore atual, mantendo os alvos anteriores. Pacotes textuais continuam legados (0363).

## Usabilidade após a revisão (0364)

- Rascunhos de qualquer tipo físico abrem a mesma ficha de regras nativas. Campos básicos são diretos, com controles de custo/moeda, dano, alcance e propriedades integrados e barra de ação persistente; revisão de texto de publicado usa a aba Descrição.
- O compartilhamento usa cartão de regras no chat, com título, formatação segura e expansão da descrição. O inventário apresenta classificação, raridade e descrição visíveis da cópia, sem expor a definição oculta; reservas independentes e cargas continuam distintas. Revelar um item pode mudar sua seção sem fechar sua ficha.
- Não há novo schema, protocolo, licença ou alteração de permissões.

## Cabeçalho de magia (0368) e editor de conjuração (0369)

A ficha de definição e as referências de PC/NPC compartilham retrato editável no rascunho, emblema da escola, círculo base e efetivo do bloco, listas reais de classe e origem separada. As referências acompanham o estado vivo, exibem publicação, métodos de conjuração, reserva de Pacto e usos/recuperação, e permitem preparar na janela por meio da seleção revisionada existente. As seções de ações e magias são independentes. Os símbolos licenciados do projeto substituem os glifos externos do D&D; não há documento Foundry vinculado nem antimagia autoritativa. Os controles de conjuração, atividades e efeitos da definição seguem o modelo nativo, não os documentos do Foundry. Tempo de conjuração, alcance e duração agora usam quantidade e unidade, condição/gatilho e duração limitada em controles próprios. Texto personalizado mantém expressões não representáveis, o estoque e os componentes são os campos nativos existentes, e as strings de regras permanecem em inglês. Os seletores reconhecem as unidades do Studio e condições aninhadas; concentração sincroniza apenas durações reconhecidas em edição explícita. Validação de reação aceita grafias equivalentes de pés, não expressões qualificadas.

## Limites gerais

Não há paridade literal com o Foundry: enriquecimento por UUID/documento, documentos de atividades/efeitos/avanços com flags e macros arbitrárias não são trocados por campos fictícios. O override de ferramenta e teste da cópia identificada no inventário principal estão disponíveis (0355). O NPC conserva seus controles próprios de proficiência e equipamento. A identificação narrativa da instância (notas 0347–0348) já permite nome/descrição alternativos e revelação pelo mestre em personagens, NPCs, recipientes e estoques coletivos; não é sigilo de protocolo. A ficha de definição não substitui as operações reais de inventário, preparação de magia, recursos consumidos e cálculo da ficha. Mantêm-se as limitações da importação de conteúdo e do formato portátil de regras descritas na nota 0345. Essas diferenças são de modelo do VTT, não controles esquecidos.

Decisões: [0341](decisions/0341-edicao-nativa-definicoes.md), [0342](decisions/0342-configuracao-declaracoes-quadrone.md), [0343](decisions/0343-apresentacao-fichas-itens.md), [0344](decisions/0344-fichas-instalacoes-renome.md), [0345](decisions/0345-arte-definicoes-conteudo.md), [0346](decisions/0346-revisao-fichas-definicoes.md), [0347](decisions/0347-identificacao-itens.md), [0348](decisions/0348-identificacao-estoques.md), [0349](decisions/0349-atividades-itens.md), [0350](decisions/0350-consumo-recursos-atividades.md), [0351](decisions/0351-usos-independentes-atividades.md), [0352](decisions/0352-atividades-itens-npc.md), [0353](decisions/0353-concessoes-equipamento.md), [0354](decisions/0354-treinamento-instancia.md), [0355](decisions/0355-proficiencia-ferramenta-instancia.md), [0356](decisions/0356-classificacao-saque.md), [0357](decisions/0357-descricao-chat-ficha-item.md), [0358](decisions/0358-aparencia-copia-e-prosa-quadrone.md), [0359](decisions/0359-bonus-ferramenta-alcance-arma.md), [0360](decisions/0360-classificacao-consumiveis.md), [0361](decisions/0361-suprimentos-materiais-magias.md), [0362](decisions/0362-acabamento-fichas-itens.md), [0363](decisions/0363-contrato-studio-fichas-itens.md).

- **Magias (0368):** cabeçalho e retrato Quadrone, Detalhes com linhas e componentes nativos, suprimentos do estoque em linha, e Atividades com partes de resolução em tabela compacta, menu contextual e configuração adicional. Mantém dados e regras nativas.
