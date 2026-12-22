# 0292 — Importação de rascunhos de pacote

## Contexto

A prévia da nota 0291 identifica os registros compatíveis, mas o pacote
precisa de IDs próprios e resolução de referências antes de criar conteúdo.

## Decisão

Derivar IDs homebrew de SHA-256 sobre a identidade do módulo (ou ID de
exportação para pacotes soltos), pack e documento de origem. Mapear os
campos de referência dos schemas nativos em dois passes; referências de
outro tipo, ausentes ou dependentes de entradas inválidas ficam de fora.
Não alterar texto, IDs de recursos, ações, variantes ou escolhas.
A prévia resolve vínculos internos e IDs exatos do SRD; pacotes sem módulo
ainda dependem do ID de exportação. Não há inferência por nome.

O worker devolve somente conteúdo válido para um plano temporário no main,
com os limites existentes de homebrew. O mestre confirma a criação de
rascunhos pelo Intent content.import_batch (protocolo 261). O Host revalida
o catálogo prospectivo em uma transação, permitindo ciclos internos para
a conferência, preserva definições idênticas e rejeita substituições ou
conflitos. Nenhum rascunho é publicado, nem enviado aos jogadores.

## Consequências

Pequenos pacotes já podem originar rascunhos nativos; nenhuma alteração
de banco. Publicação em grupo de dependências cíclicas, atualização,
pacotes indexados, assets e automações ainda são etapas posteriores.
