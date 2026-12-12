# Estado do desenho

A mesa usa a composição descrita no [guia da interface](DESIGN.md). Durante o combate, a faixa de turnos permanece ao recolher o chat. O mestre tem acesso à edição pela engrenagem e quem controla o token ativo pode encerrar o turno. A grade 2D possui controles de zoom e enquadramento. O diretório e a conversa mantêm seus rascunhos.

## Revisão no Electron

Perfis temporários, com os dois painéis abertos, três personagens, dois tokens e rolagens. As medidas em pixels referem-se à área interna da janela.

| Papel e estado | Janela | Área central do mapa |
| --- | --- | --- |
| Mestre antes do combate | 1600 × 900 | 878 × 840 |
| Mestre em combate | 1600 × 900 | 878 × 769 |
| Jogador em combate | 1920 × 1080 | 1274 × 949 |
| Mestre com o diretório de mapas em combate | 2560 × 1440 | 1838 × 1309 |

O teste de navegação cobre o retorno ao enquadramento inicial, o requisito de origem para cones, a troca de turno com o chat fechado, a edição de iniciativa e a devolução do foco ao fechar o painel com Escape. Os testes de mapa verificam a ocultação de participantes e a passagem de rodada.

A validação com perfis de teste não substitui uma sessão com jogadores. Algumas dicas do estúdio 3D continuam em inglês.
