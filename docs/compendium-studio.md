# Compendium Studio — contrato de importação (v2)

O mestre escolhe `projeto_rpg/manifest.json` gerado pelo Compendium Studio.
Em **Escolher pasta…**, também pode abrir a pasta `projeto_rpg` ou a
exportação que a contém. O leitor procura apenas essas duas posições,
sem percorrer o backup bruto. Se ambas contiverem manifesto, escolha
o arquivo desejado diretamente.
O formato não requer Foundry instalado. O app apenas lê conteúdo escolhido
pelo usuário; não distribui livros externos e não executa código de terceiros.

## Contrato

O manifesto tem `formatVersion: 2`, `id`, `title`, `version`,
`ruleset: "dnd5e-2024"`, `source` opcional e caminhos relativos para
`catalog`, `assets`, `report`, `dependencies` e `packs`.
Cada coleção declara id, título, tipo, contagem, formato (rules-engine ou
reference), caminho do array de registros e suplemento por id.
O produtor pode incluir `producer.version` e `producer.rulesSchema`;
o último identifica a versão binária do conversor por SHA-256, não garante
compatibilidade nem autentica o conteúdo. Exportações v2 antigas continuam válidas. O manifesto pode declarar
externalReferences: [{ alias, kind, namespace, sourcePack, sourceId, revision }].
Cada alias aponta para a identidade de uma regra e para a revisão SHA-256
exata de outro pacote. O provedor deve estar ativo antes do dependente.
Não há busca por nome nem conversão implícita dos documentos brutos.
A instalação registra as travas das referências utilizadas; a cópia para
rascunhos não inclui regras que dependam delas. A troca ou desativação do
provedor fica bloqueada enquanto houver dependentes ativos (nota 0300).

O catálogo associa cada id ao documento de origem (pack e id), pasta,
imagens, variantes e vínculos. A lista de assets aponta para caminhos com
hash no nome. O relatório de conversão indica registros de referência,
problemas e programas de automação opcionais.
Consulte `src/shared/compendium-studio.ts` para o schema exato.

### Extensão de contrato v1

O exportador atualizado usa `src/shared/studio-contract.ts` no bundle do
conversor. A extensão declara `contract.version`, `contract.targetSchema`,
`contract.namespace` e `contentDigest`. O alvo identifica a árvore Git de
`packages/rules-engine/src/schemas`. O leitor recusa uma revisão desconhecida
antes de ler as coleções. Pacotes v2 sem a extensão continuam sujeitos à
validação de cada definição. O alvo das extensões de fichas de item preserva os identificadores anteriores (nota 0363). Componentes materiais exclusivamente textuais não se tornam requisitos de estoque sem declaração e vínculo explícitos. Uma coleção vazia tem contagem zero, array
vazio, suplemento vazio e zero no relatório.

O resumo SHA-256 cobre o manifesto sem `contentDigest` e os pares de caminho
e SHA-256 dos JSONs referenciados, ordenados por caminho. Usa `JSON.stringify`
em UTF-8 após a leitura, mantendo a ordem das propriedades. Exclui apenas
`integrity` na raiz do relatório, acrescentado após a validação. O índice
contém os hashes das imagens, cujos bytes são verificados ao instalar.
O resumo detecta divergências sem comprovar autoria. A revisão instalada
continua usando a impressão digital local, que inclui o mapeamento nativo.

As fixtures `v2-contract` e `v2-loose` em `src/main/compendium-studio/fixtures`
cobrem as 14 coleções e uma origem solta com coleção vazia. Para reproduzir,
instale as dependências do VTT pelo lockfile e execute no Compendium Studio
`node scripts/build-converter.cjs <pasta-do-vtt> --check` e
`node scripts/contract-fixture.cjs <pasta-do-vtt> --check`. A geração usa
documentos sintéticos e dois PNGs da fixture anterior, sem Foundry.

## Prévia

- Entradas lidas em worker com timeout de 120 s e cancelamento. O IPC
  devolve apenas contagens e avisos limitados, nunca suplementos ou código.
- Até 50 mil registros e imagens, 16 MB por JSON, 64 MB de JSON no total,
  profundidade de até 64 níveis e 32 MB por imagem. Caminhos relativos
  portáteis, arquivos regulares, sem links simbólicos internos ou aliases.
- Verifica ids únicos, correspondência de contagens, origens dos suplementos,
  vínculos internos e identidade/contagem dos programas de automação.
- Compatibilidade de schema usa temporariamente o prefixo homebrew (sem
  resolver vínculos ou gravar ids). É diagnóstico, não autorização de publicação.
- A prévia informa a disponibilidade dos assets. A instalação valida os
  bytes, o formato e os hashes antes de armazenar imagens. Para magias,
  a prévia separa regras compiladas, nativas e manuais.

A fixture v2 de teste foi produzida pelo conversor Studio 01cf471b a partir
de três documentos sintéticos (equipamento, magia e diário), sem conteúdo
de livros. A evolução do contrato é testada contra essa exportação e as
alterações de produtor são opcionais.

## Estado da integração

Implementado:

- Identidade estável, mapeamento de referências e importação atômica de rascunhos.
- Biblioteca de revisões indexada, publicação em grupo e ativação por campanha
  sem aumentar os snapshots com as definições dos pacotes.
- Assets verificados, SVG nativo, navegação por pastas e ações nativas para
  páginas de diário, tabelas declarativas e rascunhos de personagem.

Pendências:

- Migração de efeitos ativos, pergaminhos e referências incompatíveis e
  ampliação dos campos de referência reconhecidos.
- Cobertura dos formatos de referência ainda não materializados, conforme a
  nota 0297.
- Ampliar a cobertura de programas com várias etapas, reações e efeitos
  persistentes, preservando a resolução única pelo Host.

## Magias e automação (nota 0319)

Em **Compêndio → Homebrew**, abra o pacote e confira os avisos da prévia.
Depois de instalar, abra uma magia na biblioteca para conferir a área, o
ataque ou a salvaguarda e o dano por círculo. Ative a revisão na campanha
para disponibilizar a regra. O personagem precisa conhecer ou receber a
magia. A conjuração usa as ações, os alvos e as rolagens normais da ficha.

| Estado | O que acontece na mesa |
| --- | --- |
| Compilada | O programa inteiro corresponde a uma regra do motor. A conjuração usa essa regra uma vez. |
| Nativa | A magia já traz uma regra válida. Um aviso indica se um programa foi ignorado e por quê. |
| Manual | O mestre resolve os efeitos descritos no texto. Nenhum passo do programa é aplicado. |

O compilador aceita uma etapa de ataque mágico, dano direto ou salvaguarda
com dano integral na falha e metade ou zero no sucesso. Aceita os gabaritos
nativos nas salvaguardas, progressão por círculo ou nível de truque, teleporte
pessoal para espaço livre visível e retaliação com salvaguarda contra a
origem do dano. A nota 0320 acrescenta interrupção e defesa. A nota 0322 cobre a interceptação elemental. A nota 0323 descreve a nova rolagem de um sucesso. A nota 0325 cobre a interrupção por círculo. Programas com
capacidades adicionais ficam de fora por inteiro.

### Cobertura das magias

Na prévia, abra **Cobertura da automação de magias**. Cada linha mostra quantos
programas de um mesmo conjunto foram compilados. A lista prioriza conjuntos
com mais programas ignorados e exibe até 100 conjuntos. Uma regra compilada
ainda precisa resolver os vínculos para ficar disponível na mesa.

Perfis conferidos no [exportador f3d3f6f](https://github.com/MOTHblank/Compendium-Studio/tree/f3d3f6f/app).
Quando a coluna de compilação indica **Não**, consulte a regra nativa e
os avisos da entrada para saber o que ainda cabe ao mestre.

| Programa v1 | Compilação | Limites |
| --- | --- | --- |
| Ataque, salvaguarda e dano direto | Sim | Um evento, até quatro parcelas. Área na salvaguarda e progressão por círculo ou truque. |
| Teleporte pessoal | Sim | Destino visível e desocupado. |
| Retaliação após dano | Sim | Salvaguarda da fonte visível que causou o dano confirmado. |
| Interrupção por salvaguarda | Sim | CON, componentes, até 60 ft, antes da resolução. Falha devolve o espaço da magia anulada. |
| Defesa contra acerto ou magia vinculada | Sim | Bônus de CA, imunidade a dano direto pelos IDs vinculados e nova conferência do acerto. |
| Interrupção por círculo ou teste de atributo | Sim | Escolha um espaço no chat. A anulação é automática se o círculo da reação igualar ou superar o da magia. Caso contrário, faça um teste de atributo de conjuração com CD 10 + círculo da magia. Os gastos originais são mantidos. Veja a [nota 0325](decisions/0325-interrupcao-por-circulo.md). |
| Interceptação elemental e dano no próximo ataque | Sim | Em combate, escolha o elemento e o espaço ou uso grátis na proposta antes da aplicação. A resistência dura até o início do próximo turno. O primeiro acerto corpo a corpo nesse turno ganha o dano extra. |
| Nova rolagem de sucesso e vantagem transferida | Sim, em combate | No mesmo turno, escolha a reação no acerto ou na salvaguarda bem-sucedida de um alvo. Para testes avulsos, o mestre informa a CD. Uma criatura diferente pode receber Vantagem por até dez rodadas. Veja os limites na [nota 0323](decisions/0323-interrupcao-de-sucesso.md). |
| Proteção contra queda e retaliação persistente | Não | Exigem acompanhar pouso ou acertos subsequentes por alvo. |
| Movimento forçado, teleporte com passageiro e deslocamento condicional | Não | Exigem validar trajetos, posições, objetos e escolhas vinculadas. |
| Cura, PV temporários, PV máximos e sentidos | Não | A regra nativa pode oferecer parte do efeito. Confira restrições de alvo e duração. |
| Transformação, aparência e retorno à vida | Não | Exigem modos, ações concedidas, observadores ou regras de recuperação. |

Para reagir, use o botão na entrada do chat que disparou a reação.
A defesa remove apenas o dano pendente de quem reagiu. Outros alvos ainda
podem reagir. Em combate a proteção termina no início do próximo turno de
quem a conjurou. Fora do combate o mestre controla a duração na ficha.

No exemplo sintético `v2-combat`, **Tidal Ring** usa uma esfera de raio
10 ft e uma salvaguarda de Destreza. O dano de frio é 2d8 no 1º círculo
e 4d8 no 3º, com metade no sucesso. A biblioteca conserva a revisão anterior
ao compilador. Para avaliar um programa antigo, reinstale o pacote e confira
a nova revisão antes de trocar a ativa.

## Importação inicial como rascunhos (nota 0293)

O mapeamento usa a identidade do módulo ou ID de exportação, pack e
documento de origem. O prefixo homebrew_cst_ seguido do hash identifica
o conteúdo independentemente da ordem, versão e ID de cada registro no
arquivo. Um arquivo solto pode ter o identificador estável em
`livro.json.studio-id`, ou `.studio-id` dentro de uma pasta de entrada.
Sem esse arquivo, renomear a origem pode mudar a identidade. Para manter
uma origem anterior, use o ID original do manifesto. O mapeamento de referências usa somente
campos conhecidos dos schemas já validados, não substituição textual.
Vínculos internos e IDs exatos do SRD são conferidos; referências ausentes,
incompatíveis e suas dependências são excluídas do plano.

O botão de importação cria somente as entradas prontas no limite de homebrew
(1.000 entradas e 4 milhões de caracteres de definições). O plano permanece
no processo main vinculado à campanha e à prévia. O Host revalida e grava
a unidade inteira; reimportar definições idênticas não duplica nem modifica.
Conflitos ou limites recusam toda a unidade. Essa ação não publica conteúdo,
não resolve dependências externas por nome e não instala imagens. A instalação
e a publicação em grupo são ações distintas, descritas abaixo.

## Biblioteca instalada e publicação em grupo (nota 0294)

A biblioteca local usa SQLite separado do catálogo da campanha. Revisões
são imutáveis e identificadas pela impressão digital dos JSONs validados e
dos registros mapeados. Durante instalação o worker relê e confere essa
impressão; os registros e as referências são indexados, com paginação de
30 entradas e busca por nome. A instalação conserva diferentes revisões e
não altera a campanha. Copiar uma seleção resolve dependências transitivas
internas na revisão instalada e utiliza a mesma transação de rascunhos do
Host. O limite de homebrew aplica-se à seleção, não à biblioteca.

A publicação em conjunto valida o catálogo completo das entradas
selecionadas, inclusive vínculos cíclicos, antes de publicar em uma revisão.

Durante a instalação, imagens indexadas com hash correto e formato
PNG/JPEG/WebP ou SVG estático validado são armazenadas no AssetStore.
O SVG conserva os bytes originais e usa as restrições da nota 0298.
O painel de detalhes trata o texto como conteúdo inerte e mostra imagens
verificadas da própria revisão em páginas de diário e resultados de tabelas.
Uma imagem ausente ou incompatível recebe um aviso. Vínculos internos
abrem a entrada correspondente. **Voltar à referência** recupera a anterior.
O painel avisa se o documento exceder os limites da prévia. A biblioteca
guarda o programa original e o diagnóstico da compilação local.

A biblioteca permite navegar pastas aninhadas, copiar páginas de texto
para diários nativos de personagens ou NPCs, rolar tabelas declarativas
com o Host e criar rascunhos de personagem com retrato e notas de origem.
Tabelas sem reposição, fórmulas dinâmicas, mídias especiais de diário e
a reconstrução completa de escolhas de personagem são pendências
(nota 0297).

## Revisar vínculos externos

Instale primeiro o pacote que fornece a regra. Na prévia do livro que depende
dela, escolha a referência ausente e a revisão provedora. Busque a entrada
pelo nome e confira sua origem e seu identificador antes de clicar em
**Vincular**. A escolha vale para todas as ocorrências desse identificador.
Use **Desfazer vínculo** para corrigir a escolha antes de instalar.

O Host recalcula a prévia sem modificar os arquivos exportados. A revisão
instalada guarda as dependências das regras liberadas. Ative a provedora
antes da dependente. Entradas com dependências externas não viram rascunhos.
Ao reabrir o arquivo original, refaça as escolhas ou declare os vínculos
no Studio para incluí-los no manifesto.

## Magias concedidas a personagens

Arrastar uma magia do compêndio para uma ficha ou adicioná-la pelo grimório
registra uma concessão declarativa do mestre. Concessões independentes de
magia não aparecem como estados de combate. No modo de edição, o mestre
pode remover a concessão pelo menu da própria linha do grimório; magias
aprendidas por classe, talento ou item continuam vinculadas à sua origem.
Ajustes com efeitos adicionais continuam editáveis na aba Efeitos.

## Remover uma revisão instalada

Na **Biblioteca de pacotes instalados**, selecione a revisão e abra
**Identidade da revisão**. Confira a versão e o identificador antes de
escolher **Remover revisão da biblioteca…**. Para apenas deixar de usar
o livro na mesa atual, escolha **Desativar**.

O Host impede a remoção se a revisão estiver ativa em alguma campanha
local ou se outro pacote instalado exigir essa revisão. Desative-a nas
campanhas indicadas e remova primeiro os pacotes dependentes. Se um
arquivo de campanha estiver indisponível, restabeleça o acesso antes
de tentar novamente. As outras revisões, as imagens em cache e os
rascunhos permanecem disponíveis.

## Pacotes ativos na campanha (nota 0295)

Em **Compêndio → Biblioteca**, escolha um livro ativo para consultar apenas
as regras daquela revisão. O seletor **Fonte** também permite combinar a
busca e a categoria com **SRD 5.2.1**, **Homebrew publicado**, **Todos os
livros ativos** ou uma revisão específica. **Campanha** reúne as publicações
locais e os livros ativos. A versão e o início do identificador distinguem
revisões com títulos iguais.

Se uma publicação da campanha substituir a regra de um livro, a entrada
aparece em **Homebrew publicado**. Se o mestre desativar ou trocar a revisão
aberta, selecione outra fonte para retomar a consulta.

O mestre pode ativar a revisão instalada. O worker gera fragmentos de
regras nativas (até 512 KB por JSON), armazenados por SHA-256. A campanha
persiste apenas os descritores, não os livros. Clientes usam a transferência
de assets autorizada da mesa e validam hash, envelope, índice, contagem e
tamanho antes de apresentar o estado que depende dessas regras. O cache
do motor usa a mesma composição para regras do Host e consultas locais.
SRD e edições publicadas da campanha conservam prioridade. Rascunhos
continuam privados. Suplementos e automações não são transmitidos. Metadados de arte por
definição acompanham os fragmentos; o Host autoriza os hashes de imagens
de pacotes ativos para busca sob demanda. Retratos, ícones, fichas e
variantes de token usam esses assets sem inserir bytes no snapshot.
Reinstalar a revisão e atualizar a arte modifica somente a apresentação,
não as regras.

A desativação conserva o pacote instalado; bloqueia a remoção enquanto
uma definição removida estiver em uso no estado atual ou houver combate
ou ações de ataque/salvaguarda pendentes. A campanha aberta em outra
instalação precisa dos fragmentos de assets, assim como os mapas existentes.
A troca explícita de revisão (nota 0299) mostra uma prévia das diferenças
nas regras e exige a revisão ativa esperada. A troca preserva os objetos
da mesa e rejeita remoções e alterações incompatíveis em uso, incluindo
dependências transitivas. Quando itens compatíveis mudam, a reconciliação
nativa ajusta as cópias em inventários e encontros após confirmação do
plano (nota 0301). A revisão e a migração são atômicas. Criaturas de identidade estável também podem receber o novo bloco, preservando PV, inventário, usos gastos, retrato e tamanho da instância; modelos de encontro conservam a pegada padrão. Mudanças incompatíveis em recursos usados, transformações e áreas ativas são recusadas (nota 0302). Classes, espécies, antecedentes, talentos e magias em fichas podem mudar se o motor validar a construção anterior e prospectiva sem perder escolhas ou reservas em uso. O mesmo plano confirmado preserva o estado e recalcula as fichas (nota 0303). A troca para uma revisão anterior usa as mesmas verificações.
Ambas as revisões permanecem instaladas. A migração das demais referências alteradas
em uso ainda não está implementada.

## Recuperar a campanha com pacotes ativos (nota 0305)

Com ao menos um pacote ativo, o mestre abre **Sessão** e escolhe
**Exportar campanha com pacotes ativos**. Salve em um arquivo novo
`.vttbackup`. Ele contém o estado privado da mesa, os descritores das
revisões ativas, as regras jogáveis e a arte referenciada por essas regras.
Guarde a cópia em local privado. A exportação falha se algum desses arquivos
estiver ausente ou corrompido.

Em **Hospedar mesa**, escolha **Restaurar cópia de recuperação…**, abra
o arquivo e confira as revisões e a lista de mídias ausentes. **Criar cópia**
grava uma campanha independente. A mesa pode usar os pacotes imediatamente,
mesmo sem a biblioteca original. Para navegar pelos documentos de referência
ou gerar outros rascunhos, instale o pacote de origem na biblioteca local.

Imagens avulsas, fundos de mapas, cenas e sons que não sejam arte dos pacotes
continuam dependendo do cache local. A cópia não inclui credenciais. O JSON
de emergência continua disponível se o salvamento falhar e depende do cache
local também para os fragmentos das regras.
