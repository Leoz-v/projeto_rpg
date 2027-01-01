import type { TutorialPlace } from './progress';
import { GM, NO_MAP, PLAYER, TABLE, type TutorialStep, type TutorialTopic } from './topic';

/**
 * O conteúdo do tutorial (nota 0312), só dados. Cada passo aponta para um
 * elemento da tela por um seletor; `e2e/tutorial.spec.ts` percorre todos e
 * falha se um deles deixar de existir.
 */

const HELP: TutorialStep = {
  title: 'Ajuda sempre à mão',
  text: 'Este botão abre o tutorial de novo, completo ou só no tópico em que você tem dúvida. Em Guias avançados, cada ferramenta é explicada a fundo.',
  target: '.help-button',
};

export const TUTORIAL_TOPICS: readonly TutorialTopic[] = [
  {
    id: 'welcome',
    title: 'Primeiros passos',
    summary: 'O que é o VTT e os dois papéis da mesa',
    icon: 'sparkles',
    places: ['lobby'],
    steps: [
      { title: 'Boas-vindas ao VTT', text: 'Este é o seu espaço para jogar com os amigos: mapa, fichas, dados e chat no mesmo lugar. Vamos ver onde fica cada coisa? Leva menos de um minuto.' },
      { title: 'Escolha o seu papel', text: 'Mestre cria e hospeda a mesa. Jogador entra na mesa de alguém. Você pode ser mestre em uma campanha e jogador em outra.', target: '.roles' },
    ],
  },
  {
    id: 'host',
    title: 'Hospedar uma mesa',
    summary: 'Criar uma campanha e abri-la para o grupo',
    icon: 'crown',
    places: ['lobby'],
    steps: [
      { title: 'Hospedar uma mesa', text: 'Dê um nome à campanha, ou escolha uma já criada, informe seu nome e hospede. A campanha fica salva neste computador. Deixe o app aberto durante a sessão: fechar encerra a mesa para todos.', target: '.lobby-content form:not([hidden])', needs: { lobby: 'host' } },
      { title: 'Senha, porta e limite de jogadores', text: 'A senha é opcional. A porta quase nunca precisa mudar. Para jogar pela internet, todos precisam estar na mesma rede virtual.', target: '.lobby-content form:not([hidden]) .connection-fields', needs: { lobby: 'host' } },
    ],
  },
  {
    id: 'join',
    title: 'Entrar em uma mesa',
    summary: 'Usar o endereço que o mestre enviou',
    icon: 'hat-wizard',
    places: ['lobby'],
    steps: [
      { title: 'Entrar em uma mesa', text: 'Cole o endereço que o mestre enviou, informe seu nome e, se houver, a senha. A mesa precisa estar aberta no computador do mestre.', target: '.lobby-content form:not([hidden])', needs: { lobby: 'join' } },
      { ...HELP, text: 'Este botão abre o tutorial de novo. Dentro da mesa ele mostra outros tópicos, como fichas, mapa e combate.' },
    ],
  },
  {
    id: 'overview',
    title: 'Visão geral da mesa',
    summary: 'As áreas da tela e o que há em cada uma',
    icon: 'compass',
    places: TABLE,
    steps: [
      { title: 'Conheça a mesa', text: 'Vamos passar pelas áreas da tela. Use Avançar e Voltar, ou as setas do teclado. Dá para pular quando quiser.' },
      { title: 'Ferramentas', text: 'Cada botão abre um painel à esquerda. Clique de novo no mesmo botão para recolher o painel e dar mais espaço ao mapa.', target: '.tool-buttons' },
      { title: 'A cena', text: 'O centro da tela mostra o mapa que o mestre abriu. As fichas abrem em janelas por cima dele, que você pode mover e minimizar.', target: '.map, .waiting' },
      { title: 'Chat e rolagens', text: 'Conversas, rolagens e resultados aparecem aqui. O botão Chat, no topo, mostra ou esconde esta área e avisa quando há algo pendente.', target: '#table-feed', needs: { chat: true } },
      HELP,
    ],
  },
  {
    id: 'sheets',
    title: 'Personagens',
    summary: 'Personagens, NPCs, itens e magias',
    icon: 'address-book',
    places: TABLE,
    steps: [
      { title: 'Personagens', text: 'Crie seu personagem pelo botão + ou digite o nome no formulário. Use a busca e as pastas para encontrar fichas. O mestre pode compartilhar uma ficha para leitura ou para jogar e editar.', target: '.characters', needs: { tool: 'sheets' } },
      { title: 'Montar a ficha', text: 'Na ficha, ative o Modo Edição para escolher espécie, antecedente e classe, e para subir de nível. Os valores são calculados a partir dessas escolhas: você não precisa somar bônus à mão.', target: '#tool-sheets', needs: { tool: 'sheets' } },
      { title: 'Usar a ficha', text: 'Fora da edição, clique em uma perícia, salvaguarda ou ataque para rolar. O resultado sai no chat com os bônus já somados.', target: '#tool-sheets', needs: { tool: 'sheets' } },
    ],
  },
  {
    id: 'gm-maps',
    title: 'Preparar mapas',
    summary: 'Criar cenas, trocar de mapa e usar a névoa',
    icon: 'map',
    places: GM,
    steps: [
      { title: 'Cenas da campanha', text: 'Crie um mapa 2D a partir de uma imagem, ou monte um mapa 3D no estúdio. Clique em uma cena da lista para levá-la à mesa.', target: '.scenes', needs: { tool: 'maps' } },
      { title: 'Névoa de guerra', text: 'A névoa esconde dos jogadores o que os personagens ainda não viram. Aqui você a liga e revela ou cobre partes do mapa.', target: '#table-panel [aria-label="Névoa de guerra"]', needs: { tool: 'maps' }, missing: NO_MAP },
    ],
  },
  {
    id: 'gm-tokens',
    title: 'Tokens e monstros',
    summary: 'Colocar criaturas e personagens no mapa',
    icon: 'chess-pawn',
    places: GM,
    steps: [
      { title: 'Colocar monstros', text: 'Busque um monstro do compêndio e coloque-o no mapa. O token já nasce com PV, ataques e ficha. Cada token tem o próprio estado, mesmo vindo do mesmo monstro.', target: '#table-panel [aria-label="Tokens"]', needs: { tool: 'tokens' }, missing: NO_MAP },
      { title: 'Colocar personagens', text: 'Arraste um personagem da lista para o mapa, ou use o alfinete ao lado do nome dele.', target: '.characters', needs: { tool: 'sheets' } },
    ],
  },
  {
    id: 'map',
    title: 'Mover e navegar no mapa',
    summary: 'Tokens, câmera e menu rápido',
    icon: 'map-pin',
    places: TABLE,
    steps: [
      { title: 'Mover tokens', text: 'Clique para selecionar um token que você controla e arraste para movê-lo. As teclas W, A, S e D também movem. Duplo clique abre a ficha.', target: '.map', missing: NO_MAP },
      { title: 'Menu rápido do token', text: 'Clique com o botão direito em um token para ver PV, marcar como alvo ou abrir a ficha. Nos seus tokens, Aparência ajusta a imagem e a moldura.', target: '.map', missing: NO_MAP },
      { title: 'Zoom e enquadramento', text: 'Use a roda do mouse ou estes botões para aproximar. O último enquadra o mapa inteiro.', target: '.map-zoom', missing: 'Aparece com um mapa 2D aberto.' },
    ],
  },
  {
    id: 'map-tools',
    title: 'Ferramentas do mapa',
    summary: 'Régua, marcadores, luz e sinais',
    icon: 'ruler',
    places: TABLE,
    steps: [
      { title: 'Barra do mapa', text: 'Passe o mouse em cada ícone para ver o nome. Aqui ficam a troca entre 2D e 3D, os alvos, a régua, os marcadores da cena e a luz.', target: '.map .map3d-hud', missing: NO_MAP },
      { title: 'Régua', text: 'Mede distâncias e áreas em pés. A tecla R liga e desliga.', target: '.map .map3d-hud [aria-label="Régua"]', missing: NO_MAP },
      { title: 'Chamar a atenção', text: 'Fora de combate, segure Ctrl e clique em um ponto vazio do mapa 2D para sinalizar esse lugar ao grupo.', target: '.map', missing: NO_MAP },
    ],
  },
  {
    id: 'gm-map-tools',
    title: 'Paredes, luz e áreas',
    summary: 'As ferramentas do mapa só do mestre',
    icon: 'door-open',
    places: GM,
    steps: [
      { title: 'Paredes e portas', text: 'Desenhe paredes, portas e janelas no mapa 2D. Elas bloqueiam a visão e o movimento.', target: '.map .map3d-hud [aria-label="Paredes"]', missing: 'Aparece com um mapa 2D aberto.' },
      { title: 'Luz', text: 'Defina a luz do ambiente e coloque tochas e outras fontes. A visão de cada personagem leva isso em conta.', target: '.map .map3d-hud [aria-label="Luz"]', missing: NO_MAP },
      { title: 'Área livre', text: 'Marca uma área no mapa para o grupo ver, como fumaça ou terreno difícil, sem precisar de uma magia.', target: '.map-areas', missing: 'Aparece com um mapa 2D aberto.' },
    ],
  },
  {
    id: 'targets',
    title: 'Alvos, ataques e magias',
    summary: 'Marcar um alvo e atacar pela ficha',
    icon: 'crosshairs',
    places: TABLE,
    steps: [
      { title: 'Marcar um alvo', text: 'Segure Alt e clique em um token para marcá-lo. Com Shift junto, você marca vários. Alt+C limpa todos. Este botão reúne as opções de mira.', target: '.map .map3d-hud [aria-label^="Alvos"]', missing: NO_MAP },
      { title: 'Atacar ou conjurar', text: 'Com o alvo marcado, abra a ficha e clique no ataque ou na magia: o alvo já vem escolhido. O dano vira uma proposta no chat para o mestre aplicar.', target: '#tool-sheets', needs: { tool: 'sheets' } },
    ],
  },
  {
    id: 'gm-combat',
    title: 'Encontros e combate',
    summary: 'Iniciar o combate e conduzir os turnos',
    icon: 'shield-halved',
    places: GM,
    steps: [
      { title: 'Iniciar o combate', text: 'Com os tokens no mapa, escolha quem participa e inicie o combate. Aqui você também calcula a dificuldade e guarda encontros prontos.', target: '#table-panel', needs: { tool: 'encounters' } },
      { title: 'Sortear um encontro', text: 'Em Encontro, escolha dificuldade e ambiente e sorteie um grupo na medida dos personagens. Você revisa antes de colocar os tokens no mapa.', target: '#table-panel [aria-label="Cálculo de encontro"]', needs: { tool: 'encounters' } },
      { title: 'Usar tabelas aleatórias', text: 'Em Tabelas aleatórias, comece de uma tabela pronta, cole a de um livro seu ou monte a sua. O resultado sai no chat e, se tiver criaturas, o botão Preparar encontro as leva para o mapa. Itens e moedas vão para o saque por Guardar tesouro.', target: '#table-panel [aria-label="Tabelas aleatórias"]', needs: { tool: 'encounters' } },
      { title: 'Conduzir os turnos', text: 'A ordem dos turnos aparece em uma faixa junto ao mapa. Role as iniciativas, comece a rodada e passe a vez por ali. A engrenagem edita os participantes.', target: '.battle-dock', missing: 'A faixa aparece quando o combate começa.' },
    ],
  },
  {
    id: 'player-combat',
    title: 'Sua vez no combate',
    summary: 'Iniciativa, turno e testes pedidos',
    icon: 'shield-halved',
    places: PLAYER,
    steps: [
      { title: 'Ordem dos turnos', text: 'Durante o combate, uma faixa junto ao mapa mostra a ordem. Nela você rola a iniciativa do seu personagem e encerra o seu turno.', target: '.battle-dock', missing: 'A faixa aparece quando o mestre inicia o combate.' },
      { title: 'Testes e reações', text: 'Quando o mestre pedir um teste, um aviso aparece na tela. Reações e escolhas pendentes ficam no chat.', target: '#table-feed', needs: { chat: true } },
    ],
  },
  {
    id: 'chat',
    title: 'Chat e dados',
    summary: 'Rolar em público ou em segredo',
    icon: 'dice-d20',
    places: TABLE,
    steps: [
      { title: 'Rolagem rápida', text: 'Escolha quantos dados e clique no tipo para rolar. Para outro tamanho, de 1 a 100 lados, digite o número ao lado do d. O botão Pública alterna para Secreta: só quem rolou e o mestre veem o resultado.', target: '.dice-tray', needs: { chat: true } },
      { title: 'Mensagens e fórmulas', text: 'Escreva para a mesa ou digite uma fórmula: /r 2d6+3 rola em público, /gr 1d20 em segredo e /tray 2d6 permite arremessar os dados.', target: '.composer', needs: { chat: true } },
    ],
  },
  {
    id: 'gm-journey',
    title: 'Descanso e viagem',
    summary: 'Tempo, descansos, armadilhas e perigos',
    icon: 'compass',
    places: GM,
    steps: [
      { title: 'Jornada', text: 'Inicie descansos curtos e longos, avance o dia e conduza viagens. Armadilhas, perigos e maldições também ficam aqui.', target: '#table-panel', needs: { tool: 'journey' } },
    ],
  },
  {
    id: 'compendium',
    title: 'Compêndio',
    summary: 'Consultar magias, itens, monstros e regras',
    icon: 'book-open',
    places: GM,
    steps: [
      { title: 'Biblioteca', text: 'Consulte magias, itens, monstros e o resto do conteúdo do jogo. Use + ao lado de um item, magia ou criatura para criar uma cópia em Fichas. Lá, use a engrenagem para organizar em pastas e definir quem pode ler ou editar.', target: '.compendium-library', needs: { tool: 'catalog' } },
    ],
  },
  {
    id: 'gm-homebrew',
    title: 'Conteúdo próprio e importação',
    summary: 'Criar homebrew, efeitos e importar pacotes',
    icon: 'feather-pointed',
    places: GM,
    steps: [
      { title: 'Homebrew e Importar', text: 'Use Homebrew para abrir a janela de criação, catálogo, publicação em lote e Estúdio de efeitos. Use Importar para abrir a janela de pacotes do Compendium Studio, livros ativos e arquivos JSON.', target: '.compendium-gm-bar', needs: { tool: 'catalog' } },
    ],
  },
  {
    id: 'options',
    title: 'Opções',
    summary: 'Dados 3D, temas da ficha e preferências',
    icon: 'gear',
    places: TABLE,
    steps: [
      { title: 'Deixe do seu jeito', text: 'Aqui você muda a aparência dos dados 3D, os temas da ficha, as regras homebrew da campanha, o carrossel de combate e as preferências do VTT.', target: '.app-options', needs: { tool: 'options' } },
    ],
  },
  {
    id: 'gm-session',
    title: 'Convidar jogadores',
    summary: 'O endereço da mesa e quem está conectado',
    icon: 'users',
    places: GM,
    steps: [
      { title: 'Endereço da mesa', text: 'Copie o endereço e envie aos jogadores. Para jogar por uma rede virtual, use o endereço que o programa dela mostra.', target: '.addresses', needs: { tool: 'session' }, missing: 'O endereço aparece para quem hospeda a mesa.' },
      { title: 'Conversar por voz', text: 'Entre na voz para falar com a mesa sem outro programa. O microfone abre quando você fala ou com uma tecla. Aqui também ficam o mudo e o volume de cada pessoa.', target: '.voice-menu' },
      { title: 'Quem está na mesa', text: 'Veja quem está conectado. Neste painel você também pede testes ao grupo.', target: '.players', needs: { tool: 'session' } },
      { title: 'Tudo pronto', text: 'Boa sessão! Se surgir uma dúvida, abra a ajuda e escolha o tópico.', target: '.help-button' },
    ],
  },
  {
    id: 'player-session',
    title: 'Sessão',
    summary: 'Quem está conectado e como sair',
    icon: 'users',
    places: PLAYER,
    steps: [
      { title: 'Conversar por voz', text: 'Entre na voz para falar com a mesa sem outro programa. O microfone abre quando você fala ou com uma tecla. Aqui também ficam o mudo e o volume de cada pessoa.', target: '.voice-menu' },
      { title: 'Quem está na mesa', text: 'Veja quem está conectado.', target: '.players', needs: { tool: 'session' } },
      { title: 'Sair da mesa', text: 'Seu personagem fica salvo com o mestre. Para voltar, entre pelo mesmo endereço.', target: '.leave' },
      { title: 'Tudo pronto', text: 'Boa aventura! Se surgir uma dúvida, abra a ajuda e escolha o tópico.', target: '.help-button' },
    ],
  },
];

export const topicsFor = (place: TutorialPlace): TutorialTopic[] => TUTORIAL_TOPICS.filter((t) => t.places.includes(place));
