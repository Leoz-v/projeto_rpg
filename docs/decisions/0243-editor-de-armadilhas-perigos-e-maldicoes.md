# 0243 — Editor de armadilhas, perigos, maldições e contágios

## Contexto

Armadilhas, perigos, maldições e contágios são os últimos tipos da ferramenta de criação (nota 0231) antes de exportar e importar. Os schemas são pequenos e cabem no formulário gerado. Mas:

- Não são itens nem criaturas. A ficha de item do Tidy só conhece os 13 subtipos de item, e o compêndio mostra estas entradas como texto.
- A sessão do Host buscava armadilhas, perigos, maldições e contágios **só no SRD**. Uma entrada publicada apareceria nos painéis do mestre, mas a mesa recusaria aplicá-la.

## Decisão

- **Os três tipos entram juntos** no registro `content-kinds.ts`, com o mesmo formulário.
- **Moldura:** a ficha de item do Tidy ganha `customKind`, um tipo fora dos subtipos de item. O rótulo e o ícone substituem os do subtipo ("Armadilha", "Perigo", "Maldição" ou "Contágio"). A aba Detalhes mostra só os dados que o tipo passa: gatilho, níveis, salvaguardas, incubação etc.
- **A sessão busca no compêndio da campanha:** as funções de armadilhas, perigos e maldições passam a receber o contexto da sessão e usam `sessionCompendium` (SRD e publicados). Isso vale também para as magias que acabam com uma maldição e para a ferramenta da pomada. Um rascunho continua desconhecido para a mesa.
- **Referências com nomes** (nota 0239): `endedBy` vira uma lista de magias, `monsters` de criaturas e `immuneSpecies` de espécies (as espécies entram nas referências).
- **O Host confere as maldições e os contágios** ao publicar: a criatura e a ação que amaldiçoam, as espécies imunes, as magias que acabam e o item da pomada.

## Alternativas descartadas

- **Um PR por tipo:** os três são pequenos e usam as mesmas peças.
- **Usar o subtipo "Talento" sem rótulo próprio:** a ficha mostraria campos de talento vazios e o tipo errado no cabeçalho.
- **Deixar a sessão no SRD:** os perigos e as maldições homebrew ficariam só no texto, o que a ferramenta de criação existe para evitar.

## Consequências

- Uma armadilha publicada aparece no painel de armadilhas e pode ser escondida no mapa. Perigos e maldições publicados são aplicados pela mesa como os do SRD.
- Sem mudança de protocolo nem de banco.
