# 0231 — Ferramenta de criação de conteúdo

## Contexto

A nota 0084 previu um editor de conteúdo depois de completar o SRD, e a nota 0148 dividiu os conversores de texto em seis PRs. Os de monstros e de magias (24a e 24b) estão prontos. Em paralelo, o homebrew de itens ganhou rascunho, publicação e revisão pelo mestre, com a ficha de item do Tidy como interface (notas 0187 a 0209) e o Compêndio da mesa (nota 0221). Esse fluxo só cobre itens, e cada capacidade é liberada por uma tradução estreita: "conjurar magia" aceita três magias, os avanços fixos aceitam até quatro efeitos e a campanha aceita até 20 itens publicados.

Pedido do usuário (14/12/2026): pausar os conversores, porque o resultado depende demais da qualidade do texto que cada um tem (em geral extraído de PDF), e fazer já a ferramenta que cria à mão tudo o que o D&D comporta. O homebrew de itens existente entra nela.

## Decisão

- **Uma ferramenta só** para criar conteúdo da campanha, na seção Homebrew do Compêndio. Ela cobre os tipos do compêndio do motor: espécies, antecedentes, talentos, classes, subclasses, magias, itens, criaturas, armadilhas, perigos e maldições/contágios. O que o MOTHblank fez para itens (rascunho, publicação, revisão, cópia, ficha do Tidy e as capacidades já mapeadas) é a base, generalizada para todos os tipos.
- **Interface:** a ficha de item do Tidy, que já tem layouts de Espécie, Antecedente, Talento, Classe, Subclasse e Magia, com a aba de Advancement. As abas de mecânica editam os dados do nosso schema (concessões por nível, escolhas, efeitos do catálogo, partes de resolução, ações de monstro), em vez de traduzir o modelo do Foundry capacidade por capacidade. Tudo continua validado pelos schemas Zod do SRD, no renderer para dar retorno na hora e no Host antes de gravar.
- **Catálogo genérico:** os rascunhos e os publicados guardam o tipo de cada entrada. O compêndio da campanha junta ao SRD todas as listas publicadas, não só itens; o motor usa o conteúdo novo sem regra nova. Os limites de quantidade e tamanho são revistos com o tamanho medido do snapshot (nota 0227 já divide o estado em partes).
- **Ordem** (escolha do usuário, "personagem primeiro"): base comum, espécies, antecedentes, talentos, classes, subclasses, magias, criaturas, depois armadilhas, perigos e maldições, e por fim exportar e importar o homebrew em arquivo. Os itens já existem e passam para o catálogo genérico na base comum; as capacidades que faltam neles entram depois dos outros tipos.
- **Conversores pausados:** os 24c a 24f (itens, talentos, antecedentes, espécies) ficam para outro momento. Os 24a e 24b continuam no motor; nas magias e nas criaturas, a ferramenta pode oferecer "colar texto" como ajuda opcional para preencher o formulário.
- **Mecânica nova continua sendo código no motor** (nota 0084): o que o catálogo de efeitos não cobre fica como texto, resolvido pelo mestre, até o motor ganhar o bloco.

## Alternativas descartadas

- **Formulários próprios fora do Tidy:** cobririam o schema sem tradução, mas o app inteiro já usa o Tidy, e a ferramenta destoaria do resto.
- **Traduzir o Advancement do Foundry capacidade por capacidade, como nos itens:** seguro, mas lento demais para classes e subclasses, que concedem algo a cada nível.
- **Terminar os conversores antes:** o resultado dependeria do texto de cada usuário, e sem a ferramenta não há onde revisar o que foi convertido.

## Consequências

- A base comum muda o protocolo e o banco da campanha (migração dos rascunhos e publicados de itens para o catálogo genérico).
- O homebrew de itens é a área do MOTHblank: a mudança para o catálogo genérico é combinada com ele.
- O roadmap (`docs/historico/roadmap.md`) marca os conversores 24c a 24f como pausados e registra a ferramenta de criação como o trabalho atual.
