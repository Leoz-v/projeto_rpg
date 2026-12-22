# 0300 — Dependências explícitas entre pacotes

## Decisão

O manifesto v2 aceita externalReferences, uma lista opcional de aliases
tipados com origem (namespace, pack e documento) e revisão SHA-256 exata do
pacote provedor. O leitor não associa nomes, edições ou documentos brutos.
Os aliases só são usados em campos de referência conhecidos e não podem
colidir com identificadores internos ou do SRD. O ID nativo é derivado
da identidade de origem, como para os registros locais.

A biblioteca conserva as dependências usadas por entradas compatíveis;
os descritores ativos trazem trava de origem, revisão e ID de destino.
O mestre ativa primeiro o provedor. O Host confere presença da revisão,
tipo e identidade do destino nos fragmentos verificados, não no homebrew.
Desativar ou trocar o provedor enquanto dependentes estão ativos é recusado.
A cópia de rascunhos que dependem de pacote externo não é permitida nesta
etapa, para não perder sua trava ao sair do pacote.

## Consequências

O protocolo passa a 269 e a biblioteca local ganha migração para travas.
Manifestos anteriores seguem válidos. Não há download automático de livros
nem execução de documentos Foundry. A seleção de mapeamentos no exportador
e as trocas coordenadas de vários pacotes ficam para uma etapa futura.
