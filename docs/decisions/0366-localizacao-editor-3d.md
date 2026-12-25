# 0366 — Localização do editor 3D

## Contexto
Embora a maior parte dos controles do Estúdio 3D já estivesse em português, os nomes de materiais do solo base e de revestimento, líquidos, formas, tamanhos de mapa e modelos distribuídos vinham em inglês. Mensagens de importação, erros de arquivo e valores decimais também misturavam os dois idiomas.

## Decisão
Usar rótulos pt-BR em todas essas superfícies, com terminologia consistente de solo base (underlay, com mistura suave entre materiais), revestimento (overlay, com formas e bordas definidas), encaixe, iluminação e transformação. O apagador de revestimento expõe o solo base; a interface explica essa distinção na pintura, no filtro da escultura, na criação de mapas e na barra de estado. Formatar decimais apresentados com vírgula e datas com a localidade pt-BR; valores de inputs, coordenadas SVG e documentos mantêm o formato numérico canônico.

O catálogo visual possui nomes traduzidos para todos os 234 modelos distribuídos, vinculados às chaves e aos nomes de origem. Os nomes originais continuam disponíveis no título e na busca; a busca também aceita português sem acentos. Modelos de pastas locais ou renomeados pelo usuário conservam os nomes fornecidos. Nenhum metadado de modelo ou identificador serializado é traduzido.

## Alternativas descartadas
Traduzir os arquivos de origem dos modelos (afetaria classificação por nome e a compatibilidade dos mapas), renomear chaves ou converter valores numéricos de dados em texto localizado.

## Consequências
O renderer oferece uma interface pt-BR sem alterar o formato de mapa, catálogo, protocolo ou geometria. Um teste cruza os nomes traduzidos com os metadados distribuídos e a interface testa busca nos dois idiomas.
