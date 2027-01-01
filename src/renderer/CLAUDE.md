# Interface da mesa e mapa

Complementa o [`CLAUDE.md`](../../CLAUDE.md) da raiz. Fichas, homebrew, editor 3D e dados têm guia próprio na pasta deles.

- `canvas/`: palco 2D. `canvas3d/`: mapas 3D e editor. `components/`: telas. `store/`: estado reativo. `styles/`: folhas de estilo. `startup/`: abertura. `tutorial/`: tutorial e guias. A CSP fica em `index.html`.
- O main envia só as mudanças do estado; um efeito que consulta o main declara todas as partes do estado de que depende (nota 0267, no guia do main).

## Interface

- **Fichas da campanha (0404)** A engrenagem administra pasta, dono e compartilhamento de personagens, NPCs, itens e magias. Somente o mestre abre o Compêndio e copia entradas para Fichas.

- Uso do carrossel de turnos: [`carrossel-de-combate.md`](../../docs/carrossel-de-combate.md).
- A capa do lobby usa componentes locais do React Bits em `src/renderer/src/components/react-bits/`. O registro em `components.json` usa as variantes TypeScript com CSS. O brilho e as brasas respeitam a preferência de movimento reduzido (nota 0382).
- A entrada separa mestre e jogador. A mesa combina mapa central, ferramentas por papel e atividade independente. O React mantém os rascunhos e o perfil local guarda a largura dos painéis ([decisão 0216](../../docs/decisions/0216-interface-da-mesa.md)). A ordem dos turnos ocupa uma faixa sob o mapa, independente do chat ([decisão 0217](../../docs/decisions/0217-combate-independente-do-chat.md)). No chat, o React formata o texto compartilhado e distingue os autores e os resultados resolvidos pelo Host ([decisão 0218](../../docs/decisions/0218-apresentacao-do-chat.md)). Consulte o [guia de navegação e estilos](../../design/DESIGN.md).
- As confirmações usam `confirmAction` ou `confirmThen` (`store/confirm.ts`), com o visual do app, nunca `window.confirm` ([decisão 0270](../../docs/decisions/0270-confirmacoes-do-app.md)).
- As esperas usam `LoadingNotice`, que surge depois de 0,3 s sem bloquear a mesa e mostra a porcentagem dos arquivos vindos do Host (`store/loading.ts`). Entrar numa mesa pode ser cancelado ([decisão 0271](../../docs/decisions/0271-avisos-de-carregamento.md)).
- A abertura mostra uma barra por etapas reais (`src/renderer/src/startup/`). A mesa carrega depois da tela inicial: `App`, `Lobby` e o que eles usam não importam a mesa por valor. Todo `.css` entra em `src/renderer/src/styles/index.ts`, na ordem da cascata ([decisão 0318](../../docs/decisions/0318-abertura-em-etapas.md)).
- O tutorial guiado aparece na primeira visita à tela inicial, à mesa do mestre e à do jogador, e volta pelo botão "?", inteiro ou por tópico. O conteúdo são dados em `src/renderer/src/tutorial/topics.ts`: mudou um painel ou o uso dele, atualize o tópico ([decisão 0312](../../docs/decisions/0312-tutorial-guiado.md)). Os guias avançados, em `guides.ts`, explicam uma ferramenta por vez e só abrem pela ajuda: mudou a ferramenta, atualize o guia ([decisão 0329](../../docs/decisions/0329-guias-avancados.md)).
- Em Cenas da campanha, o mestre pode pré-visualizar e transferir o grupo para uma cena 2D fora de combate (nota 0257).
- Em Encontros, o mestre pode instanciar os tokens ocultos e revelar o grupo pelo encontro salvo (nota 0253).
- **Rolagens no chat:** o total fica na margem direita, com o veredito em `.roll-score`; o dano usa `DamageBreakdown`, em colunas ([nota 0402](../../docs/decisions/0402-alinhamento-das-rolagens.md)).
- **Voz:** o som vai direto entre as telas por WebRTC (`voice/`), sem servidor externo. Enquanto a ligação direta com alguém não está aberta, vai em Opus pela conexão da mesa (`voice-relay.ts`, [nota 0400](../../docs/decisions/0400-voz-pela-mesa.md)). O filtro do microfone roda num AudioWorklet, para não parar com a janela minimizada. Quem pode ouvir quem vem de `VoiceRoster`, nunca da tela ([nota 0398](../../docs/decisions/0398-chat-de-voz.md)).
- O app fala só em "rede virtual", sem citar programas; as opções e o passo a passo ficam no `README.md`.
- As ferramentas de cada papel ficam no cabeçalho. Recolher o painel libera toda a margem esquerda ([decisão 0219](../../docs/decisions/0219-ferramentas-no-cabecalho.md)).
- Opções centraliza as preferências e Sobre; Sessão mantém participantes, conexão e operações da campanha (nota 0309).
- A preferência pessoal de unidades de medida (`ft`/`m`, `lb`/`kg`, `mi`/`km`) fica em **Opções → Unidades de medida** (`store/measurements.ts`) e usa conversões arredondadas apenas na exibição, sem alterar regras nem estado compartilhado ([nota 0383](../../docs/decisions/0383-unidades-de-medida.md)).
- As regras homebrew opcionais da campanha (crítico, Exaustão ao cair a 0 PV, componentes materiais, poções de cura e flanqueamento) ficam em **Opções → Campanha → Regras homebrew**, persistidas na campanha (`homebrewRules`), visíveis a todos os jogadores e editadas apenas pelo mestre via Host (`homebrew_rules.configure`), com toda a resolução no motor de regras ([nota 0384](../../docs/decisions/0384-regras-homebrew.md)).
- A janela abre maximizada por padrão e o menu nativo fica oculto; Tela e janela permite escolher a inicialização, escala da interface, restaurar a posição e o menu e alternar tela cheia, também pelo botão no cabeçalho e F11 (nota 0311).

## Mapa

- **Alvos marcados pelos outros** aparecem no 2D e no 3D com o mesmo desenho (`canvas/target-pips.ts`, [nota 0403](../../docs/decisions/0403-alvos-dos-outros-no-3d.md)).
- **O mapa 2D só é desenhado quando algo muda:** código que altera a cena do `MapStage` por um caminho novo chama `frames.request()`; sem isso, a mudança demora até 1 s para aparecer ([nota 0389](../../docs/decisions/0389-mapa-2d-desenhado-sob-demanda.md)).
- **Arte dos tokens:** `canvas/token-artwork.ts` reconhece pela transparência a arte pronta, desenhada inteira e sem moldura; o resto é retrato recortado no disco. Vale no 2D e no 3D ([nota 0393](../../docs/decisions/0393-arte-pronta-nos-tokens.md)). Zoom, posição, forma, moldura e cor ficam em `token.look`, editados em Aparência no menu do token; as molduras são dados em `canvas/token-frame.ts`, usados pelos dois mapas e pela prévia ([nota 0394](../../docs/decisions/0394-aparencia-dos-tokens.md)).
- **Marcas e movimento dos tokens:** condições e efeitos viram ícones (`canvas/token-marks.ts`), e o token desliza até a posição confirmada (`canvas/token-glide.ts`). O deslize é só aparência: regras, visão, efeitos e o clique usam `token.position`, nunca a posição desenhada ([nota 0395](../../docs/decisions/0395-leitura-e-movimento-dos-tokens.md)).
- **Efeitos de ataques e magias no mapa:** cada tela desenha golpes, projéteis, áreas os números de dano e cura e os sons a partir das entradas novas do chat que já recebeu filtradas, depois dos dados 3D; sem mudar o protocolo nem reconhecer magias pelo nome. Quem não vê o atacante só vê o efeito no alvo. Vale nos mapas 2D e 3D ([nota 0277](../../docs/decisions/0277-efeitos-de-ataques-no-mapa.md)).
- No mapa 3D, os efeitos usam malhas nativas `@pixi/3d` com oclusão de profundidade, recorte pela máscara de visão e camadas de solo/altura real; os números seguem na `hudLayer` ([nota 0380](../../docs/decisions/0380-efeitos-nativos-em-3d.md)).
- Uma magia pode declarar outra aparência em `Spell.animation`, só visual ([nota 0278](../../docs/decisions/0278-animacao-das-magias.md)).
- O estúdio de efeitos, no Homebrew do mestre, cria efeitos descritos como dados (`src/shared/map-effect.ts`) com o mesmo desenho da mesa ([nota 0289](../../docs/decisions/0289-estudio-de-efeitos.md)) e oferece prévia em 2D e 3D ([nota 0380](../../docs/decisions/0380-efeitos-nativos-em-3d.md)).
- O mestre salva os efeitos na campanha, liga a magias e armas sem alterar o SRD e importa sons curtos; o Host anota o efeito na entrada do chat e envia aos jogadores só a aparência em uso ([nota 0290](../../docs/decisions/0290-efeitos-da-campanha.md)).
- O modo avançado soma camadas próprias numa linha do tempo ([nota 0291](../../docs/decisions/0291-camadas-dos-efeitos.md)).
- **Ajuste fino de fontes de luz:** o mestre oculta os ícones localmente e seleciona emissores para ajustar a posição em 2D/3D. Os offsets persistem na campanha, sem mover tokens ou o documento 3D; o Host recalcula a visão (nota 0308).
