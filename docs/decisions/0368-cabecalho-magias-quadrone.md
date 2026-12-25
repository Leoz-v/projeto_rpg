# 0368 — Cabeçalho das fichas de magia Quadrone

## Contexto

Na referência Tidy Quadrone (`379920345`, `SpellSheet.svelte` e `Sidebar.svelte`), o retrato fica na moldura lateral, o símbolo da escola ocupa o canto direito ao lado do nome e círculo, e as listas de classe aparecem abaixo da identidade. A origem da magia de um ator é informação distinta das classes cujo catálogo contém a magia.

## Decisão

Usar o mesmo cabeçalho React para as fichas de consulta, rascunho e referências de PC/NPC. O emblema usa os SVGs existentes, com tooltip e rótulo em pt-BR; o truque conserva o círculo zero e o NPC conserva o círculo efetivo do bloco, distinguindo-o do círculo da definição. A barra lateral de magia tem espaço para o retrato enquadrado. Em edição autorizada de rascunho, clicar na arte (inclusive no ícone substituto) abre o seletor existente; em consulta, abre a prévia da imagem. Não se altera o retrato, a arte ou as permissões de outros tipos de ficha.

A projeção local `SpellPresentation.classNames` resolve as listas declaradas pela magia no catálogo efetivo, sem inferir classes a partir do ator nem traduzir nomes de conteúdo. A origem da referência continua separada na barra lateral; rascunhos preservam a apresentação do nível, escola e classes válidos mesmo enquanto outro campo está incompleto. Não há alteração de schema persistido, protocolo de rede, regras de conjuração ou recursos do personagem.

## Validação

Testes de projeção e fluxo Electron cobrem a ficha do Compêndio, o rascunho com arte publicada, a referência de personagem e a referência de NPC com círculo efetivo diferente.


## Complemento — referências vivas e estados do cabeçalho

A referência de personagem mantém uma identidade explícita de magia e origem, normalizando somente o sufixo de círculo das seções de classe. Ela reprojeta a ficha atual a cada atualização; perder a origem exata não troca silenciosamente para uma concessão diferente. Favoritos sem origem única permanecem neutros. A referência de NPC conserva o vínculo com a ação ou uso real e acompanha o bloco e os gastos atuais.

O preparo usa o mesmo painel e a mesma revisão do Mago/Druida que a aba Magias. A alteração não é uma simples escrita de booleano: respeita a lista completa, o limite, o combate, descanso e a autorização do Host. A moldura usa as cores Quadrone de métodos comprovados (pacto, à vontade, limitado); não chama de inata uma concessão sem essa informação. O círculo e os usos de Pacto provêm da progressão de classe e da reserva separada real. Usos limitados de concessões e NPCs mostram saldo e recuperação; a reserva lendária é compartilhada e aparece separadamente da reserva da própria magia.

A publicação é projetada localmente a partir da definição efetiva: SRD 5.2.1, Homebrew publicado ou título da revisão ativa do pacote. A referência não confunde a lista de classes do catálogo, a origem do ator e a publicação. A seção de ações e a de magias são preferências independentes, reutilizando a organização existente; fonte de item é nomeada quando o dado a declara. Compartilhar descrição usa o cartão nativo de magia.

Limites intencionais: os desenhos das oito escolas continuam os Game-icons licenciados do projeto; o Tidy usa ícones do sistema D&D que não estão distribuídos em seu repositório. Não se introduzem documentos Foundry de magia vinculada, identificadores de cópia, recuperação arbitrária ou aviso de antimagia sem estado autoritativo. Não se inventa uma origem de conjuração nem um recurso por item; as reservas reais pertencem ao personagem, NPC ou item concedente. Nenhuma mudança no protocolo de rede ou schema do motor.


## Conferência visual final

As capturas Electron nos temas claro e escuro foram comparadas às imagens `quadrone-spell-sheets.png` e `t5e-item-spells.webp` do Tidy. A publicação ocupa o cabeçalho da janela, todas as fichas de magia usam a mesma largura compacta, o título e círculo usam a tipografia Quadrone, a barra lateral apresenta fatos na mesma linha com componentes materiais em itálico, e as seções usam pílulas interativas com o seletor nativo. O retrato mantém a proporção da moldura e exibe a arte integral na prévia. Os resumos de ataque e dano usam as fórmulas declaradas para definições e as partes resolvidas pelo motor para PC/NPC (círculo efetivo e escala de truques quando conhecida), sem antecipar aprimoramentos opcionais de uma conjuração específica. As fichas sem fonte de conjuração inequívoca não inferem bônus de ataque. Não se alteram os demais tipos de ficha, os ícones licenciados, nem se adicionam controles de documentos Foundry sem equivalente.


## Abas Detalhes e Atividades

O layout React de Detalhes segue `ItemSpellDetailsTab.svelte`: títulos sublinhados em dourado, círculo e escola em seletores alinhados, grade de componentes (V/S/M, concentração, ritual), texto material, listas de classe, conjuração e alvos/área. O suprimento nativo é uma lista de vínculos reais do estoque com quantidade, valor mínimo do lote e consumo na própria linha, não uma reserva Foundry inventada. Desmarcar o componente material exige remover os vínculos antes. Os textos de tempo, alcance e duração continuam os valores livres do schema; os nomes e textos importados não são traduzidos ou regravados por abrir a ficha. Referências PC/NPC mostram somente valores conhecidos, círculo real e recursos quando projetados.

Atividades reúne as partes nativas de resolução numa única tabela Quadrone com cabeçalho dobrável, ícones locais e menu contextual; configurações avançadas (reação, escala, animação, invocação e transformação) ficam em um bloco próprio. Nomes gerados de tipos são localizados, rótulos escritos pelo autor são preservados. A expansão reutiliza as declarações reais e o menu mantém edição, duplicação, ordem e remoção quando autorizadas. As referências não fingem executar isoladamente uma parte da magia. Os controles salvar/descartar/publicar permanecem por revisão do Host. Sem alterações de schema, protocolo, permissões ou regras.

As capturas Electron da edição, consulta, suprimentos e referências PC/NPC verificam os temas claro e escuro.
