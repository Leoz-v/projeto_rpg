# 0287 - Treinamento e testes de ferramentas do NPC

## Contexto

O cartão de ferramentas da ficha Tidy permite configurar treinamento e atributo. O NPC nativo só tinha o inventário, sem um teste de ferramenta com título e modificadores próprios.

## Decisão

O bloco declara ferramentas do compêndio, nível de treinamento (0, 0,5, 1, 2) e atributo opcional. As ferramentas da bolsa principal atual também aparecem, sem presumir proficiência. Equipamento de referência não é posse. A configuração altera o rascunho da variante, sem conceder itens. O Host valida a ferramenta e recalcula o teste, com a opção de atributo/perícia relevante e modo declarado. Aplica o maior multiplicador de treinamento e Vantagem somente quando ambos são proficientes, sem somar bônus publicados da perícia.

## Consequências

Protocolo 258. Os dados opcionais permanecem no JSON do bloco, sem migração SQL. A lista de ferramentas e a prévia vêm do compêndio e do estado autorizado. O chat grava o nome da ferramenta e mantém a privacidade das rolagens de NPC. Formas sem acesso ao inventário não utilizam ferramentas carregadas; treinamento da forma usa seu próprio ND.
