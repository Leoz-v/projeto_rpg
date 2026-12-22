# 0274 — Edição do bloco na ficha de NPC

## Contexto

A Quadrone do Tidy usa o bloqueio de edição da ficha. No VTT, a ficha de NPC mostrava apenas o bloco publicado; o editor de criaturas ficava no compêndio. A ficha React de personagem já distingue jogo e edição.

## Decisão

A ficha de NPC independente oferece o mesmo controle de bloqueio ao mestre, com rascunho local, campos de identidade/ND/atributos/salvaguardas/CA/iniciativa no cabeçalho e deslocamentos, perícias e dados do bloco na barra lateral. As regras declarativas complexas reutilizam o formulário validado de conteúdo (efeitos, traços, ações, PV de referência e demais campos). Nada é aplicado enquanto o rascunho está aberto.

O Host valida a origem e a revisão, as referências e os limites do catálogo antes de publicar uma nova variante homebrew e vincular apenas o token em uma transação. O mestre confirma a publicação no compêndio. Não se altera o SRD nem se sobrescreve a definição de outros NPCs. A edição fica indisponível durante combate, ações pendentes ou enquanto a criatura está transformada/invocada. PV da instância, tamanho físico, inventário, condições, diário e usos não são recriados: continuam separados do bloco. A exploração de neblina é recalculada quando aplicável.

## Alternativas e consequências

Alterar o bloco original em todos os tokens ou acrescentar ajustes arbitrários de valores finais comprometeria a separação entre conteúdo declarativo e estado. Uma variante por edição mantém os dados auditáveis, reutilizáveis no compêndio e os outros NPCs intactos, ao custo de uma entrada nova. O protocolo sobe a 248; não há mudança de esquema do banco.
## Refinamento do modo de edição

A aba Estatísticas mantém as tabelas de traços e ações da Quadrone ao desbloquear a ficha. O mestre pesquisa, filtra, adiciona, edita, duplica e remove linhas no rascunho; o formulário declarativo validado é aberto apenas para a linha escolhida. Os identificadores das linhas existentes são imutáveis e cópias recebem novos identificadores. As configurações avançadas do bloco continuam acessíveis. Nenhuma operação da tabela de edição gasta recursos ou publica alterações antes de Salvar variante. A conjuração genérica é editada no grimório dedicado, sem duplicar rotas de magia.

A barra lateral mantém os indicadores de traços da Quadrone com configurações contextuais. Deslocamentos, tamanho, tipo, idiomas e efeitos declarados do bloco são editados em diálogos do rascunho; as fontes de traços preservam atribuição, predicados e observações. Efeitos condicionais complexos continuam no editor avançado. Não se calculam defesas efetivas no cliente nem se altera a ocupação do token ao mudar o tamanho de referência.

Em modo edição, a lista de perícias mantém as mesmas linhas da ficha bloqueada, com configuração por perícia e prévia do modificador do atributo quando o bônus publicado é omitido. Zero continua sendo um bônus explícito. Percepção passiva é editada na mesma configuração. Não há inferência de proficiência ou rolagem de rascunho.

Os máximos de ações/resistências lendárias e os valores de covil são propriedades do rascunho. A ficha mantém os contadores da instância publicada, com gasto/recuperação pelo Host, sem misturar os máximos ainda não salvos com o estado real. Ao salvar a variante, preservam-se os gastos e os outros dados da instância.

A aba Equipamento usa as tabelas e a barra de ações nativas Quadrone, com busca única para itens, recipientes e referências Gear. O equipamento publicado pode ser editado na própria aba, usando o formulário de referência do compêndio; essas mudanças só entram na variante ao salvar. A estrutura do inventário da instância é editável no modo de edição do mestre ou na edição de inventário do jogador que controla o token, fora de combate e transformação. Usos, quantidade, equipamento, sintonia e moedas continuam operações do Host com as permissões existentes; as alterações da instância são imediatas e não são descartadas junto com o rascunho. Abrir a edição não muda a aba selecionada.

A Biografia e o Diário respeitam o modo de edição do mestre e permanecem na aba selecionada. O controlador que não pode editar o bloco utiliza um modo privado explícito. Campos privados e o diário têm salvamento próprio no Host, com rascunhos locais separados e controle de concorrência; o modo jogo mostra apenas valores confirmados. O alinhamento do bloco pode ser alterado na Biografia como parte da variante, sem confundi-lo com o alinhamento privado. A ausência dos dados privados na visão não autoriza leitura de anotações locais. O modelo atual tem um único diário privado por token e não possui biografia pública independente; não simulamos páginas ou publicação de dados privados.

A aba Efeitos usa as tabelas compactas Quadrone de efeitos temporários, passivos e inativos. Declarações do bloco e de traços são apresentadas como regras, não como efeitos ativos calculados; em edição, as declarações diretas têm tabela e editor próprios, enquanto os traços preservam sua origem. Condições e efeitos da instância continuam operações imediatas do Host. A edição congela controles do bloco se combate, pendências ou mudança de revisão tornarem o rascunho indisponível; o salvamento e as ações confirmadas revalidam o estado após a confirmação. Rolagens, formas e menus de jogo não ficam ativos durante a edição, e a proficiência/concentração visualiza os valores do rascunho sem alterar o Host.
