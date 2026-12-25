# 0370 — Edição local de entradas do compêndio e clonagem

## Contexto

O mestre precisa editar também regras distribuídas no SRD e livros importados, sem mudar arquivos globais, editar o pacote de origem ou substituir as concessões existentes. Importação não é sinônimo de homebrew.

## Decisão

Na referência da magia e na consulta de entradas nativas do Compêndio, o mestre tem duas ações: **Editar entrada** abre o editor existente e conserva tipo e identificador; **Clonar para homebrew** cria um rascunho privado com um novo identificador, a definição efetiva e arte disponível. Nenhuma clonagem troca automaticamente inventário, preparo, talentos ou concessões. Entradas sem definição nativa ou pacotes apenas instalados, não ativos, continuam referências; ativar torna suas regras elegíveis à edição.

A primeira confirmação de edição da entrada SRD ou pacote ativo envia a definição original esperada e a nova, com tamanho e dados limitados. O Host confere a origem real, a concorrência, os schemas, referências e imagens; registra uma revisão publicada com metadados de origem (SRD ou Studio, incluindo namespace, revisão e título). Na edição subsequente, a revisão do registro continua sendo obrigatória. A definição local substitui a fonte no compêndio efetivo, com um único id. Rascunhos e importações comuns continuam exigindo id homebrew; somente uma revisão autorizada pode manter um id de catálogo. O impacto de item em inventários é verificado e aplicado atomicamente como antes. A revisão de pacote continua a respeitar a edição local, inclusive se o pacote for desativado, sem apagar a origem.

A busca preserva o pacote SRD, indica edição na campanha, conserva a origem de livros e distingue conteúdo importado legível de Homebrew. Entradas Studio materializadas anteriormente que tenham id do formato homebrew_cst_ são marcadas como importadas; a ausência de metadados antigos não permite inventar um livro específico. Exportar uma revisão original como homebrew exige cloná-la primeiro. O catálogo publicado permanece disponível às fichas derivadas; referências e atribuições não são substituídas.

O protocolo passa a 303 em razão dos novos intents e metadados no estado. Registros antigos não precisam de migração: origin é opcional.

## Validação

Testes de Host cobrem edição SRD mantendo a identidade e bloqueando jogadores e edição inicial concorrente, clonagem da definição efetiva, visibilidade/persistência, edição importada que sobrevive à atualização/desativação do pacote e busca sem duplicatas ou classificação incorreta. Testes Electron exercitam edição e clonagem pelas fichas de personagem, atualização de jogadores já com a ficha aberta, acesso por NPC e Compêndio e edição de item SRD sem trocar sua instância de inventário.
