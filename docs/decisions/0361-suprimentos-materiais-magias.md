# 0361 — Suprimentos materiais de conjuração

## Contexto
A ficha Quadrone original de magia (Tidy 37992034572c9e3fad13cd12cd8905af092f7b5c, ItemSpellDetailsTab.svelte) inclui descrição, estoque, custo e consumo do componente material. A ficha nativa armazenava somente a descrição. O VTT já dispõe de cópias físicas e quantidades de estoque validadas pelo Host.

## Decisão
A definição de magia aceita até oito requisitos de materiais distintos, vinculados pelo ID de um item do catálogo. Cada requisito declara unidades, valor mínimo do lote em PO e se é consumido na conjuração. A publicação valida referências e preço proporcional à unidade. A edição nativa e a ficha mostram esses controles e o saldo disponível. O preço não é automaticamente debitado em moedas: possuir o bem exigido é o requisito. Somente requisitos explícitos, nunca nomes ou uma interpretação automática da descrição, são aplicados.

O motor planeja todos os custos antes da alteração. O Host despacha o gasto de estoque na mesma operação dos espaços, usos gratuitos, rituais e resolução inicial. Rejeições não gastam unidades nem espaços. Uma magia de item ou pergaminho mantém o fluxo próprio e não exige materiais adicionais. Metamagia Sutil só dispensa os materiais sem preço e não consumidos. NPCs usam o estoque próprio, respeitando exceções expressas do bloco aos componentes e o planejamento sequencial das conjurações múltiplas, inclusive Multiattack. Material fundido à forma de um personagem não é acessível; o NPC mantém a indisponibilidade do inventário durante transformação ou mudança de forma. A cópia reutilizável não é consumida; as consumidas obedecem à seleção segura dos materiais de atividade (sem cargas/variantes/reservas, nem cópias não identificadas ou equipadas).

## Alternativas descartadas
Criar uma reserva de materiais duplicada por magia, debitar moedas em vez do bem e adivinhar requisitos do texto ou do nome da magia. Não foi introduzida uma política genérica de imposição de componentes V/S/M; componentes textuais e substituições por foco/bolsa continuam a cargo da mesa quando não configurados. Não se debita estoque dentro de recipientes automaticamente.

## Consequências
A campanha já salva o inventário e as definições; não há tabela ou coluna adicional. Conteúdo legado continua compatível. O protocolo deve subir por alterar o schema estrito de definição de magia. Testes cobrem planejamento, validação de publicação, quantidade real e atomicidade do Host.
