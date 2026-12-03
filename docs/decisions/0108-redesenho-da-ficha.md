# 0108 — Redesenho da ficha, inspirado no Tidy 5e

> Substituída pela `0118-adaptacao-tidy-5e-sheets.md` (adoção direta do fork do Tidy 5e Sheets).

## Contexto

Um contribuidor sugeriu aproveitar o [Tidy 5e Sheets](https://github.com/kgar/foundry-vtt-tidy-5e-sheets), as fichas de D&D 5e do Foundry VTT, sob licença MIT. A nossa ficha (`CharacterSheet.tsx`, `SheetRolls.tsx`) é linear, e cada fase lhe acrescenta botões.

Pedido do usuário, em 01/12/2026: usar as ideias, a estrutura, o layout e o desenho, não o código. O redesenho vem depois da Fase 10 e do editor de conteúdo (nota 0084), e é o Claude quem o faz.

## Decisão

- **A ficha é redesenhada em React**, em cima da ficha derivada pelo motor. As ações continuam saindo como `Intent`. Ideias do Tidy que servem de referência:
  - um cabeçalho com retrato, PV com barra, CA, iniciativa, deslocamento e exaustão;
  - atributos em selos, com a salvaguarda;
  - uma barra lateral recolhível com perícias, sentidos, resistências e proficiências;
  - abas: ataques e ações, inventário, magias, características, efeitos e biografia;
  - listas em seções recolhíveis com colunas (usos, cargas, peso, sintonia; nível, conjuração, concentração);
  - favoritos e botões de uso direto em cada linha.
- **Ordem no roadmap:** depois da Fase 10 e do editor de conteúdo, porque até lá a ficha continua ganhando ações. O redesenho é dividido em PRs, e as escolhas de layout vão ao usuário antes.

## Alternativas descartadas

- **Adaptar o código do Tidy:**
  - ele é Svelte 5, e a nossa tela é React;
  - ele lê o modelo de dados do Foundry e do sistema dnd5e (`FoundryAdapter`, `actor`), em vez da nossa ficha derivada;
  - os ícones são Font Awesome Pro, cobertos pela licença do autor e não distribuídos no módulo.

  Adaptar viraria reescrever, com um fork de centenas de arquivos para manter. Isso iria contra o princípio de não depender de módulos de terceiros.
- **Redesenhar agora:** a Fase 10 ainda acrescenta botões à ficha. Redesenhar antes obrigaria a refazer.

## Consequências

- Nenhum código, CSS ou imagem do Tidy entra no repositório. Se um trecho pequeno for copiado quase igual, ele ganha a atribuição MIT no `NOTICE`.
- Os ícones serão nossos ou de uma biblioteca livre.
