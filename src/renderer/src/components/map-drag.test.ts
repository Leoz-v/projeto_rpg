import { describe, expect, it } from 'vitest';
import {
  computeDropPosition,
  startMapDrag, clearActiveMapDrag, activeCompendiumCreatureDrag, consumeCompendiumCreatureDrag, MAP_DRAG_MIME,
  mapDragLabel,
  parseMapDragPayload,
  serializeMapDragPayload,
  type MapDragPayload,
} from './map-drag';

describe('map-drag payload serialization', () => {
  it('round-trips a character payload', () => {
    const payload: MapDragPayload = { kind: 'character', characterId: 'char-1', label: 'Tordek' };
    const parsed = parseMapDragPayload(serializeMapDragPayload(payload));
    expect(parsed).toEqual(payload);
    expect(mapDragLabel(payload)).toBe('Tordek');
  });

  it('keeps the campaign NPC identity separate from a compendium template', () => {
    const npc: MapDragPayload = { kind: 'npc', tokenId: 'npc-1', label: 'Vigia' };
    expect(parseMapDragPayload(serializeMapDragPayload(npc))).toEqual(npc);
    expect(mapDragLabel(npc)).toBe('Vigia');
    expect(parseMapDragPayload(JSON.stringify({ kind: 'npc', label: 'Vigia' }))).toBeNull();
  });

  it('round-trips a monster payload with optional fields', () => {
    const payload: MapDragPayload = {
      kind: 'monster',
      monsterId: 'goblin_warrior',
      name: 'Goblin Warrior',
      size: 'small',
      customName: 'Chefe Goblin',
      hpMax: 15,
      image: 'abc123',
      ownerIds: ['p1'],
    };
    const parsed = parseMapDragPayload(serializeMapDragPayload(payload));
    expect(parsed).toEqual(payload);
    expect(mapDragLabel(payload)).toBe('Chefe Goblin');
  });

  it('only consumes a matching active Compendium creature, not another map source or forged transfer',()=>{
    const data=new Map<string,string>();
    const transfer={get types(){return [...data.keys()];},effectAllowed:'none',setData:(type:string,value:string)=>{data.set(type,value);},getData:(type:string)=>data.get(type)??''} as unknown as DataTransfer;
    const monster:MapDragPayload={kind:'monster',monsterId:'wolf',name:'Wolf',size:'medium'};
    try {
      startMapDrag(transfer,monster);
      expect(activeCompendiumCreatureDrag(transfer)).toBeNull();
      startMapDrag(transfer,{...monster,source:'compendium'});
      expect(activeCompendiumCreatureDrag(transfer)).toMatchObject({monsterId:'wolf',source:'compendium'});
      data.set(MAP_DRAG_MIME,serializeMapDragPayload({...monster,monsterId:'goblin_warrior',source:'compendium'}));
      expect(consumeCompendiumCreatureDrag(transfer)).toBeNull();
      data.set(MAP_DRAG_MIME,serializeMapDragPayload({...monster,source:'compendium'}));
      expect(consumeCompendiumCreatureDrag(transfer)).toMatchObject({monsterId:'wolf'});
      expect(consumeCompendiumCreatureDrag(transfer)).toBeNull();
    } finally {clearActiveMapDrag();}
  });
  it('round-trips a custom NPC payload', () => {
    const payload: MapDragPayload = {
      kind: 'custom',
      name: 'Taverneiro',
      size: 'medium',
      hpMax: 8,
    };
    const parsed = parseMapDragPayload(serializeMapDragPayload(payload));
    expect(parsed).toEqual(payload);
    expect(mapDragLabel(payload)).toBe('Taverneiro');
  });

  it('rejects malformed JSON or invalid payloads', () => {
    expect(parseMapDragPayload('')).toBeNull();
    expect(parseMapDragPayload('{bad json')).toBeNull();
    expect(parseMapDragPayload(JSON.stringify({ kind: 'monster', monsterId: 'x', name: 'X', size: 'colossal' }))).toBeNull();
    expect(parseMapDragPayload(JSON.stringify({ kind: 'custom', name: '   ', size: 'medium' }))).toBeNull();
    expect(parseMapDragPayload(JSON.stringify({ kind: 'unknown' }))).toBeNull();
  });
});

describe('computeDropPosition', () => {
  const map = { width: 10, height: 10 };

  it('centers a medium token on the dropped grid cell and snaps to grid', () => {
    // Drop near center of cell (3, 4) => world (350, 450) -> corner (300, 400)
    expect(computeDropPosition({ x: 345, y: 460 }, 'medium', map, true)).toEqual({ x: 300, y: 400 });
  });

  it('centers a large (2x2) token around the dropped world point', () => {
    // Large token side = 200; drop at (400, 300) -> corner (300, 200)
    expect(computeDropPosition({ x: 400, y: 300 }, 'large', map, true)).toEqual({ x: 300, y: 200 });
  });

  it('clamps drops outside the map to the nearest valid cell inside the map', () => {
    expect(computeDropPosition({ x: -200, y: 5000 }, 'medium', map, true)).toEqual({ x: 0, y: 900 });
  });

  it('supports free placement when snapToGrid is false', () => {
    expect(computeDropPosition({ x: 333, y: 427 }, 'medium', map, false)).toEqual({ x: 283, y: 377 });
  });
});
