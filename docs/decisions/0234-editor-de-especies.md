# 0234 — Editor de espécies e formulário gerado do schema

## Contexto

A ferramenta de criação (nota 0231) tem a base comum pronta (nota 0232). As espécies são o primeiro tipo editável, e é aqui que se decide como editar as concessões por nível: efeitos (90 tipos no catálogo), características com efeitos dentro, talentos, escolhas com opções aninhadas e aumentos de atributo. A ficha de item do Tidy é a interface do app, mas edita o modelo do Foundry (avanços, efeitos, idiomas), que não corresponde ao nosso schema.

## Decisão

Escolhas do usuário (14/12/2026):

- **Campos gerados do schema.** O renderer converte o schema do motor em JSON Schema (`z.toJSONSchema`, com os valores de entrada) e um formulário genérico monta os campos: objetos, listas com subir, descer e remover, uniões com seletor de tipo (pelo discriminador, como `kind` e `type`, ou pela chave obrigatória de cada variante, como nas condições), opções, números, textos e caixas. Os 90 efeitos entram de uma vez, e um efeito novo no motor aparece sozinho. Os rótulos em pt-BR cobrem os campos e valores mais comuns; os outros aparecem com o identificador legível ("flat bonus") e a lista cresce com o uso.
- **Começar em branco ou copiando do SRD.** A seção da espécie na Homebrew cria um rascunho vazio ou a partir de uma espécie do SRD, buscada pelos canais IPC `contentTemplates` e `contentTemplate` (só o SRD; o conteúdo da campanha já está no estado da mesa).

E as escolhas de implementação:

- **A ficha do Tidy é a moldura, só para leitura:** mostra a projeção da espécie (nome, descrição, tipo de criatura, tamanhos, deslocamento, visão no escuro). O editor fica na aba de progressão, que abre primeiro. Assim nenhuma edição do modelo do Foundry é descartada em silêncio.
- **Validação a cada alteração** pelo schema do motor: o erro aparece junto do campo (`aria-invalid` e `aria-describedby`), o item da lista com erro abre sozinho e um resumo no topo lista os problemas com link para o campo. Salvar fica bloqueado enquanto houver erro.
- **Rascunho local só com as alterações:** sem nada mexido, a tela mostra a versão do Host. Se o Host mudar durante a edição, a tela avisa do conflito e pede para descartar.
- **Prévia de quem é afetado:** ao salvar uma espécie publicada, a confirmação lista os personagens que a usam e avisa que as fichas serão recalculadas.
- O motor já usa a espécie publicada na ficha e na criação de personagem, inclusive no app do jogador.

## Alternativas descartadas

- **Formulários feitos à mão para os efeitos mais comuns:** cobririam pouco, e cada efeito novo exigiria uma tela.
- **Editar pelos campos da ficha do Tidy, traduzindo cada um:** os campos do Foundry (idiomas, avanços, efeitos) não correspondem ao schema; seria preciso recusar a maior parte.
- **Mostrar as fichas afetadas com o diff das escolhas pendentes:** exige calcular as fichas antes e depois no processo main; a lista de nomes cobre o caso comum por ora.

## Consequências

- O mesmo formulário serve para os próximos tipos (antecedentes, talentos, classes, subclasses, magias e criaturas): cada um entra em `content-kinds.ts` com o schema, o modelo em branco e a projeção na ficha.
- Campos que o schema não descreve (valores livres) são editados como JSON.
- `PROTOCOL_VERSION` e o banco não mudam.
