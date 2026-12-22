# 0275 — Grimório de NPC na Quadrone

## Contexto

A ficha de NPC listava apenas nomes e observações das magias. A Quadrone de NPC do Tidy (83c6001) e a ficha React de personagem servem como referência visual; o motor do VTT usa as magias do bloco do SRD 5.2.1, não espaços nem preparação de personagens.

## Decisão

A apresentação do compêndio é compartilhada por personagens e NPCs, calculada no processo main. A ficha de NPC recebe os dados publicados, CD e bônus definidos pelo motor, respeita o círculo fixado e as ações que conjuram várias magias. O renderer usa as tabelas existentes, ícones de escola quando não há imagem, filtros, descrição expansível, ficha de magia somente leitura, menu, fixados locais e contadores dos usos reais. Conjurar, gastar ou recuperar usos passa pelos intents já autorizados do Host. O resumo mostra os perfis de conjuração reais; não inventa nível de conjurador, espaços, preparação nem ações de ritual. Componentes e rituais do catálogo são referência; as ressalvas do bloco prevalecem.

## Consequências

As magias continuam disponíveis tanto em Estatísticas quanto em Magias; o modo de jogo do personagem mantém o mesmo contrato e apresentação. A persistência não muda; o Host rejeita conjuração de NPC incapacitado, morto ou sem PV antes de gastar usos. A projeção IPC da ficha ganha metadados de apresentação, sem incluir o compêndio no bundle do renderer.

## Revisão de paridade

O modo de edição permite procurar, adicionar, remover, duplicar como ação e editar as fontes e os usos das magias no rascunho da variante. O modo de jogo mostra concentração ativa, encerra concentração pelo Host e aceita até o limite de uma ação multiconjuração. O compêndio apresenta alvos estruturados e ressalvas explícitas de componentes do bloco. Favoritos, seções e fixados configuráveis são locais por ficha; ícones sem imagem usam cores e símbolos semânticos, sem importar arte externa.

A revisão de interação usa a janela compartilhada de conjuração com confirmação, sem gasto ao cancelar. A tabela respeita a ordem dos controles e a coluna Usos é configurável. A edição permite quantidades e substituições de conjuração múltipla. O protocolo 249 inclui salvaguarda manual de concentração do NPC (CD 10–30, instância atual, mesma resolução do dano) e rolagem de marcadores de descrição de magias do bloco, ambos autorizados e resolvidos pelo Host. As referências usam a mesma atribuição local de seção dos itens de personagem.

Fixados usam reordenação por arraste ou teclado, menu de referência e herança de favoritos. A ficha de detalhe e a aba Magias compartilham o controlador de seções, sem duplicar o estado local.

A revisão final dos menus inclui edição, duplicação e remoção pelo rascunho (publicação explícita), criação de pergaminho como inclusão validada no inventário, fixados na aba Estatísticas, controles de usos e encerramento da concentração por instância. A conjuração estruturada aceita alvos e opções no diálogo sem mudar a rota dos usos do bloco; o protocolo 249 transporta a resolução e valida a concentração atual. Armadura sem treinamento bloqueia a conjuração do NPC também no Host. Os menus posicionais toleram notificações de rolagem atrasadas sem permanecer abertos após movimentação real.
