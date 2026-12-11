# 0216 — Acesso às ferramentas durante a partida

## Contexto

A mesa reunia ações de preparação, gerenciamento de fichas e jogo em uma lista comprida. Uma troca de tarefa podia afastar os controles do mapa ou esconder uma decisão que chegava pelo chat.

## Decisão

Separar a entrada por papel. Durante a partida, manter o mapa ao centro e oferecer um painel de tarefa e uma coluna de atividade independentes. O jogador usa o cabeçalho e o mestre tem uma faixa com as ferramentas adicionais. O [guia da interface](../../design/DESIGN.md) registra os destinos.

`TableScreen` escolhe as ferramentas disponíveis. `TableFrame` guarda a largura dos painéis no perfil local, deixando a árvore de jogo estável durante o arraste. Os renderizadores observam as dimensões do contêiner. O gerenciador de janelas continua responsável pela abertura, foco e minimização das fichas.

## Alternativas descartadas

Uma única coluna de abas esconderia a conversa durante a preparação. Janelas soltas para toda ferramenta exigiriam reorganizar a mesa a cada mudança de cena.

## Consequências

Painéis ocultos permanecem montados para preservar rascunhos e continuam recebendo atualizações. Telas estreitas alternam atividade e ferramentas. O diretório e os dados rápidos reutilizam as intenções existentes. Persistência da campanha, protocolo, motor de regras e conteúdo das fichas permanecem iguais.
