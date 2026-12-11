# 0211 — Preparação diária de Druida

Druidas mantinham só truques e concessões na ficha. O total disponível aparecia, mas não existia uma seleção diária nem uma regra de concessão das magias da classe.

O motor deriva a lista do compêndio até o círculo que o nível de Druida permite (independente dos espaços de multiclasse). Druidic e as magias sempre preparadas do Círculo da Terra não contam para o limite; Wild Companion e concessões de outras origens seguem seus efeitos. Diferente do grimório do Mago, um ritual de Druida precisa ser preparado ou obtido por uma concessão válida.

A lista escolhida é salva pelo Host de uma vez, com revisão e validação de permissões/combate. A primeira preparação pode ser salva ao criar ou abrir um Druida legado; o descanso longo permite a próxima. A primeira conjuração após o descanso fecha a janela restante, como no fluxo do Mago. A lista ausente em campanhas antigas não passa a liberar toda a lista automaticamente. O estado opcional fica no JSON de construção da campanha; não requer coluna ou reescrita de gravações antigas. O protocolo sobe para 156.

Descartadas: marcar todas as magias da lista como preparadas, inventar uma lista padrão, ou persistir alterações apenas na ficha React.

## Atalhos no grimório

A lupa consulta o compêndio da campanha pelo círculo do cabeçalho, sem mudar a ficha. No modo de edição, o mestre pode usar o + para conceder uma magia do compêndio, escolhendo explicitamente o atributo de conjuração. Usa-se o ajuste do mestre já validado pelo Host (`adjustment.add`), sem criar uma magia independente no catálogo nem alterar o conjunto preparado. Truques são concedidos à vontade, e magias de círculo 1+ usam espaços. A consulta é IPC local e não muda a versão do protocolo de rede.

## Controles de características

A ficha deriva também o identificador da característica que contém cada efeito de uso. O ícone de uma característica ativa abre os controles existentes de uso apenas para os IDs correspondentes; Wild Shape abre o seletor de formas. O motor mantém as validações e o gasto após a confirmação. Não há novo comando de rede.
