import { MAX_SPELL_TARGETS } from 'rules-engine/schemas';

/** Constantes do protocolo de rede (docs/network-protocol.md). */

/** Porta padrão do Host. */
export const DEFAULT_PORT = 47820;

/** Jogadores remotos ao mesmo tempo, sem contar o mestre (nota 0273). */
export const DEFAULT_MAX_PLAYERS = 8;
export const MAX_PLAYERS = 20;
/** Tamanho máximo de um frame de texto. */
export const MAX_FRAME_BYTES = 1024 * 1024;
/** Limites para um snapshot ou patch transferido em partes. */
export const STATE_CHUNK_BYTES = 512 * 1024;
export const MAX_STATE_TRANSFER_BYTES = 32 * 1024 * 1024;
export const STATE_TRANSFER_TIMEOUT_MS = 30_000;
/** Dados brutos por `AssetChunk`, antes do Base64. */
export const ASSET_CHUNK_BYTES = 512 * 1024;
/** Tamanho máximo de um asset. */
export const MAX_ASSET_BYTES = 32 * 1024 * 1024;
/** Modelos 3D das miniaturas (nota 0397): cabem num download curto e em várias cópias na mesa. */
export const MAX_MODEL_BYTES = 16 * 1024 * 1024;
export const MAX_MODEL_TRIANGLES = 100_000;
export const MAX_MODEL_JOINTS = 256;
/** Sem pedaço novo nesse tempo, o pedido de asset falha. */
export const ASSET_TIMEOUT_MS = 30_000;
/** Tempo que o Host espera pelo `Handshake` depois de abrir a conexão. */
export const HANDSHAKE_TIMEOUT_MS = 10_000;
/** Intervalo dos `Ping` do Host. */
export const PING_INTERVAL_MS = 15_000;
/** Sem `Pong` nesse tempo, a conexão é considerada morta. */
export const PONG_TIMEOUT_MS = 30_000;
/** 1 célula = 5 ft = 100 unidades de mundo. */
export const WORLD_UNITS_PER_CELL = 100;
/** Cada trecho de uma rota executa uma caminhada inteira no Host. */
export const MAX_ROUTE_WAYPOINTS = 16;
export const MAX_PARTY_TRANSFER_TOKENS = 16;
/** Limites de dimensões de um mapa (em células) e da célula em pixels da imagem. */
export const MAX_MAP_CELLS = 200;
export const MAX_CELL_PX = 4096;
/** Limites da névoa de guerra (nota 0056). */
export const DEFAULT_VISION_FEET = 60;
export const MIN_VISION_FEET = 5;
export const MAX_VISION_FEET = 300;
export const MAX_FOG_PAINT_CELLS = 2000;
/** Limites de colisão e paredes por mapa (nota 0081). */
export const MAX_MAP_WALLS = 2000;
export const DOOR_INTERACT_CELLS = 2;
/** Limites de fontes de luz dinâmicas e overrides de tochas do mapa (nota 0081). */
export const MAX_MAP_LIGHTS = 100;
export const MAX_PROP_LIGHT_OVERRIDES = 500;
export const LIGHT_INTERACT_CELLS = 2;
/** Entradas no inventário de um personagem e quantidade por entrada. */
export const MAX_INVENTORY_ITEMS = 500;
/** Projetos de fabricação em andamento por personagem (nota 0135). */
export const MAX_CRAFTING_PROJECTS = 20;
export const MAX_ITEM_QUANTITY = 9999;
/** Ajustes do mestre por personagem e efeitos por ajuste. */
export const MAX_ADJUSTMENTS = 50;
export const MAX_ADJUSTMENT_EFFECTS = 20;
/** Limite de PV máximos de um token e de uma mudança de PV. */
export const MAX_HIT_POINTS = 100_000;
/** Alvos de uma salvaguarda forçada (`save.force`). */
export const MAX_SAVE_TARGETS = MAX_SPELL_TARGETS;

/** Criaturas de uma invocação (nota 0119): o Create Undead no 9º círculo cria seis; o Animate Dead, até onze. */
export const MAX_SUMMONED = 20;
/** Partes da resolução de uma magia guardadas no `spell_cast` (o SRD chega a 7). */
export const MAX_SPELL_PARTS = 10;
/** Opções de uma parte `buff` de magia (Guidance: as 18 perícias). */
export const MAX_SPELL_OPTIONS = 20;
/** Itens de uma entrada `turn_trigger` (lembretes e cura de um combatente num momento). */
export const MAX_TURN_TRIGGER_ITEMS = 20;
/** Entradas do chat no `StateSnapshot` e no estado que vai à tela (nota 0047). */
export const CHAT_WINDOW = 200;
/** Entradas por `ChatHistoryRequest`. */
export const MAX_CHAT_HISTORY = 200;
/** Combatentes num combate. */
export const MAX_COMBATANTS = 50;
/** Blocos diferentes que uma rolagem de tabela guarda para montar o encontro (nota 0326). */
export const MAX_TABLE_CREATURES = 50;
/** Faixa da iniciativa (rolada ou definida pelo mestre). */
export const MIN_INITIATIVE = -20;
export const MAX_INITIATIVE = 60;
/** Moedas de cada tipo. */
export const MAX_COINS = 1_000_000_000;
/** Dias, milhas ou vezes num pagamento de serviço (nota 0130). */
export const MAX_SERVICE_UNITS = 1000;
/** Limites da fórmula de `dice.roll`. */
export const MAX_FORMULA_LENGTH = 100;
export const MAX_FORMULA_DICE = 100;

/** Usos num Multiattack (Marilith: seis ataques e Constrict). */
export const MAX_MULTIATTACK_STEPS = 12;
/** Maldições e contágios num personagem ao mesmo tempo (nota 0133). */
export const MAX_AFFLICTIONS = 10;
/** Salvaguardas repetidas numa criatura ao mesmo tempo (nota 0144). */
export const MAX_REPEAT_SAVES = 20;
/** Infectados de quem um personagem não pega até o amanhecer, mais as imunidades (nota 0133). */
export const MAX_AFFLICTION_GUARDS = 50;
