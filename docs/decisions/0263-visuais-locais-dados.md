# 0263 - Visuais pessoais de dados

## Contexto

Os dados da campanha definem as faces e o resultado no Host. Os jogadores também precisam criar e equipar visuais sem alterar regras ou publicar arquivos pessoais. A tabela já possui identificadores de materiais, texturas e estilos compartilhados.

## Decisão

Usar a biblioteca local validada e limitada a 32 designs por jogador, em armazenamento do renderer, com equipamento por formato de dado. Vínculos com denominações personalizadas pertencem à campanha e ao jogador. Um vínculo incompatível ou cujo design foi removido não altera o resultado. O visual pessoal só equipa rolagens do próprio jogador; vínculos de campanha mudam a apresentação local. Um design publicado, acabamento explícito da mesa ou dado compartilhado tem prioridade sobre o visual local. Estilos específicos de ator e mesa continuam aplicados por campo.

A mesma fábrica Three.js desenha as faces no preview e na bandeja. Os materiais, texturas procedurais e reflexos de estúdio são locais e não usam mídias do Foundry. Não há alterações ao protocolo, IPC, banco da campanha ou motor de regras.

## Consequências

Os valores imutáveis das faces autorizadas pelo Host não são substituídos pelo design. A biblioteca pessoal não é enviada a outros jogadores; o renderer usa apenas os estilos compartilhados permitidos. A importação/exportação, imagens, GLB e edição de glyphs ficam para os próximos marcos.
