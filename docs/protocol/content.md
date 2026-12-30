# Conteúdo, homebrew e pacotes do Studio

Parte do [protocolo de rede](../network-protocol.md), seção 3. As regras gerais (coordenadas, ids e recusas) estão lá.

## Rascunhos de definições de itens (versão 134, nota 0187)

Na versão 306, o texto de uma descrição compartilhada pode ocupar até 32.000 unidades UTF-16. A primeira linha contém o tipo (Magia, Item ou Característica), dois-pontos, espaço e título de até 256 caracteres, seguida de linha vazia e conteúdo. O primeiro parágrafo pode listar campos descritivos, um por linha. O autor continua identificado. Fórmulas explícitas permitem ao leitor solicitar uma rolagem manual própria com a visibilidade indicada. A marcação de spoiler só oculta o trecho na interface. Mensagens comuns continuam limitadas a 2.000 unidades.

Desde o protocolo 298 (nota 0357), itens, magias, talentos e características declaradas aceitam `chatDescription` opcional de até 2.000 unidades UTF-16. O campo é puramente descritivo, não executa efeitos. O compartilhamento explícito usa `chat.message`; a projeção de um item não identificado emprega a descrição alternativa de identificação, sem revelar o texto de chat verdadeiro.

Desde o protocolo 297 (nota 0356), a definição nativa de equipamento e item maravilhoso sem base ou consumo aceita `lootType` (art, gear, gem, junk, material, resource, trade, treasure) e `lootSubtype` opcional de até 100 caracteres; saque mundano também aceita raridade narrativa. O Host preserva esses campos em criação, substituição, publicação e revisão. A classificação não substitui o tipo físico, não concede efeito mágico e não muda instâncias. Bugigangas legadas sem categoria são classificadas como junk.

Somente o mestre pode criar, alterar ou excluir rascunhos de itens homebrew. `item_definition.create` recebe `{ definition: Item }`, validado pelo schema nativo; o identificador deve começar com `homebrew_` e não colidir com o compêndio nem com outro rascunho. O Host atribui UUID e revisão 1. `item_definition.patch` recebe `{ draftId, expectedRevision, patch }` com nome, descrição e detalhes de arma (categoria, dano, alcance, versátil, maestria); propriedades não mapeadas são recusadas. `item_definition.replace` recebe `{ draftId, expectedRevision, definition: Item }`; id de conteúdo e tipo são imutáveis. `item_definition.remove` recebe `{ draftId, expectedRevision }`. Revisão divergente ou regra inválida recusa a operação. Máximo de 40 definições com 16.000 caracteres JSON cada. O estado opcional `itemDefinitionDrafts` é persistido no banco da campanha e filtrado de snapshots e patches dos jogadores. Rascunhos não entram no compêndio executável, não alteram instâncias e não têm efeito em rolagens; publicação e interface ficam para a próxima etapa.

## Publicação inicial de itens homebrew (versão 135, nota 0188)

`item_definition.publish` recebe `{ draftId, expectedRevision }`, exclusivamente do mestre. Valida novamente o conteúdo, rejeita IDs em uso e move atomicamente o rascunho para `publishedItemDefinitions`. O catálogo publicado é público, persistido e acrescentado ao SRD somente na campanha atual; não modifica o SRD. Até 20 registros de 4.000 caracteres JSON. Nesta etapa, só armas mundanas com dano simples de 1 a 20 dados por fórmula, sem munição nem efeitos, e equipamentos sem consumo, serviços, referências ou automação. Os registros publicados são imutáveis; não há remoção ou alteração de definições usadas por instâncias. Rascunhos continuam privados. A interface de edição ainda não foi ligada a este intent.

## Cura e proteção homebrew (versão 136, nota 0190)

O patch de rascunho aceita `healing: { dice, temporary }` e `armorClassBonus: 1..3`, exclusivamente para o perfil nativo correspondente. Cura de um alvo, consumo de uma unidade, fórmula de 1–20 dados com bônus opcional de 1–50; sem escala, duração, área, cargas ou outras partes. Anéis e itens maravilhosos podem publicar um único bônus fixo de CA sem predicado, com ativação equipada ou sintonizada sem restrições adicionais. Sem variantes, referências, conjuração ou invocações. A ficha Tidy traduz apenas a configuração canônica, rejeitando campos adicionais. O motor existente executa os efeitos. Publicação permanece imutável.

## Conjuração homebrew com cargas (versão 137, nota 0191)

O patch `chargedCasting: { spellId, cost, max, regainDice }` admite uma magia SRD (`magic_missile`, `hold_person`, `fireball`), custo e máximo inteiros de 1 a 10, custo <= máximo, recuperação ao amanhecer 1d4/1d6/1d8 com bônus opcional de 1 a 3. O Host confere a magia no compêndio. Somente varinha, bastão ou cajado sintonizado, sem efeitos adicionais, variantes, consumo, escalonamento ou destruição na última carga. Usa a CD e o ataque nativos de quem conjura; preserva Concentração e a autorização existente. O saldo pertence à instância. A publicação continua imutável.

## Usos ofensivos homebrew (versão 138, nota 0192)

O patch `combat` aceita a parte nativa de dano direto, salvaguarda (atributo, CD fixa 1–40, metade ou nenhum dano no sucesso), ou ataque (corpo a corpo/distância, bônus fixo −5 a +20). Um alvo, uma fórmula de dano limitada, um consumível mundano por uso; sem área, efeitos, condições, escalonamento ou referências. O tipo de atividade não muda pelo patch. O Host executa rolagens e propõe dano ao mestre pelo fluxo existente. A ficha Tidy aceita somente a projeção canônica de cada atividade. Publicação continua imutável.

## Efeitos passivos compostos homebrew (versão 139, nota 0193)

O patch `passiveEffects` substitui o conjunto de 1–6 efeitos passivos nativos em anéis e itens maravilhosos equipados ou sintonizados. Bônus fixos de CA, iniciativa e salvaguardas de 1 a 3; resistência/imunidade a dano e imunidade a condição (exceto exaustão). Somente CA admite predicado raso `wearingArmor` ou `wieldingShield`. Sem duplicatas por destino, conflito resistência/imunidade, scripts, referências, duração, condições arbitrárias ou efeitos desativados. A ficha Tidy traduz o grupo de modificações para o conjunto nativo e o Host valida novamente. Itens publicados continuam imutáveis.

## Efeitos temporários homebrew (versão 140, nota 0194)

O patch `timedBuff` contém `duration` (Até o início do próximo turno ou Até o fim do próximo turno) e `effects` (1–6 efeitos do perfil passivo 0193). Apenas poção consumível, uma parte buff, sem opção ou referência externa. A atividade Utilidade da ficha Tidy vincula o grupo de efeitos local e declara alvo próprio. O Host exige quem usa no combate, valida alvo e capacidade antes de consumir, e grava a expiração nativa `until` pelo próximo turno. O efeito não acumula; pode ser removido antes e termina com o combate. Não altera o comportamento dos itens SRD.

## Atividades compostas homebrew (versão 141, nota 0195)

`timedBuff` pode incluir `healing` (fórmula limitada e indicador de PV temporários), exclusivamente no perfil composto: uma parte de cura seguida de um buff com duração por turno, um alvo próprio em combate. A atividade Cura vincula o grupo de efeitos e o Host usa `inSequence` para resolver as partes em uma mudança atômica; consome uma unidade. O perfil de ataque, dano ou salvaguarda aceita 1–3 partes de dano nativas, resolvidas pela mesma rolagem/fluxo de proposta. Não aceita combinações arbitrárias, novos alvos ou novos tipos de partes.

## Avanços fixos homebrew (versão 142, nota 0196)

O patch `advancement` permite um manual maravilhoso consumível de uso próprio, uma parte `permanent`. Até dois pontos de aumento fixo de atributos no total, teto 20, e até duas proficiências de perícia distintas. A ficha Tidy projeta dois grupos de progressão de nível 0, sem escolhas pendentes; o Host valida o conjunto. Só o mestre aplica o manual, pois jogadores podem adicionar itens do catálogo. O ganho fica em ajustes nativos permanentes e consome uma unidade; não modifica a construção ou os atributos derivados diretamente. Não há talentos, escolhas, referências, progressão de classe ou especialização neste perfil.

## Revisão de definições publicadas (versão 143, nota 0197)

`item_definition.revise` (publishedId, expectedRevision, patch de nome/descrição) é exclusivo do mestre, valida novamente a publicação, incrementa a revisão e mantém o ID e as regras. `item_definition.fork` (publishedId, expectedRevision) cria uma cópia privada com nova identidade e revisão 1, sujeita aos limites normais de rascunho/publicação. Alterações mecânicas só são publicadas nessa nova identidade. Instâncias, cargas, efeitos e referências anteriores permanecem com o item original. Não remove definições existentes. A imutabilidade mencionada nas notas anteriores se refere às regras, não ao texto após esta versão.

## Armaduras mundanas homebrew (versão 144, nota 0198)

O patch `armor` edita armaduras de categoria fixa, com CA base leve 11–14, média 12–16, pesada 14–18, limite de DES média 0–3, FOR mínima pesada 1–20 e desvantagem em Furtividade. Escudo: bônus CA 1–3. A publicação exige `activation: equipped` e efeitos nativos canônicos (`set_base_ac` ou `flat_bonus`, mais desvantagem opcional na armadura). Sem efeitos extras. O motor aplica treinamento, requisitos e equipamento; revisão mecânica de item publicado usa nova identidade.

## Ferramentas mundanas homebrew (versão 145, nota 0199)

`tool` no patch de definição contém categoria nativa e atributo. Ferramentas carregadas, sem efeitos, com texto Utilize e lista de fabricação limitados podem ser publicadas. Tidy traduz artisan/game/music/kit para as categorias nativas. Possuir ferramenta não concede proficiência. Uso e fabricação específicos continuam sujeitos ao mestre e aos contratos existentes, sem nova rolagem automática.

## Equipamento mágico homebrew fixo (versão 146, nota 0200)

A publicação aceita `magic_item` de categoria weapon ou armor com um único item físico SRD permitido e ativação equipped. Armas têm bônus iguais de ataque e dano de 1 a 3; armaduras e escudos têm um bônus de CA de 1 a 3. Sem variantes, sintonização, cargas, uso, referências homebrew ou efeitos adicionais. O item físico e os bônus são resolvidos pelo motor nativo, inclusive quando o inventário omite o item base único. O Host recusa base incompatível. A criação/substituição do rascunho usa o contrato nativo existente; não há edição mecânica de itens publicados nem novos campos de patch nesta etapa.

## Pergaminho homebrew fixo (versão 147, nota 0201)

A publicação aceita uma única variante consumível de pergaminho, de círculo 0–9, com raridade, CD e bônus de ataque da tabela SRD, sem efeitos, usos ou conjuração adicionais. A magia é selecionada na entrada do inventário, com `variantId` e `spellId` já existentes. `item.read` e a autorização de leitura continuam nativas. A versão muda porque clientes antigos recusariam essas definições publicadas nos snapshots.

## Arma homebrew de munição (versão 148, nota 0202)

Armas à distância com alcance explícito e propriedades `ammunition` e `range` podem referenciar exclusivamente `arrows`, `bolts`, `sling_bullets`, `needles` ou `firearm_bullets`. O campo opcional `details.ammunition` de `item_definition.patch` confirma a referência existente, sem alterá-la. O consumo continua manual, conforme nota 0116; não há novo intent de ataque ou controle de munição.

## Restauração homebrew (versão 149, nota 0203)

Uma poção consumível carregada pode ter uma única parte `restore`, sem duração, cargas, área ou outros efeitos, para um alvo. Condições permitidas: `blinded`, `deafened`, `paralyzed`, `poisoned` (distintas); `exhaustion: true` opcional remove a Exaustão conforme o comportamento SRD existente. Pelo menos uma condição ou Exaustão. O Host executa `item.use` e consome a unidade; nenhum novo intent.

## Recuperação de espaço homebrew (versão 150, nota 0204)

Uma poção consumível carregada pode ter uma única parte `recover_slot`, `maxLevel` inteiro 1–3, sem efeitos, duração, cargas ou área adicionais. `item.use` exige alvo próprio; o Host recupera o maior espaço gasto elegível, inclusive pacto conforme a regra nativa. Sem espaço elegível a ação é recusada sem consumo. Nenhum novo intent.

## Óleo de arma homebrew (versão 151, nota 0205)

Poção consumível carregada com uma única parte `buff`, dois bônus iguais de ataque/dano de arma 1–3, sem opções, restrita a arma própria corpo a corpo não mágica cortante ou perfurante. `item.use` exige alvo próprio, combate e `weaponId` elegível; expira no início do próximo turno. Reaplicar o mesmo óleo renova; outro bônus de arma temporário já ativo impede aplicar o óleo homebrew. Nenhum novo intent.

## Invocação homebrew fixa (versão 152, nota 0206)

Consumível maravilhoso carregado com uma única opção SRD (`cat`, `owl`, `rat`, `raven`, `wolf`), quantidade 1, alcance 30 ft, iniciativa após o invocador, `vanish`, `withSummoner`, máximo ativo 1 por fonte/invocador. Duração de 1 hora acompanhada pelo mestre, sem expiração automática. `summon.place` valida proprietário, posição, opção e limite antes de consumir a unidade; `summon.dismiss` mantém autorização nativa. Nenhum novo intent.

## Restauração de NPC por consumível homebrew (versão 153, nota 0208)

`npc.inventory.action` aceita `use.restore` com `instanceId` da raiz e a revisão já exigida. Apenas o mestre ou dono de NPC independente, vivo e capaz de agir pode usar o perfil de restauração homebrew validado. Remove as condições definidas e Exaustão opcional de si mesmo, sem alterar PV, e consome uma unidade. A mesma resolução de condições dos personagens é reutilizada. A consulta IPC de itens anuncia `npcCapabilities.restoration` somente para esse perfil.

## Catálogo de conteúdo (versão 165, nota 0232)

O estado `content` substitui `itemDefinitionDrafts` e `publishedItemDefinitions`. É um registro por UUID: `{ id, kind, status, revision, definition, artwork? }`, com `kind` entre `item`, `species`, `background`, `feat`, `class`, `subclass`, `spell`, `creature`, `trap`, `hazard` e `affliction`, `status` `draft` ou `published` e `definition` validada pelo schema do motor daquele tipo. O Host sempre tem o catálogo (vazio quando não há conteúdo). Travas gerais no lugar dos perfis de publicação: id com prefixo `homebrew_`, até 256.000 caracteres JSON por definição, 1.000 entradas e 4.000.000 caracteres no total, até 100 dados por expressão e termos fixos até 1.000, em qualquer campo.

- `monster.edit_variant` ({ tokenId, expectedMonsterId, expectedRevision, definition }): somente o mestre, fora de combate e sem ataques/salvaguardas pendentes. Valida a revisão do bloco publicado (null para SRD), publica uma nova variante homebrew e vincula somente o token selecionado na mesma transação. Mantém PV, tamanho físico, recursos, inventário, condições e diário da instância.
- O bloco de criatura aceita `saveProficiencies` (252, booleano por salvaguarda), `skillProficiencies` e `skillAbilities` (258, treinamento 0/0,5/1/2 e atributo por perícia), e `toolTraining` (259, lista única de até 100 `{ toolId, proficiency, ability? }`). Totais publicados continuam prioritários; treinamento não é inferido dos números. A referência de ferramenta precisa ser um item do tipo `tool` publicado no compêndio. Os campos são opcionais em blocos anteriores.
- `content.enable_package` (`{ package, expectedRevision?, migrationDigest? }`) e `content.disable_package` (`{ revision }`): somente mestre. Descritores em `SessionState.compendiumPackages` contêm revisão SHA-256, origem, título, versão, contagem, bytes e hashes dos fragmentos JSON de regras. A ativação valida os fragmentos e referências; jogadores baixam os hashes autorizados antes de receber a visão que depende das regras. A desativação recusa dependências vivas e não exclui a revisão instalada. Nota 0295. Para trocar a revisão da mesma origem, informe a revisão ativa esperada; a troca é atômica, recusa combate, ações pendentes e mudanças ou remoções de regras em uso. Nota 0299. O descritor do pacote pode ter dependencies (origem, revisão SHA-256, tipo e ID do destino); a revisão exata provedora deve permanecer ativa e o Host confere o destino em seus fragmentos. Nota 0300. Quando há migração de itens em uso, o mestre confirma migrationDigest (SHA-256 do plano); o Host recalcula e aplica a revisão e as mudanças de inventário de uma vez, ou recusa tudo. Nota 0301. O mesmo migrationDigest confirma criaturas migráveis: preserva instâncias e modelos de encontro, valida usos gastos e recalcula a exploração após a troca. Nota 0302. Para personagens, migrationDigest confirma a derivação prospectiva, preservando escolhas, dano, gastos e preparação; novas escolhas pendentes ou perdas recusam a troca. Nota 0303.
- `content.override` (`{ expected, content, artwork? }`): somente o mestre. Primeira edição da definição existente no SRD ou em pacote ativo; confirma a definição original completa, mantém tipo e id e grava uma revisão publicada local, com origem explícita SRD ou Studio (namespace, revisão e título). Recusa alteração concorrente ou origem inexistente. A campanha usa sua revisão no lugar da entrada de origem, sem duplicá-la ou alterar arquivos do SRD/pacote. Usa as mesmas verificações de referências, imagens e impacto de itens publicados.
- `content.clone` (`{ kind, sourceId, id }`): somente o mestre. Clona a definição efetiva publicada com um novo id homebrew e arte disponível para a campanha; cria um rascunho separado, não altera a origem nem referências existentes.
- `content.create` (`{ content: { kind, definition } }`): cria um rascunho com revisão 1. O id não pode existir no SRD nem em outra entrada do mesmo tipo da campanha.
- `content.import_batch` (`{ entries: [{ kind, definition }] }`): somente mestre. Até 1.000 definições e 4.000.000 caracteres no total. Cria os rascunhos em uma revisão, preserva definições idênticas e recusa toda a unidade diante de duplicatas, referências inválidas no catálogo prospectivo ou conflito com conteúdo existente. Não publica registros. Nota 0293.
- `content.update` (`{ id, expectedRevision, content, artwork? }`): troca a definição inteira; tipo e id são imutáveis; preserva metadados de origem de revisões locais. Vale para rascunhos e para publicados (escolha do usuário, 14/12/2026): a ficha é derivada, então os personagens que usam a entrada se recalculam. Num item publicado, o mesmo patch ajusta as cópias da mesa à definição nova (inventários de personagens e NPCs, estoques de grupos, cargas de veículos e encontros salvos, com a revisão de cada registro); mudar o tipo do item, ou trocar escudo por armadura, é recusado (nota 0248). Arte opcional: hash de imagem verificada no Host; omitir conserva, `null` remove. Apenas a mudança de arte não recalcula regras ou inventários. O registro transmite o campo `artwork?` somente a quem recebe o próprio registro; a imagem segue o protocolo de assets (nota 0345). `item_definition.revise` e `item_definition.fork` continuam valendo (nota 0197).
- `content.publish_batch` (`{ entries: [{ id, expectedRevision }] }`): somente mestre; publica todos os rascunhos selecionados na mesma revisão, após validar as referências no catálogo prospectivo inteiro. Rejeita duplicatas, revisões desatualizadas ou falta de dependência; não publica parcialmente. Nota 0294.
- `content.publish` (`{ id, expectedRevision }`): publica o rascunho, mantendo a revisão. As referências precisam existir no SRD ou entre os publicados: as magias, os itens base e as criaturas de um item; a classe de uma subclasse. Cada tipo acrescenta as suas junto com o seu editor.
- `content.remove` (`{ id, expectedRevision }`): exclui um rascunho. Conteúdo publicado não é excluído.

Todos são exclusivos do mestre. Os jogadores recebem só as entradas publicadas: no snapshot, `content` traz apenas elas; nos patches, a publicação chega como `add` em `/content/<id>` e as operações de rascunhos são descartadas. As intenções `item_definition.*` continuam com os mesmos dados e passam a gravar entradas `kind: 'item'` no catálogo, com os limites e as travas acima no lugar dos anteriores (40 rascunhos, 20 publicados e os perfis de publicação). O compêndio da campanha acrescenta ao SRD todas as entradas publicadas, por tipo. No banco da campanha, cada entrada é uma linha da tabela `content`; a migração leva os itens das colunas antigas para ela.

## Efeitos da campanha (versão 260, nota 0290)

O estado `mapEffects` (ausente até o primeiro uso) tem `effects` (registro por UUID: `{ id, revision, name, scene, effect }`, com `effect` do schema `MapEffect` e `scene` entre `token`, `sphere`, `cone`, `line`, `cylinder` e `cube`, só para a prévia), `uses` (lista de `{ kind: 'spell' | 'weapon', contentId, effectId }`) e `sounds` (registro por SHA-256: `{ name }`). Limites: 200 efeitos, 1.000 vínculos e 100 sons. O `source` de um som do efeito aceita `mix:`, `file:` ou `asset:<sha256>`.

- `map_effect.create` (`{ name, scene, effect }`) e `map_effect.update` (`{ id, expectedRevision, name, scene, effect }`): o nome não se repete, e os sons `asset:` precisam estar em `sounds`.
- `map_effect.remove` (`{ id, expectedRevision }`): remove também os vínculos.
- `map_effect.use` (`{ kind, contentId, effectId }`): liga uma magia ou arma do compêndio da campanha; `effectId: null` volta ao automático.
- `effect_sound.add` (`{ sha256, name }`): o arquivo precisa estar no Host e ser MP3, OGG, WAV ou FLAC pelo conteúdo. `effect_sound.remove` (`{ sha256 }`): recusado enquanto um efeito o usa.

Desde a versão 261 (nota 0291), `effect` aceita `advanced` opcional: `{ main, layers }`, com `main` mostrando ou escondendo o efeito principal e até 12 camadas `{ kind, name, place, moment, delay, duration, matter, color, blend, opacity, fade, from, to, grain, count, spin, rise, sound }` do schema `EffectLayer`. `kind` é `glow`, `ring`, `smoke`, `particles`, `rays`, `lightning` ou `sigil`. As camadas somam até 240 peças (`count`), e os efeitos da campanha, até 1.000.000 de caracteres JSON. Os sons `asset:` das camadas seguem as mesmas regras dos demais.

Todos são exclusivos do mestre. O Host anota o efeito na hora: `mapEffect` (UUID) no `effect` do `spell_cast` e no `attack_roll` de uma arma, retirado quando o jogador não sabe quem atacou. Os jogadores recebem em `mapEffects` só os efeitos em uso e os sons deles, com nomes genéricos e `uses` vazio. `AssetChunk.mime` passa a aceitar `audio/mpeg`, `audio/ogg`, `audio/wav` e `audio/flac`; `AssetUploadChunk` continua só com imagens.

- Os fragmentos da revisão ativa podem incluir metadados opcionais de arte associados às regras do próprio fragmento. O Host autoriza o download dos hashes de imagens de pacotes ativos; imagens de pacotes apenas instalados não são autorizadas. A atualização de arte da mesma revisão é aceita somente se as regras permanecerem idênticas. Nota 0296.

- O intent `studio.reference` (somente mestre) materializa páginas de diário, rola tabelas declarativas limitadas ou cria rascunhos de personagem. Resultados de tabela são gravados no campo opcional `tableResult` da rolagem de chat, respeitando a visibilidade já existente. Nota 0297.
