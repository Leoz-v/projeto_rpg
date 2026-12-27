# Estado do desenho

A mesa usa a composição descrita no [guia da interface](DESIGN.md). Durante o combate, a faixa de turnos permanece ao recolher o chat. O mestre tem acesso à edição pela engrenagem e quem controla o token ativo pode encerrar o turno. A grade 2D possui controles de zoom e enquadramento. O diretório e a conversa mantêm seus rascunhos.

## Revisão no Electron

A [decisão 0219](../docs/decisions/0219-ferramentas-no-cabecalho.md) substitui a faixa de 76 px por ferramentas no cabeçalho. Na revisão, os perfis temporários de mestre e jogador dividiram a mesma campanha com cinco personagens, três cenas, um token e mensagens. As medidas em pixels referem-se à área interna da janela, antes do combate, com a conversa aberta.

| Papel e painel | Janela | Área central do mapa |
| --- | --- | --- |
| Mestre com o painel aberto | 1600 × 900 | 994 × 840 |
| Mestre com o painel recolhido | 1600 × 900 | 1258 × 840 |
| Mestre com o diretório de fichas | 1920 × 1080 | 1314 × 1020 |
| Mestre com o diretório de fichas | 2560 × 1440 | 1954 × 1380 |

A largura inicial do painel passou de 304 para 264 px. Uma largura personalizada tem prioridade. O perfil também guarda a escolha de recolher o painel. O teste de navegação verifica que recolher devolve os 264 px ao mapa para ambos os papéis e que a seleção de um token separa a edição da criação.

O teste de navegação cobre o retorno ao enquadramento inicial, o requisito de origem para cones, a troca de turno com o chat fechado, a edição de iniciativa e a devolução do foco ao fechar o painel com Escape. Os testes de mapa verificam a ocultação de participantes e a passagem de rodada.

A validação com perfis de teste não substitui uma sessão com jogadores. Os rótulos, materiais, formas, líquidos e modelos distribuídos do estúdio 3D foram localizados para pt-BR (nota 0366).
