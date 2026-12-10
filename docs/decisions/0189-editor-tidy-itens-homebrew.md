# 0189 — Editor Tidy de itens homebrew

## Contexto
O catálogo de rascunhos e a publicação inicial (0187, 0188) precisam de uma interface para o mestre.

## Decisão
Painel lateral exclusivo do mestre para criar equipamento simples ou arma modelo, editar a definição usando a ficha de item Tidy e seu contrato de salvamento com revisão, excluir rascunho e publicar explicitamente. A ficha usa a identidade do registro, não de uma instância de inventário. Campos ainda não mapeados são recusados; a publicação fica desabilitada enquanto a ficha estiver aberta. Itens publicados são somente leitura.

## Alternativas descartadas
Editar o SRD, reutilizar a ficha de instância ou aceitar silenciosamente campos sem correspondência.

## Consequências
Atualiza o lockfile para a distribuição Tidy verificada com o contrato de salvamento. Sem alteração adicional de protocolo ou banco além da publicação (0188). Atividades, efeitos complexos e formulários completos permanecem pendentes.
