import type { Environment, RandomTable, RandomTableResult } from 'rules-engine/schemas';

/**
 * Tabelas prontas, escritas para o app com criaturas e itens do SRD (nota 0324).
 * Nada aqui vem dos livros. `roll-table-starters.test.ts` confere os ids e os nomes.
 */
const text = (value: string): RandomTableResult => ({ kind: 'text', text: value });
const foe = (monsterId: string, name: string, count = '1'): RandomTableResult => ({ kind: 'creature', name, monsterId, count });
const item = (itemId: string, name: string, count = '1', variantId?: string): RandomTableResult => ({ kind: 'item', name, itemId, count, ...(variantId ? { variantId } : {}) });
const coins = (coin: 'cp' | 'sp' | 'gp', amount: string, times?: number): RandomTableResult => ({ kind: 'coins', coin, amount, ...(times ? { times } : {}) });

type Row = readonly [min: number, max: number, ...results: RandomTableResult[]];
const LOW = { min: 1, max: 4 };
const tagged = (value: RandomTable, environments: Environment[], levels?: RandomTable['levels']): RandomTable => ({ ...value, environments, ...(levels ? { levels } : {}) });
const table = (name: string, dice: string, ...rows: Row[]): RandomTable => ({ name, dice, rows: rows.map(([min, max, ...results]) => ({ min, max, results })) });

export const STARTER_TABLES: readonly RandomTable[] = [
  tagged(table('Encontros na floresta', '1d12',
    [1, 1, foe('owlbear', 'Owlbear')],
    [2, 2, foe('dryad', 'Dryad'), text('Protege uma clareira e só ataca quem ferir as árvores.')],
    [3, 4, foe('wolf', 'Wolf', '1d4+1')],
    [5, 5, foe('giant_spider', 'Giant Spider', '1d3')],
    [6, 7, foe('goblin_warrior', 'Goblin Warrior', '1d6+1')],
    [8, 8, foe('brown_bear', 'Brown Bear')],
    [9, 9, text('Pegadas frescas cruzam a trilha e somem perto de um riacho.')],
    [10, 10, foe('scout', 'Scout', '1d4'), text('Caçadores que sabem o caminho mais curto.')],
    [11, 11, text('Uma fogueira apagada há pouco, com comida para uma pessoa.'), item('rations', 'Rations', '1d4')],
    [12, 12, text('Nada além do vento nas copas.')]), ['forest'], LOW),
  tagged(table('Encontros na estrada', '1d10',
    [1, 2, foe('bandit', 'Bandit', '1d6+2'), text('Uma árvore caída bloqueia a passagem.')],
    [3, 3, foe('bandit_captain', 'Bandit Captain'), foe('bandit', 'Bandit', '1d4+1')],
    [4, 4, foe('ogre', 'Ogre'), text('Cobra pedágio em comida.')],
    [5, 5, foe('guard', 'Guard', '1d4+2'), text('Patrulha à procura de um fugitivo.')],
    [6, 6, text('Um mercador com a roda da carroça quebrada pede ajuda.')],
    [7, 7, foe('worg', 'Worg', '1d3'), foe('goblin_warrior', 'Goblin Warrior', '1d3')],
    [8, 8, text('Peregrinos trocam notícias por companhia até a próxima vila.')],
    [9, 9, foe('hippogriff', 'Hippogriff', '1d3'), text('Pastam ao longe e fogem se ninguém se aproximar.')],
    [10, 10, text('O dia passa sem surpresas.')]), ['road'], LOW),
  tagged(table('Encontros em ruínas', '1d12',
    [1, 2, foe('skeleton', 'Skeleton', '1d6+1')],
    [3, 4, foe('zombie', 'Zombie', '1d6')],
    [5, 5, foe('ghoul', 'Ghoul', '1d3')],
    [6, 6, foe('gelatinous_cube', 'Gelatinous Cube')],
    [7, 7, foe('mimic', 'Mimic'), text('Parece o baú mais bem conservado da sala.')],
    [8, 8, foe('giant_rat', 'Giant Rat', '2d4')],
    [9, 9, foe('cultist', 'Cultist', '1d6+1'), foe('cultist_fanatic', 'Cultist Fanatic')],
    [10, 10, foe('shadow', 'Shadow', '1d3')],
    [11, 11, text('Um corredor desabado. Cavar leva uma hora e faz barulho.')],
    [12, 12, text('Silêncio, e marcas de garras recentes na pedra.')]), ['ruins', 'underground'], LOW),
  tagged(table('Cidade à noite', '1d8',
    [1, 1, foe('tough', 'Tough', '1d4+1'), text('Confundem o grupo com quem lhes deve dinheiro.')],
    [2, 2, foe('spy', 'Spy'), text('Segue o grupo desde a taverna.')],
    [3, 3, foe('guard', 'Guard', '1d4+1'), text('Querem saber o que fazem na rua a esta hora.')],
    [4, 4, foe('swarm_of_rats', 'Swarm of Rats', '1d4'), text('Fogem de algo no esgoto.')],
    [5, 5, text('Uma janela se abre e alguém joga uma trouxa nos braços do personagem mais próximo.')],
    [6, 6, text('Um músico bêbado conta um boato. Metade dele é verdade.')],
    [7, 7, text('Fumaça no telhado vizinho, e ninguém mais acordado.')],
    [8, 8, text('Ruas vazias e lampiões apagados.')]), ['urban'], LOW),
  table('Bolsos e bolsas', '1d10',
    [1, 3, coins('cp', '3d6')],
    [4, 6, coins('sp', '2d6')],
    [7, 8, coins('gp', '1d6')],
    [9, 9, coins('sp', '2d6'), item('rations', 'Rations', '1d3')],
    [10, 10, coins('gp', '2d6'), item('potion_of_healing', 'Potions of Healing', '1', 'healing')]),
  { ...table('Tesouro de covil', '1d20',
    [1, 6, coins('sp', '3d6', 10), coins('gp', '2d6', 5)],
    [7, 11, coins('gp', '3d6', 10)],
    [12, 14, coins('gp', '3d6', 10), item('potion_of_healing', 'Potions of Healing', '1d3', 'healing')],
    [15, 16, coins('gp', '4d6', 10), item('potion_of_climbing', 'Potion of Climbing')],
    [17, 17, coins('gp', '4d6', 10), item('bag_of_holding', 'Bag of Holding')],
    [18, 18, coins('gp', '4d6', 10), item('goggles_of_night', 'Goggles of Night')],
    [19, 19, coins('gp', '5d6', 10), item('cloak_of_protection', 'Cloak of Protection')],
    [20, 20, coins('gp', '6d6', 10), item('immovable_rod', 'Immovable Rod'), text('Um mapa rasgado, com metade do caminho até outro covil.')]), levels: LOW },
  table('Clima do dia', '2d6',
    [2, 2, text('Tempestade: raios, vento forte e chuva pesada.')],
    [3, 4, text('Chuva constante.')],
    [5, 6, text('Nublado, com garoa.')],
    [7, 8, text('Tempo firme.')],
    [9, 10, text('Sol e calor.')],
    [11, 11, text('Neblina densa até o meio da manhã.')],
    [12, 12, text('Uma mudança brusca: role de novo e, ao anoitecer, o clima vira.')]),
];
