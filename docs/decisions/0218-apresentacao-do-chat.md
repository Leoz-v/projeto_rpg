# 0218 — Apresentação do chat e dos resultados

## Contexto

A ficha compartilha características e magias como texto, com título, origem ou dados de conjuração e descrição. Era difícil separar essas partes no histórico, distinguir os autores e comparar os resultados de vários alvos.

## Decisão

O renderer identifica o formato de compartilhamento da ficha, inclusive nas mensagens antigas. O React cria os elementos de texto permitidos. Não há execução de HTML, carregamento de mídia nem interpretação de comandos dentro de uma descrição. A mensagem mantém o autor informado pelo Host.

A assinatura mostra uma cor e as iniciais do jogador ou a coroa do mestre. O chat atribui as cores pela ordem dos jogadores na mesa, incluindo os desconectados. A paleta de oito cores se repete em grupos maiores.

A indicação de sucesso ou falha combina texto, símbolo e cor por resultado. O chat usa o veredito da sessão e preserva o sigilo. Uma fórmula avulsa não recebe um resultado de teste com base apenas no total.

O histórico mede a posição antes de receber cada nova entrada. Quem estiver lendo mais acima pode usar **Novas mensagens** para voltar ao fim.

## Alternativas descartadas

Criar um novo tipo de mensagem exigiria atualizar o protocolo e tratar o histórico em dois formatos. Aceitar HTML livre permitiria a um participante inserir elementos externos na interface.

## Consequências

A formatação permanece local, sem mudanças no protocolo, no banco ou na ficha. Um texto escrito no mesmo formato de uma descrição também ganha a apresentação de referência. Isso não cria uma rolagem ou ação de jogo. O limite de 2.000 caracteres do envio permanece.
