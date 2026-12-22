# 0276 - Cabeçalho e PV de NPC na Quadrone

## Contexto

A Quadrone original apresenta Iniciativa antes dos atributos, CA sobreposta ao retrato, sentidos, XP, proficiência e controles de exaustão e PV. A ficha React de personagem já tem padrões de rolagens e recursos visuais compatíveis. A ficha de NPC precisa das mesmas interações sem copiar as regras do personagem.

## Decisão

O cabeçalho React reutiliza o retrato, escudo, modificadores contextuais, salvaguarda de concentração e controles de estado existentes. O bônus de proficiência vem da função do motor para o ND do bloco publicado; sentidos e XP vêm da apresentação do Host e o XP do covil prevalece quando aplicável. O modo de edição continua alterando somente a variante.

O intent `monster.hp_reset` (protocolo 250) permite ao dono ou mestre rolar a fórmula publicada de PV no Host ou aplicar a média do bloco, com confirmação e comparação dos PV anteriores. A rolagem mantém os PV correntes de criatura ferida, limitados ao máximo, ou mantém a criatura cheia quando estava cheia. A média restaura os PV ao máximo. Preserva os PV temporários e não altera o compêndio. Sem suporte a personagens vinculados, invocações ou formas temporárias.

## Consequências

A interface não calcula proficiência nem rola PV no cliente; as duas operações usam dados validados. A média usa o valor publicado, sem inventar fórmula. O Host registra os dados reais da rolagem de PV em uma entrada privada, sem revelar o nome ou os PV a outros jogadores. O ajuste de PV não exige migração. As opções de PdM importante abaixo acrescentam duas migrações ao fim da lista, sem valores padrão para tokens antigos. Descansos e ajustes manuais de PV continuam disponíveis.

## Revisão de paridade

A CA efetiva tem atribuição calculada pelo Host, que também fornece os deslocamentos e sentidos atuais; a referência de compêndio mantém os valores publicados. O cabeçalho respeita a preferência visual de inversão dos atributos. Exaustão usa a barra segmentada do personagem, com validação de permissões. A salvaguarda manual de concentração permite modo declarado sem substituir os efeitos de regra ou a resolução automática por dano.

Os descansos de NPC enviam o tipo aceito pelo Host. O curto recupera usos conforme o período; o longo e a atualização restauram os recursos, PV e exaustão conforme a regra aplicável, sem reviver. Mantém-se a chamada antiga que só recupera usos. Não há Dados de Vida armazenados para NPCs independentes.

Com o bloco desbloqueado, o mestre pode trocar ou remover a imagem do token, com comparação da imagem anterior e validação do asset. A imagem é do token e é aplicada imediatamente, separada do rascunho da variante; o formato do retrato é uma preferência pessoal (Redondo, Transparente, Quadrado, Completo sem corte ou Token). O fluxo de personagem continua distinto. Não se criam salvaguardas contra a morte ou lealdade fictícias para NPCs comuns: isso exige estado e regras próprios.

## PdMs importantes

O mestre ativa salvaguardas contra a morte por instância, fora de combate e com PV positivos. PdMs comuns continuam morrendo a 0 PV. O Host reutiliza as regras de morte do motor, rola no início do turno ou manualmente fora de combate, sincroniza a condição Inconsciente e permite o ajuste de contagem pelo mestre. O estado é privado como os PV e persistido em nova coluna da tabela de tokens. Não se altera o catálogo nem se acrescenta uma dependência do Foundry. Blocos com transformação declarativa própria a 0 PV preservam essa regra em vez de ativar salvaguardas.

## Acabamento visual

A ficha de PdM reaproveita o editor de PV do personagem (proteção contra alterações concorrentes, deltas e foco), preservando o máximo absoluto do token. A barra usa o ícone de PV temporários, rolagem/média no mesmo botão e a bandeja de morte alternável. Os atributos mantêm os hexágonos em edição e o subtítulo segue a ordem de Quadrone. O ajuste temporário do máximo de PV não é simulado com dados existentes.

## Lealdade opcional

Pontuação manual de 0 a 20 por PdM importante. O mestre configura a pontuação no painel lateral e ajusta no indicador de atributos; campo vazio desativa o indicador. A ativação individual substitui a opção global do Foundry. O valor esperado impede sobrescritas concorrentes, a coluna nullable preserva a pontuação de cada token e o estado é filtrado inclusive dos donos. Desativar PdM importante oculta o valor sem descartá-lo. Nenhuma automação de comportamento, regra de combate ou conteúdo não-SRD é introduzido.
