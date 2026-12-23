# 0317 — Mídias e vínculos nas referências do Studio

Um diário pode conter uma página ilustrada sem texto. Uma tabela pode
ter resultados com imagens e vínculos. A consulta da biblioteca preserva
essas seções e indica mídia ausente mesmo quando o texto está vazio.

O Host aceita somente caminhos de asset do contrato, consulta o índice
da revisão selecionada e devolve o hash de uma imagem instalada com
sucesso. O renderer carrega a imagem pelo protocolo local sob demanda.
Não há abertura de endereços externos, injeção de HTML ou consulta
aos arquivos de outra revisão.

A prévia limita cada seção a 8.000 caracteres e o total a 32.000,
com até 100 seções e 50 destinos distintos. O painel sinaliza cortes e
destinos ausentes. O histórico local mantém até 16 entradas anteriores.
As características continuam disponíveis para consulta sem duplicar
benefícios incorporados a outras regras. A cópia para diários nativos
continua textual. A mudança dispensa migração e alteração de rede.
