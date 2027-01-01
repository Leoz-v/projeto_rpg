import { GM, NO_MAP, PLAYER, TABLE, type TutorialTopic } from './topic';
import type { TutorialPlace } from './progress';

/**
 * Guias avançados (nota 0329): uma ferramenta por vez, com os detalhes que o
 * tutorial básico deixa de fora. Nunca abrem sozinhos. Mudou o uso de uma
 * ferramenta, atualize o guia dela; `e2e/tutorial.spec.ts` só confere os alvos.
 */
export const GUIDE_AREAS = ['Mapas e exploração', 'Combate', 'Fichas e magias', 'Preparação', 'Conteúdo próprio', 'Campanha', 'Atalhos'] as const;
export interface Guide extends TutorialTopic { area: (typeof GUIDE_AREAS)[number] }

const MAP_2D = 'Aparece com um mapa 2D aberto.';
const HUD = '.map .map3d-hud';

export const GUIDES: readonly Guide[] = [
  {
    id: 'guide-walls', area: 'Mapas e exploração', title: 'Paredes e portas', summary: 'Tipos de parede, portas secretas e correções', icon: 'door-open', places: GM,
    steps: [
      { title: 'Traçar paredes', text: 'Abra Paredes na barra do mapa, escolha o tipo e arraste para traçar. As pontas grudam nas paredes vizinhas, para não sobrar fresta por onde a visão escape.', target: `${HUD} [aria-label="Paredes"]`, missing: MAP_2D,
        tips: ['Segure Shift para soltar o ímã das pontas.', 'Esc sai da ferramenta.', 'Num mapa 3D, troque para a vista 2D para desenhar.'] },
      { title: 'Escolher o tipo', text: 'Cada tipo bloqueia coisas diferentes. Use o que combina com a cena:', target: `${HUD} [aria-label="Paredes"]`, missing: MAP_2D,
        tips: ['Terreno: bloqueia o movimento e esconde o que está atrás, mas a face aparece. Bom para pedras e muretas.', 'Janela e Invisível: bloqueiam o movimento e deixam passar luz e visão.', 'Etérea: deixa passar e bloqueia a visão, como uma cortina ou fumaça.', 'Mão única: deixa ver e passar só pelo lado da seta.'] },
      { title: 'Portas', text: 'Clique numa porta do mapa para abrir ou fechar. Os jogadores também podem, se tiverem um token por perto.', target: '.map', missing: MAP_2D,
        tips: ['A porta secreta parece uma parede comum para os jogadores até você abri-la.', 'Em Paredes, Abrir portas e Fechar portas valem para o mapa inteiro.'] },
      { title: 'Corrigir sem redesenhar', text: 'Errou o tipo? Em Paredes, use Alterar tipo e clique no segmento. Editar altura define a parede em pés, o que conta para quem voa ou escala.', target: `${HUD} [aria-label="Paredes"]`, missing: MAP_2D,
        tips: ['Limpar manuais apaga só o que você desenhou.', 'Num mapa 3D, Reextrair 3D refaz as paredes que vêm dos modelos e mantém as suas.'] },
    ],
  },
  {
    id: 'guide-light', area: 'Mapas e exploração', title: 'Luz e visão', summary: 'Ambiente, tochas e o que cada token enxerga', icon: 'lightbulb', places: GM,
    steps: [
      { title: 'Luz do ambiente', text: 'Em Luz, escolha o tipo de ambiente e o horário. Num ambiente interno, o horário não muda nada: só as fontes de luz iluminam.', target: `${HUD} [aria-label="Luz"]`, missing: NO_MAP },
      { title: 'Colocar fontes', text: 'Escolha o destino, um ponto do mapa ou o token selecionado, e uma fonte pronta, como uma tocha. A luz presa a um token anda com ele.', target: `${HUD} [aria-label="Luz"]`, missing: NO_MAP,
        tips: ['Cada fonte tem um raio de luz clara e outro de penumbra.', 'Um ângulo menor que 360° vira um cone, como o de uma lanterna direcionada.', 'Os jogadores também podem pôr luz nos tokens deles.'] },
      { title: 'Ajustar uma luz', text: 'Mostre os ícones das fontes, clique numa delas e arraste as setas para afinar a posição. O token ou o objeto que a carrega não sai do lugar.', target: `${HUD} [aria-label="Ícones das fontes de luz"]`, missing: NO_MAP,
        tips: ['Esconder os ícones não apaga as luzes, e só muda a sua tela.'] },
      { title: 'Conferir pelos olhos do token', text: 'Em Névoa, ligue Visão do token e clique num token para ver o mapa como ele vê, com escuridão, paredes e memória.', target: `${HUD} [aria-label="Névoa"]`, missing: NO_MAP,
        tips: ['Os sentidos vêm da ficha ou do bloco do monstro. No menu do token, em Sentidos, dá para trocar o modo de visão.'] },
    ],
  },
  {
    id: 'guide-fog', area: 'Mapas e exploração', title: 'Névoa de guerra', summary: 'Manual, automática e memória do que foi visto', icon: 'cloud', places: GM,
    steps: [
      { title: 'Duas névoas', text: 'A manual é você quem pinta. A automática segue a visão dos tokens dos jogadores, com as paredes e a luz. Elas funcionam juntas.', target: `${HUD} [aria-label="Névoa"]`, missing: NO_MAP },
      { title: 'Névoa manual', text: 'Use pincel ou retângulo para cobrir ou revelar células. Para uma masmorra, Cobrir tudo e revele sala por sala.', target: '#table-panel [aria-label="Névoa de guerra"]', needs: { tool: 'maps', section: 'fog' }, missing: NO_MAP },
      { title: 'Névoa automática', text: 'Ligue aqui e desenhe as paredes: sem elas, os tokens enxergam através de tudo. A Visão padrão vale para tokens sem alcance próprio.', target: '#table-panel [aria-label="Névoa de guerra"]', needs: { tool: 'maps', section: 'fog' }, missing: NO_MAP,
        tips: ['Lembrar áreas exploradas mantém escurecido o que já foi visto.', 'Limpar memória apaga essa lembrança, de todos ou de um token.', 'No Modo Espectador, quem está inconsciente ou morto vê pelos companheiros.'] },
    ],
  },
  {
    id: 'guide-3d', area: 'Mapas e exploração', title: 'Estúdio 3D', summary: 'Relevo, água, objetos e cavernas', icon: 'cubes', places: GM,
    steps: [
      { title: 'Criar um mapa 3D', text: 'Em Novo mapa 3D, comece de um terreno plano, com colinas ou de uma masmorra. Cada célula mede 5 pés.', target: '.scenes', needs: { tool: 'maps' },
        tips: ['Para voltar a um mapa pronto, use Editar mapa 3D na barra do mapa.', 'Salve antes de voltar para a mesa: Ctrl+S.'] },
      { title: 'As ferramentas', text: 'No estúdio, as teclas de número trocam de ferramenta:', target: '.scenes', needs: { tool: 'maps' },
        keys: [['1', 'Relevo'], ['2', 'Pintura'], ['3', 'Faces rochosas'], ['4', 'Líquidos'], ['5', 'Objetos'], ['6', 'Luz'], ['7', 'Medir'], ['8', 'Girar a câmera']] },
      { title: 'Trabalhar mais rápido', text: 'Estes atalhos economizam muito tempo:', target: '.scenes', needs: { tool: 'maps' },
        keys: [['L', 'Troca entre a superfície e o interior das cavernas'], ['[ e ]', 'Diminui e aumenta o pincel ou o objeto'], ['Shift', 'Inverte o relevo: em vez de elevar, baixa'], ['R', 'Gira o objeto'], ['Ctrl+D', 'Duplica os objetos selecionados'], ['Ctrl+Z', 'Desfaz']] },
    ],
  },
  {
    id: 'guide-scenes', area: 'Mapas e exploração', title: 'Cenas, grade e marcadores', summary: 'Alinhar a imagem, mover o grupo e deixar notas', icon: 'map', places: GM,
    steps: [
      { title: 'Alinhar a grade', text: 'Ao escolher a imagem de um mapa 2D, abra Ajustar grid. Informe quantos pixels tem cada célula e desloque a imagem até as linhas baterem.', target: '.scenes', needs: { tool: 'maps' },
        tips: ['Dá para recalibrar depois, pelo botão do grid no cartão da cena.'] },
      { title: 'Levar o grupo para outra cena', text: 'Abrir outro mapa não leva os tokens. No cartão da cena de destino, use Transferir grupo, escolha quem viaja e a célula de chegada.', target: '.scenes', needs: { tool: 'maps' },
        tips: ['Só fora de combate e para mapas 2D.', 'Quem está montado precisa desmontar antes.'] },
      { title: 'Marcadores da cena', text: 'Prenda textos e imagens a pontos do mapa: a descrição de uma sala, uma carta, uma pista. Só você os vê até escolher Revelar aos jogadores.', target: `${HUD} [aria-label="Marcadores da cena"]`, missing: NO_MAP },
    ],
  },
  {
    id: 'guide-areas', area: 'Mapas e exploração', title: 'Áreas de cena', summary: 'Marcar fumaça, terreno difícil e escuridão', icon: 'area', places: GM,
    steps: [
      { title: 'Marcar uma área', text: 'Em Área livre, escolha a forma e o tamanho em pés, clique em Posicionar e depois no mapa. O grupo vê a área até você tirá-la.', target: '.map-areas', missing: MAP_2D,
        tips: ['Cone, linha e emanação partem de um token: selecione-o antes.', 'Esc cancela o posicionamento.'] },
      { title: 'O que ela faz', text: 'A área livre é uma marcação: não bloqueia a visão, não freia ninguém nem causa dano. Serve para todos saberem quem está dentro.', target: '.map-areas', missing: MAP_2D,
        tips: ['Alt+clique na área marca como alvo todos os que estão nela.', 'Ela não fica salva: some quando você fecha a mesa. As áreas de magias que duram continuam.'] },
      { title: 'Quando precisa valer de verdade', text: 'Para escuridão que esconde, use a magia Escuridão em Luz. Para fumaça ou cortina que tapa a visão e deixa passar, desenhe uma parede Etérea.', target: `${HUD} [aria-label="Luz"]`, missing: NO_MAP },
    ],
  },
  {
    id: 'guide-moving', area: 'Mapas e exploração', title: 'Movimento, régua e rota', summary: 'Grupos de tokens, curvas e menu do token', icon: 'ruler', places: TABLE,
    steps: [
      { title: 'Vários tokens de uma vez', text: 'Clique com Shift para somar tokens à seleção e arraste um deles: o grupo vai junto.', target: '.map', missing: NO_MAP,
        tips: ['Segure Shift ao soltar para não encaixar na grade.', 'No mapa 3D, a peça acompanha sua mão e pousa onde você soltar.', 'Durante um arrasto, o botão direito cancela.', 'Ctrl com a roda do mouse gira os tokens selecionados.'] },
      { title: 'Medir com curvas', text: 'Na régua, segure Shift a cada clique para encadear trechos. O modo Raio mede uma área do centro até a borda.', target: `${HUD} [aria-label="Régua"]`, missing: NO_MAP,
        tips: ['A régua mede em pés ou em metros.'] },
      { title: 'Mover pela régua', text: 'Em Linha, comece a medir sobre um token que você controla. Arraste até o destino e use Shift para acrescentar curvas. Clique em Confirmar ou pressione Espaço para mover.', target: `${HUD} [aria-label="Régua"]`, missing: NO_MAP,
        tips: ['A distância soma todos os trechos. No mapa 3D, a peça salta de ponto em ponto.', 'Se um trecho está bloqueado, use Desfazer e escolha outro caminho. Esc cancela.'] },
      { title: 'Menu do token', text: 'O clique com o botão direito reúne PV, condições, elevação, rotação e sentidos do token.', target: '.map', missing: NO_MAP,
        tips: ['Ao mudar a altura, escolha Voo ou Escalada: a mesa confere se o seu deslocamento permite.'] },
    ],
  },
  {
    id: 'guide-initiative', area: 'Combate', title: 'Conduzir o combate', summary: 'Iniciativa, eventos e automações', icon: 'shield-halved', places: GM,
    steps: [
      { title: 'Dois jeitos de começar', text: 'Iniciar combate rola tudo e já abre a primeira rodada. Preparar iniciativa deixa cada jogador rolar a sua antes.', target: '#table-panel [aria-label="Combate"]', needs: { tool: 'encounters', section: 'combat' }, missing: 'Durante o combate, os controles ficam na faixa junto ao mapa.',
        tips: ['Antes de começar, marque quem está surpreso.'] },
      { title: 'A faixa de turnos', text: 'Clique num retrato para centralizar o token. Arraste retratos para mudar a ordem e clique com o botão direito para editar a iniciativa.', target: '.battle-dock', missing: 'A faixa aparece quando o combate começa.',
        tips: ['Clique duplo abre a ficha; com Shift, marca como alvo.', 'O olho esconde o retrato dos jogadores.', 'Voltar um turno não desfaz dano nem recursos já gastos.'] },
      { title: 'Eventos na iniciativa', text: 'O globo da faixa cria um evento, como um desabamento na iniciativa 20. Escolha a duração em rodadas e se os jogadores o veem.', target: '.battle-dock', missing: 'A faixa aparece quando o combate começa.',
        tips: ['Duração 0 mantém o evento até você removê-lo.'] },
      { title: 'Regras e automação', text: 'Na engrenagem, ligue o que quiser para este combate. Tudo começa desligado.', target: '.battle-dock', missing: 'A faixa aparece quando o combate começa.',
        tips: ['Marcar NPCs como derrotados conforme os PV.', 'Encerrar o combate ao derrotar todos os NPCs.', 'Ocultar cada NPC até o primeiro turno dele.'] },
    ],
  },
  {
    id: 'guide-damage', area: 'Combate', title: 'Dano, salvaguardas e reações', summary: 'O que esperar antes de aplicar o dano', icon: 'crosshairs', places: GM,
    steps: [
      { title: 'O dano é uma proposta', text: 'Um acerto não tira PV sozinho. O chat mostra o valor, já com resistências e vulnerabilidades, e você decide: aplicar, usar outro valor ou descartar.', target: '#table-feed', needs: { chat: true },
        tips: ['Espere um instante antes de aplicar: é a hora em que o jogador pode usar uma reação ao dano.'] },
      { title: 'Atacar com um monstro', text: 'Selecione o token do monstro no painel Tokens e use os ataques e ações do bloco. O alvo que você marcou no mapa já vem escolhido.', target: '#table-panel', needs: { tool: 'tokens' }, missing: NO_MAP,
        tips: ['No Multiattack, vários alvos marcados são distribuídos, um por ataque.', 'Ações com área têm Área no mapa: posicione o gabarito, e quem está dentro entra na lista.'] },
      { title: 'Forçar uma salvaguarda', text: 'Para algo que não está em nenhuma ficha, monte aqui: atributo, CD, dano e condição na falha. O resultado de cada alvo sai no chat.', target: '#table-panel [aria-label="Efeito com salvaguarda"]', needs: { tool: 'encounters', section: 'save-effect' }, missing: NO_MAP },
    ],
  },
  {
    id: 'guide-player-turn', area: 'Combate', title: 'Reações e defesa', summary: 'Agir fora do seu turno e sobreviver a 0 PV', icon: 'shield-halved', places: PLAYER,
    steps: [
      { title: 'Reagir ao dano', text: 'Quando um golpe acerta o seu personagem, a proposta de dano aparece no chat. Se ele tem uma reação que ajuda, o botão dela está ali, até o mestre aplicar o dano.', target: '#table-feed', needs: { chat: true },
        tips: ['Em combate, você tem uma Reação por rodada. Ela volta no início do seu turno.'] },
      { title: 'Mexer na rolagem dos outros', text: 'Algumas características mudam a rolagem de outra criatura. O botão aparece na própria rolagem, enquanto o resultado ainda pode mudar.', target: '#table-feed', needs: { chat: true } },
      { title: 'Caiu a 0 PV', text: 'As salvaguardas contra a morte aparecem na sua ficha. Em combate, a mesa rola no início do seu turno.', target: '#tool-sheets', needs: { tool: 'sheets' },
        tips: ['Qualquer cura traz você de volta e zera a contagem.'] },
      { title: 'Economia do turno', text: 'Na faixa de turnos, o círculo, o triângulo e a estrela lembram a ação, a ação bônus e a reação. Marque o que já usou: eles voltam no seu próximo turno.', target: '.battle-dock', missing: 'A faixa aparece quando o mestre inicia o combate.' },
    ],
  },
  {
    id: 'guide-sheet', area: 'Fichas e magias', title: 'A ficha por dentro', summary: 'Subir de nível, rolar com Vantagem e efeitos', icon: 'address-book', places: TABLE,
    steps: [
      { title: 'De onde vêm os números', text: 'A ficha é calculada: espécie, classe, itens equipados e efeitos ativos. Se um valor parece errado, procure a escolha ou o item que o causa, em vez do número.', target: '#tool-sheets', needs: { tool: 'sheets' } },
      { title: 'Subir de nível', text: 'No Modo Edição, suba o nível e resolva as escolhas pendentes que aparecem, como magias, talentos e subclasse. O próximo nível só abre depois delas.', target: '.characters', needs: { tool: 'sheets' },
        tips: ['Dá para desfazer o último nível, mas as escolhas feitas nele se perdem.'] },
      { title: 'Vantagem, segredo e dano extra', text: 'Na aba Ações, a barra da próxima rolagem define Vantagem, Desvantagem, alvo e rolagem secreta. Vale para uma rolagem só.', target: '#tool-sheets', needs: { tool: 'sheets' },
        tips: ['Condições e efeitos da ficha já entram sozinhos. Use a barra para o que só a cena sabe.'] },
      { title: 'Equipar e sintonizar', text: 'Um item na mochila não faz nada: equipe-o para valer na CA e nos ataques. Itens que pedem sintonização só funcionam sintonizados.', target: '#tool-sheets', needs: { tool: 'sheets' } },
      { title: 'Efeitos', text: 'A aba Efeitos mostra condições, exaustão e o que está agindo no personagem. Você pode encerrar uma magia que já acabou. Bênçãos e maldições do mestre também aparecem.', target: '#tool-sheets', needs: { tool: 'sheets' } },
    ],
  },
  {
    id: 'guide-adjustments', area: 'Fichas e magias', title: 'Ajustes do mestre', summary: 'Bênçãos, maldições e prêmios na ficha', icon: 'crown', places: GM,
    steps: [
      { title: 'Para que servem', text: 'Um ajuste muda a ficha sem mexer nas escolhas do personagem: uma bênção do templo, uma maldição, um prêmio. Ao remover, tudo volta ao que era.', target: '.characters', needs: { tool: 'sheets' },
        tips: ['O jogador vê o nome do ajuste e o efeito dele. Se for segredo, use um nome neutro.'] },
      { title: 'Criar um ajuste', text: 'Abra a ficha, ative o Modo Edição e, na aba Efeitos, crie o ajuste. Dê um nome e junte quantos efeitos precisar.', target: '.characters', needs: { tool: 'sheets' },
        tips: ['Há bônus fixo, Vantagem e Desvantagem, resistência, imunidade, proficiência, sentido, aumento de atributo, condição e dano extra.', 'O valor aparece na conta de cada número, com o nome do ajuste.'] },
      { title: 'Desligar sem apagar', text: 'Um ajuste pode ser desativado e reativado, como uma bênção que só vale em solo sagrado. Também dá para editá-lo depois.', target: '.characters', needs: { tool: 'sheets' },
        tips: ['Se o prêmio é um objeto, crie um item em Homebrew: ele pode ser equipado, perdido ou dado a outro.'] },
    ],
  },
  {
    id: 'guide-spells', area: 'Fichas e magias', title: 'Magias a fundo', summary: 'Círculo, áreas, espera e Concentração', icon: 'sparkles', places: TABLE,
    steps: [
      { title: 'Conjurar', text: 'Na ficha, escolha a magia e com qual espaço conjurar. Um espaço maior já calcula o efeito mais forte.', target: '#tool-sheets', needs: { tool: 'sheets' },
        tips: ['O filtro Pode conjurar esconde o que está sem espaço ou uso.'] },
      { title: 'Esperar antes de resolver', text: 'Marque Aguardar reações ou gabarito para publicar a magia sem rolar nada. Assim a mesa pode reagir, com Counterspell, por exemplo, e você resolve pelo chat.', target: '#table-feed', needs: { chat: true } },
      { title: 'Magias de área', text: 'Num mapa 2D, use Área no mapa na entrada do chat. A prévia segue o mouse, o clique posiciona e quem está dentro já vem marcado.', target: '.map', missing: NO_MAP,
        tips: ['Confira a lista antes de rolar: você pode desmarcar alguém.', 'Uma área que dura fica listada no canto do mapa, com o botão Tirar.', 'Alt+clique num gabarito marca todos os que estão dentro.'] },
      { title: 'Concentração', text: 'Começar outra magia de Concentração encerra a anterior e tudo o que ela mantinha. Ao sofrer dano, a mesa rola a salvaguarda sozinha.', target: '#table-feed', needs: { chat: true } },
    ],
  },
  {
    id: 'guide-tables', area: 'Preparação', title: 'Tabelas aleatórias', summary: 'Colar a tabela de um livro e usar o resultado', icon: 'list', places: GM,
    steps: [
      { title: 'Começar uma tabela', text: 'Copie uma pronta, crie do zero ou use Colar tabela: cole o texto do seu livro, com uma linha por resultado, e o app monta as faixas.', target: '#table-panel [aria-label="Tabelas aleatórias"]', needs: { tool: 'encounters', section: 'roll-tables' },
        tips: ['Quantidades, moedas e nomes do compêndio são reconhecidos, em inglês, como no SRD: "2d4 wolves and 3d6 GP".', 'O que ele não reconhece fica como texto. Nada se perde.'] },
      { title: 'Resultados combinados', text: 'Uma faixa pode dar até oito coisas: texto, criaturas, itens, moedas e até outra tabela, para sortear um encontro com o próprio tesouro.', target: '#table-panel [aria-label="Tabelas aleatórias"]', needs: { tool: 'encounters', section: 'roll-tables' },
        tips: ['O rodapé do editor avisa se algum número do dado ficou sem resultado.', 'Ambiente e níveis servem para filtrar a lista.'] },
      { title: 'Usar o que saiu', text: 'No chat, Preparar encontro abre o grupo para revisão e o coloca no mapa. Guardar tesouro leva itens e moedas para o saque ou para um personagem.', target: '#table-feed', needs: { chat: true },
        tips: ['Role em segredo quando for surpresa: numa rolagem pública, todos leem o resultado.'] },
      { title: 'Levar para outra campanha', text: 'Exporte a tabela pelo editor dela, ou todas por aqui. As tabelas que ela cita vão junto.', target: '#table-panel [aria-label="Tabelas aleatórias"]', needs: { tool: 'encounters', section: 'roll-tables' } },
    ],
  },
  {
    id: 'guide-encounters', area: 'Preparação', title: 'Encontros e tesouros', summary: 'Montar modelos, preparar combate e dividir o saque', icon: 'crown', places: GM,
    steps: [
      { title: 'Sortear na medida do grupo', text: 'Escolha dificuldade, ambiente e tipo de criatura. O sorteio respeita o XP do grupo e, no automático, não usa ninguém acima do nível dele.', target: '#table-panel [aria-label="Cálculo de encontro"]', needs: { tool: 'encounters', section: 'encounter' },
        tips: ['Sem personagens na mesa, informe quantos são e o nível.', 'Os ambientes são uma sugestão do app: mude-os em Ambientes das criaturas.'] },
      { title: 'Montar um modelo reutilizável', text: 'Abra Ficha de encontro, crie um encontro salvo, entre no Modo Edição e busque criaturas no compêndio. Defina quantidade fixa ou fórmula, posições e variantes; então salve o modelo.', target: '#table-panel', needs: { tool: 'encounters' },
        tips: ['Rolar quantidades mostra a composição e o XP antes de colocar.', 'Clique no nome de uma criatura para consultar o bloco. O botão de dados e o menu da linha permitem rolar PV individuais.'] },
      { title: 'Planejar o combate sem colocar tokens', text: 'Na aba Combate, escolha quem entra, surpresa, visibilidade e eventos. Pré-rolar iniciativas salva os resultados na variante. Ao colocar os membros, o plano e os PV preparados passam ao encontro novo.', target: '#table-panel', needs: { tool: 'encounters' },
        tips: ['Preparar iniciativa não inicia a rodada. Rolar pendentes conserva os resultados anteriores.', 'Retirar um membro do encontro não exclui o token do mapa.'] },
      { title: 'Armar uma emboscada', text: 'Coloque o grupo com os tokens ocultos. Na hora certa, abra a Ficha de encontro, escolha o encontro salvo e revele todos de uma vez.', target: '#table-panel', needs: { tool: 'encounters' },
        tips: ['Os jogadores não veem tokens ocultos no mapa nem o nome deles no chat.', 'Pela mesma ficha você inicia o combate só com esse grupo.'] },
      { title: 'Organizar criaturas', text: 'Use a busca, pins e seções personalizadas da tabela de criaturas. Configure as colunas e a ordem das ações pela engrenagem; a apresentação não altera o plano de combate. Arraste criaturas do Compêndio para escolher a variante, quantidade e posições, ou para adicionar ao rascunho no editor.', target: '#table-panel', needs: { tool: 'encounters' } },
      { title: 'Reservar iniciativa sem tokens', text: 'No plano de uma variante com quantidade determinada, crie marcadores individuais ou todos os integrantes incluídos. No combate ativo, Colocar membros substitui exatamente os marcadores pelos tokens reais, preservando iniciativa e turno.', target: '#table-panel', needs: { tool: 'encounters' } },
      { title: 'Configurar a tabela de combate', text: 'Na aba Combate, use a engrenagem para escolher as colunas, seções e a ordem dos botões. Controles ocultos continuam disponíveis junto ao nome; durante o combate, a ordem de iniciativa segue sempre o Host.', target: '#table-panel', needs: { tool: 'encounters' } },
      { title: 'Preparar a narrativa', text: 'Na aba Descrição da Ficha de encontro, registre um resumo e a descrição completa. Os dois textos são privados ao mestre e acompanham as instâncias do modelo.', target: '#table-panel', needs: { tool: 'encounters' } },
      { title: 'Sortear tesouro', text: 'Escolha o tamanho e revise antes de guardar. Se faltar algo, some itens pela busca.', target: '#table-panel [aria-label="Tesouro"]', needs: { tool: 'encounters', section: 'treasure' } },
      { title: 'Dividir o saque', text: 'Na aba Tesouro da Ficha de encontro, busque, organize e fixe itens; adicione-os pela busca ou arraste itens do Compêndio. Edite quantidades e moedas e use Distribuir saque para repassar itens e dividir moedas. O que não divide fica no saque.', target: '#table-panel', needs: { tool: 'encounters' },
        tips: ['A distribuição é feita fora de combate.'] },
    ],
  },
  {
    id: 'guide-npc', area: 'Preparação', title: 'Personalizar um monstro', summary: 'Mudar um só, sem mexer nos outros', icon: 'chess-pawn', places: GM,
    steps: [
      { title: 'Cada token é um indivíduo', text: 'Tokens do mesmo monstro têm PV, condições, itens e usos próprios. Mudar um não muda os outros.', target: '#table-panel', needs: { tool: 'tokens' }, missing: NO_MAP },
      { title: 'Editar o bloco de um só', text: 'Abra a ficha do token, ative o Modo Edição, mude o que quiser e use Salvar variante. O app cria uma versão nova no compêndio da campanha e a aplica só a esse token.', target: '#table-panel', needs: { tool: 'tokens' }, missing: NO_MAP,
        tips: ['Os PV atuais e o monstro original ficam como estavam.', 'Não funciona durante o combate.'] },
      { title: 'Vida além do combate', text: 'A ficha do monstro também tem equipamento, biografia e diário. A biografia pode ter uma parte pública e outra só sua.', target: '#table-panel', needs: { tool: 'tokens' }, missing: NO_MAP },
    ],
  },
  {
    id: 'guide-homebrew', area: 'Conteúdo próprio', title: 'Criar conteúdo', summary: 'Rascunho, publicação e troca entre campanhas', icon: 'feather-pointed', places: GM,
    steps: [
      { title: 'Comece copiando', text: 'Abra Homebrew e, em Criar novo, escolha o tipo. Copiar do SRD e mudar o que precisa é mais fácil que começar em branco: as regras já vêm preenchidas.', target: '.compendium-gm-bar', needs: { tool: 'catalog' } },
      { title: 'Detalhes de magia', text: 'Na ficha de magia, abra Detalhes para escolher as unidades de conjuração, alcance e duração, componentes e classes. Use Texto personalizado para manter ou editar uma expressão especial no idioma de origem. O gatilho textual de reação não cria automação: configure as partes mecânicas em Atividades.', target: '.compendium-gm-bar', needs: { tool: 'catalog' } },
      { title: 'Rascunho e publicado', text: 'O rascunho é só seu. Publicar libera as regras na campanha. Para mostrar uma ficha, copie a entrada para Fichas e selecione quem terá acesso.', target: '.compendium-gm-bar', needs: { tool: 'catalog' },
        tips: ['Ao editar algo publicado, as fichas que o usam se recalculam.', 'Quando uma entrada depende de outra, como uma classe e suas magias, use Publicar em lote.'] },
      { title: 'Levar para outra mesa', text: 'Abra Importar. Em Exportar JSON, marque as entradas e salve o arquivo; na outra campanha, use Importar JSON. Tudo chega como rascunho, para você revisar.', target: '.compendium-gm-bar', needs: { tool: 'catalog' } },
    ],
  },
  {
    id: 'guide-effects', area: 'Conteúdo próprio', title: 'Estúdio de efeitos', summary: 'Visual e som de magias e armas', icon: 'sparkles', places: GM,
    steps: [
      { title: 'Criar um efeito', text: 'Abra Homebrew e, em Efeitos, o Estúdio de efeitos. Comece de um modelo e ajuste movimento, matéria, cores e sons. A prévia toca enquanto você mexe.', target: '.compendium-gm-bar', needs: { tool: 'catalog' } },
      { title: 'Ligar a uma magia ou arma', text: 'Depois de salvar, ligue o efeito à magia ou à arma no próprio estúdio. A magia do SRD não muda: só a aparência dela nesta campanha.', target: '.compendium-gm-bar', needs: { tool: 'catalog' },
        tips: ['Você pode importar sons de até 20 segundos.', 'O modo Avançado combina camadas numa linha do tempo.'] },
    ],
  },
  {
    id: 'guide-studio', area: 'Conteúdo próprio', title: 'Pacotes do Compendium Studio', summary: 'Instalar, ativar e atualizar um livro', icon: 'book-open', places: GM,
    steps: [
      { title: 'Conferir antes', text: 'Em Importar, na seção Importar pacote, escolha a pasta exportada pelo Compendium Studio. A prévia mostra o que é compatível e não muda nada na campanha.', target: '.compendium-gm-bar', needs: { tool: 'catalog' },
        tips: ['O app não traz livros: o pacote é o que você exportou.'] },
      { title: 'Instalar e ativar', text: 'São dois passos. Instalar guarda o livro neste computador. Ativar, em Pacotes e livros ativos, libera as regras dele para esta campanha e para os jogadores.', target: '.compendium-gm-bar', needs: { tool: 'catalog' },
        tips: ['Um livro instalado serve a todas as suas campanhas, mas cada uma ativa os seus.', 'Se o pacote depende de outro, ative o outro primeiro.', 'Quer só algumas entradas? Selecione-as no pacote e copie como rascunho, em vez de ativar o livro.'] },
      { title: 'Atualizar um livro', text: 'Instale a versão nova e use Trocar revisão ativa. Antes de confirmar, o app mostra os itens, criaturas e personagens que serão afetados.', target: '.compendium-gm-bar', needs: { tool: 'catalog' },
        tips: ['Um livro em uso não pode ser desativado, para nenhuma ficha quebrar.'] },
      { title: 'Compatível não é automático', text: 'Entradas marcadas como Referência servem para consulta. Em algumas magias, você resolve o efeito à mão: a prévia diz quais têm automação.', target: '.compendium-gm-bar', needs: { tool: 'catalog' } },
    ],
  },
  {
    id: 'guide-time', area: 'Campanha', title: 'Descanso, viagem e perigos', summary: 'O que cada passagem de tempo recupera', icon: 'compass', places: GM,
    steps: [
      { title: 'Descansos', text: 'Você inicia o descanso e escolhe quem participa. No curto, cada jogador gasta os Dados de Vida na ficha antes de você terminar. No longo, tudo volta ao terminar.', target: '#table-panel .rest-panel', needs: { tool: 'journey', section: 'rest' },
        tips: ['Rolar iniciativa interrompe o descanso, e quem sofre dano sai dele.', 'Interromper não dá benefício nenhum.'] },
      { title: 'Amanhecer', text: 'O descanso longo não recarrega varinhas nem outros itens com cargas. Isso acontece no Amanhecer, que também faz os contágios correrem um dia.', target: '#table-panel [aria-label="Amanhecer"]', needs: { tool: 'journey', section: 'dawn' } },
      { title: 'Viagem', text: 'Escolha quem viaja, o ritmo e o terreno. Ao passar as horas, o painel calcula a distância e avisa quando a viagem fica cansativa.', target: '#table-panel [aria-label="Viagem"]', needs: { tool: 'journey', section: 'travel' } },
      { title: 'Armadilhas e perigos', text: 'Esconda armadilhas no mapa: só você as vê. Quando alguém cair nela, marque os alvos e dispare. Perigos e maldições usam os mesmos alvos marcados.', target: '#table-panel [aria-label="Armadilhas"]', needs: { tool: 'journey', section: 'traps' } },
    ],
  },
  {
    id: 'guide-session', area: 'Campanha', title: 'Pedir testes e cuidar da mesa', summary: 'Pedidos de rolagem, salvamento e recuperação', icon: 'users', places: GM,
    steps: [
      { title: 'Pedir uma rolagem', text: 'Escolha o teste e quem rola. Um aviso aparece na tela de cada jogador, e o painel mostra quem ainda falta.', target: '#table-panel [aria-label="Pedir rolagem"]', needs: { tool: 'session', section: 'roll-requests' },
        tips: ['Com Secreta para o mestre, o resultado aparece só para você e quem rolou.'] },
      { title: 'A campanha se salva sozinha', text: 'O aviso no topo mostra se está tudo salvo. Se ele disser que falhou, não feche o app: use Tentar salvar ou exporte uma cópia ali mesmo.', target: '.campaign-persistence', missing: 'O aviso aparece para quem hospeda a mesa.' },
      { title: 'Recuperar', text: 'Na tela inicial, Restaurar cópia de recuperação cria outra campanha a partir do arquivo, sem mexer na original.', target: '.leave',
        tips: ['Se um amigo trocou de computador, o acesso ao personagem dele se recupera na tela inicial, com a mesa fechada.'] },
    ],
  },
  {
    id: 'guide-dice', area: 'Campanha', title: 'Dados 3D', summary: 'Aparência, bandeja e desempenho', icon: 'dice-d20', places: TABLE,
    steps: [
      { title: 'Seus dados', text: 'Em Dados 3D você muda cor, material, som e movimento, e guarda conjuntos. Suas imagens e modelos ficam só no seu computador.', target: '.app-options', needs: { tool: 'options' },
        tips: ['Para o grupo ver um acabamento seu, use Meu acabamento, em Campanha.', 'A aparência nunca muda o resultado: quem rola é o computador do mestre.'] },
      { title: 'Arremessar com a mão', text: 'Digite /tray 2d6 para pegar os dados e arremessá-los com o mouse. Solte em movimento: quanto mais rápido, mais força.', target: '.composer', needs: { chat: true } },
      { title: 'Computador lento?', text: 'Em VTT, na seção Desempenho, desligue Exibir dados 3D na mesa. As rolagens continuam iguais, sem a animação, e só na sua tela.', target: '.app-options', needs: { tool: 'options' } },
    ],
  },
  {
    id: 'guide-keys', area: 'Atalhos', title: 'Mouse e teclado', summary: 'Todos os atalhos da mesa em um lugar', icon: 'grid', places: TABLE,
    steps: [
      { title: 'No mapa', text: 'Valem nos mapas 2D e 3D:', target: '.map', missing: NO_MAP,
        keys: [['W A S D', 'Move o token selecionado'], ['Botão direito', 'Arraste para mover a vista; clique num token para o menu'], ['Clique duplo', 'Abre a ficha'], ['Alt+clique', 'Marca o alvo; com Shift, soma'], ['Alt+C', 'Limpa os alvos'], ['Ctrl+clique', 'Sinaliza um ponto vazio, fora de combate'], ['Ctrl+roda', 'Gira os tokens selecionados'], ['R', 'Régua']] },
      { title: 'No chat e nas janelas', text: 'Para escrever e rolar sem tirar a mão do teclado:', target: '.composer', needs: { chat: true },
        keys: [['Enter', 'Envia'], ['Shift+Enter', 'Quebra a linha'], ['Ctrl+B, Ctrl+I', 'Negrito e itálico'], ['/r 2d6+3', 'Rola para todos'], ['/gr 1d20', 'Rola em segredo'], ['F11', 'Tela cheia'], ['Esc', 'Fecha a janela ou sai da ferramenta']] },
    ],
  },
  {
    id: 'guide-network', area: 'Campanha', title: 'Jogar pela internet', summary: 'Rede virtual, problemas de conexão e cópias', icon: 'users', places: ['lobby'],
    steps: [
      { title: 'A rede virtual', text: 'O app liga os computadores direto, sem servidor. Fora da mesma casa, todos instalam o mesmo programa de rede virtual e entram na mesma rede.', target: '.lobby-content form:not([hidden])', needs: { lobby: 'join' },
        tips: ['O mestre envia o endereço que o programa de rede virtual mostra para o computador dele.'] },
      { title: 'Não conectou?', text: 'Confira, nesta ordem:', target: '.lobby-content form:not([hidden])', needs: { lobby: 'join' },
        tips: ['O mestre está com a mesa aberta.', 'Os dois estão conectados à rede virtual.', 'O endereço e a porta foram copiados inteiros.', 'Todos têm a mesma versão. Se não, aparece "Atualize o app".', 'O firewall do mestre permite o VTT.'] },
      { title: 'Suas campanhas', text: 'Elas ficam no computador de quem mestra. Aqui você continua uma campanha, exclui ou restaura uma cópia de recuperação como campanha nova.', target: '.lobby-content form:not([hidden])', needs: { lobby: 'host' },
        tips: ['Uma campanha excluída vai para a Lixeira do sistema.'] },
    ],
  },
];

export const guidesFor = (place: TutorialPlace): Guide[] => GUIDES.filter((guide) => guide.places.includes(place));
