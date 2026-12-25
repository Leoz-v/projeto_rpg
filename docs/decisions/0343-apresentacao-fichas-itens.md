# 0343 — Apresentação das definições de item

## Contexto

As abas de edição nativa (0341 e 0342) usam o schema do motor. A referência visual é Quadrone, nas fichas Spell, Class, Species, Equipment, Tool e Weapon do Tidy, revisão `37992034572c9e3fad13cd12cd8905af092f7b5c`.

## Decisão

A consulta React apresenta os dados efetivamente declarados: escola e círculo, conjuração, componentes e duração, classes de acesso, armadura e escudo, dano/propriedades, sentidos, progressão e capacidade de cargas. As dicas usam o portal Quadrone existente. As imagens fornecidas pelo catálogo mantêm prioridade, com visualização ampliada e ícone Game-icons local ao falhar ou faltar a imagem. Não há campo de upload de arte independente nas definições nativas; não se introduz um formato de persistência nesta etapa.

Os efeitos e usos nativos do item são apresentados pelo mesmo resumo declarativo das abas editáveis. As proficiências do antecedente não incluem todas as alternativas de escolhas. Capacidade de cargas não implica saldo da instância; efeitos condicionais não se tornam atributos permanentes. Sem alterações de protocolo ou regras do motor.

## Consequências

A visualização distingue definição e instância e não reproduz dados exclusivos do Foundry sem equivalente no VTT.
