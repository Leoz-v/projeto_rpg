# Interface da mesa virtual

A primeira ação depende do papel. Quem mestra escolhe a campanha e prepara uma cena. Quem joga informa o endereço e abre uma ficha. A [pesquisa de referências](02-references.md) explica por que mapa, documentos e conversa têm áreas independentes. As medidas da última revisão estão em [estado do desenho](state.md).

## Acesso durante a partida

| Destino | Como acessar | Quem usa |
| --- | --- | --- |
| Fichas | Buscar personagem ou jogador, abrir retrato, criar personagem e consultar grupos, veículos e facções | Ambos, com as permissões da mesa |
| Mapas | Criar, importar, escolher a cena ou abrir o estúdio 3D | Mestre |
| Tokens | Escolher um token da cena para editar ou usar o botão de adicionar para voltar à criação. Também é possível arrastar uma ficha para a cena ou usar o alfinete na lista de personagens | Mestre |
| Encontros | Preparar o encontro, abrir a ficha de encontro, iniciar combate | Mestre |
| Combate | Acompanhar a ordem sob o mapa e passar a vez. A engrenagem permite ao mestre editar a iniciativa, incluir ou remover participantes e encerrar o combate | Ambos, durante o combate |
| Jornada | Descanso, passagem de tempo e viagem | Mestre |
| Compêndio | Biblioteca na barra lateral com busca, ordenação, filtros contextuais, cartões com token/arte, arraste direto para fichas/mapa e abertura da ficha por duplo clique ou botão direito; janelas dedicadas de Homebrew e Importar (Compendium Studio, pacotes locais e JSON) | Ambos (Homebrew e Importar só para o mestre) |
| Opções | Temas e regras das fichas e janelas de Dados 3D, Carrossel de combate e VTT (efeitos, mira, tela e janela, Sobre) | Ambos |
| Tela cheia | Botão no cabeçalho ou F11; as preferências de inicialização, escala, posição e menu ficam em Opções → VTT → Tela e janela | Ambos |
| Sessão | Consultar participantes e pedidos de rolagem. O anfitrião pode copiar o endereço e exportar a campanha com pacotes ativos | Ambos |
| Mapa | Alternar visualização, mirar, medir e acessar o menu do token. Em 2D, usar os controles de zoom e enquadramento no canto inferior direito. O mestre coloca gabaritos em Área livre. Ferramentas de edição seguem as permissões do mestre | Ambos |
| Chat | Responder às pendências, enviar mensagens ou rolar dados | Ambos |
| Voz | Botão de fone no cabeçalho: entrar e sair, volume de cada pessoa e modo do microfone. O mudo fica ao lado durante a conversa; o mestre também silencia e reserva conversas. Aparelhos e tecla ficam em Opções → VTT → Voz | Ambos |
| Ajuda | Botão "?" no canto superior direito da tela inicial e da mesa: tutorial completo ou um tópico, que aparece sozinho na primeira visita, e Guias avançados, por ferramenta | Ambos |
| Janelas abertas | Trazer uma ficha à frente ou restaurá-la pelo cabeçalho | Ambos, quando há janelas abertas |

O cabeçalho reúne as ferramentas de cada papel. O jogador vê Fichas, Compêndio, Opções e Sessão. O mestre também tem Mapas, Tokens, Encontros e Jornada, além de editar Homebrew no Compêndio. Repetir a seleção recolhe o painel. O botão de recolher e a tecla Esc dentro do painel, fora dos campos e diálogos, devolvem o foco à ferramenta. As janelas das fichas conservam seu conteúdo e seus temas. As janelas de opções de dados, carrossel e VTT compartilham a estrutura de navegação por categorias e usam um seletor de seção em telas estreitas.

## Navegação pelo teclado

- Nas barras de ferramentas da mesa, dos mapas 2D e 3D e da prévia do grid, use ← e → para mover o foco. Tab sai da barra. Quando uma ferramenta do mapa está aberta, Tab entra no painel e Esc, fora dos campos, volta ao botão da ferramenta.
- Nas seções da barra lateral, Enter e Espaço alternam entre abrir e recolher. Cada seção salva a escolha no perfil local.
- Nas abas de atributos e de seleção do grid, use ← e → para explorar as opções e Enter ou Espaço para confirmar a troca. Assim, mover o foco preserva o rascunho. Na lista de tamanhos recomendados, ↑ e ↓ atualizam a prévia.
- Nos diálogos modais, Tab e Shift+Tab circulam pelos controles. Esc fecha o diálogo e o foco volta ao controle que o abriu, se ele continuar disponível.

Para uma espera, use `LoadingNotice`: diga o que está acontecendo e, se for um arquivo que vem do Host, passe `asset` para mostrar a porcentagem. Não bloqueie a mesa durante a espera. Se ela puder falhar, ofereça "Tentar de novo"; se puder demorar sem saída, "Cancelar" ([decisão 0271](../docs/decisions/0271-avisos-de-carregamento.md)).

Para pedir uma confirmação, use `confirmAction` ou `confirmThen` (`store/confirm.ts`), nunca `window.confirm`. O título faz a pergunta e nomeia o alvo, o detalhe diz as consequências, e o botão leva o nome da ação. Marque com `danger` o que apaga ou encerra algo ([decisão 0270](../docs/decisions/0270-confirmacoes-do-app.md)).

No renderer, use `ModalDialog` com `ModalTitle` para diálogos bloqueantes e `ModeTabs` para modos que exigem confirmação. Esses componentes compartilham o comportamento do React Aria. O CSS da mesa define a aparência e os componentes de cada tela mantêm os dados dos formulários.

## Composição e estados

- Cabeçalho de 60 px. Durante o combate, a ordem dos turnos ocupa uma faixa de cerca de 70 px sob a cena. A conversa mantém a mesma altura. Ferramentas começam com 264 px e a conversa com 342 px, dentro dos limites da janela. O mapa ocupa o restante. Acima de 1200 px, arrastar os divisores ou usar as setas muda as larguras no perfil local. Clique duplo volta ao padrão. Até 1080 px, chat e painel se alternam.
- A entrada mantém um rascunho por papel. A mesa mantém cada ferramenta montada ao alternar painéis. Antes de uma cena, o mestre pode abrir mapas ou convidar participantes. O jogador pode abrir fichas.
- Na rolagem rápida, escolher quantidade, visibilidade e dado. A mensagem em edição permanece no campo. Fórmulas digitadas usam a visibilidade do próprio comando. O Host continua resolvendo cada intenção.
- Em **Exibir no chat**, a característica ou magia aparece com título, origem ou dados de conjuração e descrição. Textos extensos permitem expandir e recolher. **Novas mensagens** volta ao fim do histórico sem interromper a leitura.
- A barra da mensagem oferece negrito, itálico, código, citação e lista. Ctrl/Cmd+B e Ctrl/Cmd+I alternam a ênfase na seleção. Enter envia e Shift+Enter quebra a linha.
- A coroa identifica o mestre. Cada jogador ganha iniciais e uma cor, repetida após oito jogadores. Um teste resolvido usa verde com marca de confirmação ou vermelho com cruz, além do resultado por escrito. Rolagens sem veredito preservam a indicação dos dados e do total.
- Verificar o fluxo completo em 1600 × 900 e 1920 × 1080, e conferir 2560 × 1440. Testar também a janela compacta, nomes longos, listas vazias e controles pelo teclado.

## Aparência

[Variáveis de estilo](../src/renderer/src/styles/tokens.css) definem fundo carvão, superfícies elevadas, texto claro, dourado para ações e vermelho queimado para seleção. Reservar o verde para estados positivos e a cor de erro para falhas e ações destrutivas. Combinar cor com rótulos, bordas e estados acessíveis. O foco tem contorno de 2 px.

Girassol identifica campanha, painéis e totais de rolagem. Signika Negative atende listas, controles e mensagens. Os ícones da navegação e das ferramentas principais usam o componente SVG `Icon`. O botão fornece o nome acessível. Os sete dados usam contornos vetoriais em React. Controles usam transições de 140 ms, os painéis entram em 220 ms e o combatente da vez ganha destaque em 320 ms. Respeitar a preferência por movimento reduzido.

O arquivo [wizardtower.png](../src/renderer/src/assets/wizardtower.png), de JAP, vem de [Oil painting landscapes](https://opengameart.org/content/oil-painting-landscapes) sob [CC0](https://creativecommons.org/publicdomain/zero/1.0/). A entrada e a espera usam a imagem localmente, sem conexão externa. A moldura e as marcas a cada cinco casas aparecem apenas na grade vazia. As rolagens manuais públicas usam fundo de pergaminho e texto escuro. As secretas preservam o rótulo, o contorno pontilhado e o fundo escuro.
