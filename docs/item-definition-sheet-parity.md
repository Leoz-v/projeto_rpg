# Paridade das fichas de definição Quadrone

Referência: [Tidy 5e Sheets `37992034572c9e3fad13cd12cd8905af092f7b5c`](https://github.com/kgar/foundry-vtt-tidy-5e-sheets/tree/37992034572c9e3fad13cd12cd8905af092f7b5c/src/sheets/quadrone/item). Foram comparados os 13 componentes de ficha, `tabs/Item*DetailsTab.svelte`, os controles de descrição, os cabeçalhos de quantidade/cargas/recarga e as tabelas de atividades, progressão e efeitos. A ficha React de personagem do VTT é referência para rótulos, controles, permissões e dados derivados.

O objetivo é paridade para os dados e operações que **existem no VTT**, não portar o sistema de documentos do Foundry ou introduzir uma segunda implementação de regras. As fichas deste trabalho usam React/TypeScript e os schemas nativos; o Host valida e salva as alterações com revisão.

## Cobertura

| Ficha Tidy | Equivalente nativo e edição | Diferenças sem equivalente direto |
| --- | --- | --- |
| Arma | Categoria, tipo de ataque, dano, versátil, alcance, munição, maestria, propriedades, custo, peso e efeitos; referências ao catálogo | Proficiência é derivada do personagem; uma definição não tem dono, quantidade ou saldo de usos. |
| Equipamento | Armadura/escudo, CA e limite DES declarados, força, sintonização, propriedades numéricas e mágicas por efeitos, item base e variantes | Propriedades/identificação de documento e overrides de proficiência do Foundry não são campos da definição. |
| Consumível | Uso declarativo e suas partes, alvos, consumo, cargas máximas, dados de recuperação, magias, variantes e efeitos | Sem saldo de cargas de instância na definição; sem editor genérico de regras arbitrárias de recuperação ou destruição do Foundry. |
| Ferramenta | Categoria, atributo, ação Utilizar, fabricação, peso, custo e efeitos | Proficiência/override de personagem e uso consumido por instância não são propriedades da definição de ferramenta. |
| Saque | Bugiganga nativa (`gear.trinket`), com número da tabela; demais equipamentos comuns mantêm sua classificação nativa | Não há taxonomia independente de saque (gema, arte, mercadoria etc.) em `ItemSchema`. |
| Magia | Círculo, escola, listas de classe, conjuração, alcance, duração, componentes, ritual, concentração, área, resolução, reação, invocação e transformação declarativas | Preparação e espaços pertencem à ficha do conjurador; componentes materiais não são o subsistema de suprimentos do Foundry. |
| Talento | Categoria, repetibilidade, pré-requisitos, concessões, efeitos e escolhas | Sem documentos de encantamento de item e flags próprias do Foundry. |
| Classe | Dado de Vida, atributos principais, requisito de multiclasse, conjuração, concessões iniciais/multiclasse e níveis | Nível atual/gasto de DV derivam da ficha e do descanso, não da definição. |
| Subclasse | Classe de origem e concessões por nível | Conjuração adicional só quando representável nos efeitos e concessões nativos. |
| Espécie | Tipo, tamanhos, deslocamento, sentidos e concessões por nível | Não atribui automaticamente opções de progressão que o personagem ainda não escolheu. |
| Antecedente | Atributos, talentos e proficiências com nomes, concessões e escolhas por nível | Equipamento inicial só quando existe como regra nativa; não há documento arbitrário de equipamento inicial do Foundry. |
| Instalação | Ficha de Bastião instalado e modelos reutilizáveis; ordem, estado, ajudantes, defensores, recompensa, custo, prazos e notas | Ocupantes são contagens nativas, não atores individuais nem limites de ocupação por documento; sem área em quadrados/crafting genérico do Foundry. |
| Renome | Ficha de associação a facção, pontuação e patente; GM edita associação revisionada existente | Não existe um item independente de modificador de renome; não se cria cópia no inventário. |

## Comportamento de edição

- `ContentWorkspace` abre as sete famílias de definição do motor em `TidyItemSheet`, com edição, prévia, salvar/descartar, conflitos de revisão, validação e publicação; `NativeDefinitionFields` e `NativeDeclarationEditor` apresentam cada propriedade real em sua seção. A definição não se confunde com uma instância possuída.
- Progressão por nível e concessões, fórmulas/tipos de atividade e efeitos são configuráveis nos limites do schema. Atividades nomeadas de uso, ativação, custo em unidades/cargas e variantes compartilhando a reserva real do item são suportadas (nota 0349). Materiais do inventário, espaços de magia/Pacto e recursos da ficha também podem ser consumidos atomicamente (nota 0350). Cada atividade pode ter máximo independente, recuperação integral ou parcial no descanso curto/longo ou amanhecer e ajuste pelo mestre (0351). A reserva pertence à cópia, não à definição ou às cargas compartilhadas. NPCs também executam atividades compatíveis da sua cópia, com custos reais de material, usos limitados do bloco, cargas, usos independentes e recuperação (0352); espaços de magia e Pacto não existem na ficha de NPC. Seletores de referência usam nomes do catálogo e respeitam IDs; efeitos de proficiência distinguem as categorias e exibem o alvo efetivamente concedido.
- As vistas de consulta mostram somente campos informados e abas de configuração que o tipo realmente possui, preservando zero e falso. Opções não escolhidas não são apresentadas como concessões aplicadas. O editor mantém campos opcionais acessíveis mesmo quando vazios.
- Descrição oferece copiar, editar e pré-visualizar a ênfase de texto nativa (mesmo renderer da biografia); não executa HTML ou links/macros de Foundry. Arte própria de definição é opcional e publicada com a referência validada de asset; não se expõe a arte de um rascunho aos jogadores.
- Controles usam os padrões Quadrone existentes; não há dependência Svelte ou alteração das regras de D&D.

## Limites gerais

Não há paridade literal com o Foundry: descrições alternativas para chat, enriquecimento por UUID/documento, documentos de atividades/efeitos/avanços com flags e macros arbitrárias e overrides de proficiência editáveis por instância não são trocados por campos fictícios. A identificação narrativa da instância (notas 0347–0348) já permite nome/descrição alternativos e revelação pelo mestre em personagens, NPCs, recipientes e estoques coletivos; não é sigilo de protocolo. A ficha de definição não substitui as operações reais de inventário, preparação de magia, recursos consumidos e cálculo da ficha. Mantêm-se as limitações da importação de conteúdo e do formato portátil de regras descritas na nota 0345. Essas diferenças são de modelo do VTT, não controles esquecidos.

Decisões: [0341](decisions/0341-edicao-nativa-definicoes.md), [0342](decisions/0342-configuracao-declaracoes-quadrone.md), [0343](decisions/0343-apresentacao-fichas-itens.md), [0344](decisions/0344-fichas-instalacoes-renome.md), [0345](decisions/0345-arte-definicoes-conteudo.md), [0346](decisions/0346-revisao-fichas-definicoes.md), [0347](decisions/0347-identificacao-itens.md), [0348](decisions/0348-identificacao-estoques.md), [0349](decisions/0349-atividades-itens.md), [0350](decisions/0350-consumo-recursos-atividades.md), [0351](decisions/0351-usos-independentes-atividades.md), [0352](decisions/0352-atividades-itens-npc.md).
