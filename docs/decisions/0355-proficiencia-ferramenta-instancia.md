# 0355 — Proficiência de ferramenta por instância

## Contexto

Tidy Quadrone permite escolher o nível de proficiência de uma ferramenta possuída. O motor já calcula testes de ferramenta com atributo, perícia contextual e efeitos, mas o alvo era somente o ID da definição.

## Decisão

`toolProficiencyOverride` opcional na entrada de ferramenta: sem proficiência, meia (arredondada para baixo), proficiente ou especialização. O mestre altera usando o valor anterior, e null restaura herança. O cálculo de ferramenta e perícia usa o maior multiplicador, não soma dois bônus; só há vantagem e regras de teste proficiente quando cabíveis. Não muda concessões da construção. A ficha React da cópia oferece o teste configurável pelo mesmo diálogo nativo. O alvo `roll.d20` aceita instanceId opcional, validado contra a ferramenta identificada no inventário principal (não mesclada à forma), e o Host rejeita IDs ausentes, de outra ferramenta ou cópias já transferidas. O teste genérico usa a primeira cópia identificada na ordem do inventário, ou a proficiência geral sem cópia. A rolagem registra a instância selecionada. Entradas com exceção não recebem unidades automáticas de fabricação/adição nem são selecionadas como material genérico.

## Alternativas e limites

Não inferir uma proficiência global de qualquer exemplar, nem somar multiplicadores, nem permitir rolagem por uma cópia que não está acessível. Ferramentas guardadas em recipientes devem retornar ao inventário principal antes de rolar. NPCs já possuem treinamento declarado no bloco, sem contrato de cópia de personagem; não muda esse modelo.

## Consequências

Protocolo 296; campo opcional persistido no JSON existente; personagens e clientes da mesma versão mantêm a semântica de herança para entradas antigas.
