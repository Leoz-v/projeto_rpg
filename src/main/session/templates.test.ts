import { randomUUID } from 'node:crypto';
import { loadSrdCompendium } from 'rules-engine';
import { describe, expect, it } from 'vitest';
import { type ChatEntry, SessionStateSchema } from '../../shared/protocol';
import { HostSession, type IntentOutcome } from './executor';
import { opsFor, viewOf } from './visibility';

/** Gabaritos de área no mapa (nota 0099): o Host propõe os alvos dentro da área da magia ou da ação. */

const compendium = loadSrdCompendium();
const GM = { playerId: randomUUID(), displayName: 'Mestre' };
const ANA = { playerId: randomUUID(), displayName: 'Ana' };
const applied = (o: IntentOutcome): boolean => o.result.status === 'applied';
const reason = (o: IntentOutcome): string | undefined => (o.result.status === 'rejected' ? o.result.message : undefined);

function table(multiArea = false, invalidCount = false) {
  const session = new HostSession({ id: randomUUID(), name: 'Mesa' }, GM, {
    rng: { roll: (sides) => Math.min(sides, 5) },
    now: () => 1763769600000,
    newId: randomUUID,
    monsterExists: (id) => compendium.creatures.some((c) => c.id === id),
    assetExists: () => false,
    pruneSteps: (steps) => steps,
    itemProblems: () => [],
    characterSheet: () => undefined,
    monsterHpMax: (id) => compendium.creatures.find((c) => c.id === id)?.hp.average,
    creature: (id) => compendium.creatures.find((c) => c.id === id),
    item: () => undefined,
    spell: (id) => {
      const spell = compendium.spells.find(s => s.id === id);
      if (invalidCount && spell?.id === 'fireball') return { ...spell, resolution: spell.resolution.map(part => part.kind === 'save' ? { ...part, count: { base: 21 } } : part) };
      return multiArea && spell?.id === 'fireball' ? { ...spell, area: { shape: 'sphere', radius: 20, count: 4 } } : spell;
    },
  });
  session.connect(ANA);
  session.handle(GM.playerId, { kind: 'map.create', data: { name: 'Campo', width: 30, height: 30 } });
  const mapId = Object.keys(session.state.maps)[0] ?? '';
  const place = (name: string, monsterId: string, x: number, y: number, size: 'medium' | 'large' = 'medium', hidden = false) => {
    session.handle(GM.playerId, { kind: 'token.create', data: { mapId, name, position: { x: x * 100, y: y * 100 }, size, monsterId, ownerIds: [] } });
    const id = Object.values(session.state.tokens).find((t) => t.name === name)?.id ?? '';
    if (hidden) session.handle(GM.playerId, { kind: 'token.hidden', data: { tokenId: id, hidden: true } });
    return id;
  };
  const templates = () => Object.values(session.state.templates);
  const valid = () => SessionStateSchema.safeParse(session.state).success;
  return { session, mapId, place, templates, valid };
}

type Cast = Extract<ChatEntry, { kind: 'spell_cast' }>;

describe('HostSession: area templates (note 0099)', () => {
  it('Fireball: the template proposes who has a cell inside; the instantaneous spell clears it', () => {
    const t = table();
    const mage = t.place('Mago', 'mage', 2, 2);
    const near = t.place('Perto', 'goblin_warrior', 10, 10);
    const edge = t.place('Borda', 'ogre', 13, 10, 'large');
    t.place('Longe', 'goblin_warrior', 20, 20);
    t.session.handle(GM.playerId, { kind: 'monster.cast', data: { tokenId: mage, spellId: 'fireball' } });
    const cast = t.session.state.chat.findLast((e): e is Cast => e.kind === 'spell_cast');
    expect(cast?.effect?.area).toEqual({ shape: 'sphere', radius: 20 });
    expect(applied(t.session.handle(GM.playerId, { kind: 'template.place', data: { mapId: t.mapId, at: { x: 10, y: 10 }, source: { entryId: cast?.id ?? '', part: 0 } } }))).toBe(true);
    const [template] = t.templates();
    expect(template).toMatchObject({ label: 'Fireball', area: { shape: 'sphere', radius: 20 }, fromTokenId: mage, lasting: false });
    expect(new Set(template?.targets)).toEqual(new Set([near, edge]));
    // Posicionar de novo troca o gabarito.
    t.session.handle(GM.playerId, { kind: 'template.place', data: { mapId: t.mapId, at: { x: 20, y: 20 }, source: { entryId: cast?.id ?? '', part: 0 } } });
    expect(t.templates()).toHaveLength(1);
    const again = t.templates()[0];
    t.session.handle(GM.playerId, { kind: 'spell.effect', data: { entryId: cast?.id ?? '', part: 0, targetTokenIds: again?.targets ?? [], templateId: again?.id } });
    expect(t.templates()).toEqual([]);
    expect(t.valid()).toBe(true);
  });

  it('rejects a legacy invalid resolved count before spending an NPC spell use', () => {
    const t = table(false, true);
    const mage = t.place('Mago', 'mage', 2, 2);
    const before = t.session.state;
    expect(reason(t.session.handle(GM.playerId, { kind: 'monster.cast', data: { tokenId: mage, spellId: 'fireball' } }))).toContain('Quantidade de alvos');
    expect(t.session.state).toEqual(before);
    expect(t.valid()).toBe(true);
  });

  it('keeps independently positioned areas, rejects extra slots and settles only the matching cast part', () => {
    const t = table(true);
    const mage = t.place('Mago', 'mage', 2, 2);
    const near = t.place('Perto', 'goblin_warrior', 10, 10);
    const far = t.place('Longe', 'goblin_warrior', 20, 20);
    expect(applied(t.session.handle(GM.playerId, { kind: 'monster.cast', data: { tokenId: mage, spellId: 'fireball' } }))).toBe(true);
    const cast = t.session.state.chat.findLast((e): e is Cast => e.kind === 'spell_cast');
    const source = { entryId: cast?.id ?? '', part: 0 };
    const place = (areaIndex: number, x: number, y: number) => t.session.handle(GM.playerId, { kind: 'template.place', data: { mapId: t.mapId, at: { x, y }, source, areaIndex } });
    expect(applied(place(0, 10, 10))).toBe(true);
    expect(applied(place(1, 20, 20))).toBe(true);
    expect(applied(place(2, 11, 10))).toBe(true);
    expect(applied(place(3, 22, 20))).toBe(true);
    expect(t.templates()).toHaveLength(4);
    expect(reason(place(4, 25, 25))).toBe('Índice de área inválido');
    const first = t.templates().find(a => a.areaIndex === 0);
    expect(applied(place(1, 19, 20))).toBe(true);
    expect(t.templates()).toHaveLength(4);
    expect(t.templates().find(a => a.areaIndex === 0)).toEqual(first);
    expect(new Set(t.templates().flatMap(a => a.targets))).toEqual(new Set([near, far]));
    expect(t.valid()).toBe(true);
    expect(applied(t.session.handle(GM.playerId, { kind: 'spell.effect', data: { ...source, targetTokenIds: [near, far], templateId: first?.id } }))).toBe(true);
    expect(t.templates()).toEqual([]);
    expect(t.valid()).toBe(true);
  });

  it('a breath Cone starts at the dragon; a lasting spell (Fog Cloud) stays until removed', () => {
    const t = table();
    const dragon = t.place('Dragão', 'adult_red_dragon', 5, 5, 'large');
    const victim = t.place('Vítima', 'goblin_warrior', 9, 5);
    t.place('Atrás', 'goblin_warrior', 2, 5);
    expect(applied(t.session.handle(GM.playerId, { kind: 'template.place', data: { mapId: t.mapId, at: { x: 20, y: 6 }, source: { tokenId: dragon, actionId: 'fire_breath' } } }))).toBe(true);
    expect(t.templates()[0]).toMatchObject({ label: 'Fire Breath (Dragão)', targets: [victim] });
    t.session.handle(GM.playerId, { kind: 'save.force', data: { source: { tokenId: dragon, actionId: 'fire_breath' }, targetTokenIds: [victim], visibility: 'public', templateId: t.templates()[0]?.id } });
    expect(t.templates()).toEqual([]);

    const fog = t.session.handle(GM.playerId, { kind: 'template.place', data: { mapId: t.mapId, at: { x: 15, y: 15 }, area: { shape: 'sphere', radius: 20 }, label: 'Fog Cloud' } });
    expect(applied(fog)).toBe(true);
    const id = t.templates()[0]?.id ?? '';
    expect(t.templates()[0]?.lasting).toBe(true);
    expect(reason(t.session.handle(ANA.playerId, { kind: 'template.remove', data: { templateId: id } }))).toBe('Só quem pôs o gabarito, ou o mestre, o tira');
    expect(applied(t.session.handle(GM.playerId, { kind: 'template.remove', data: { templateId: id } }))).toBe(true);
  });

  it('a cone needs the caster on the map; a player only places the area of their own spell', () => {
    const t = table();
    expect(reason(t.session.handle(GM.playerId, { kind: 'template.place', data: { mapId: t.mapId, at: { x: 5, y: 5 }, area: { shape: 'cone', length: 15 } } }))).toBe(
      'Esta área parte de quem conjura: ponha o token no mapa',
    );
    const mage = t.place('Mago', 'mage', 2, 2);
    t.session.handle(GM.playerId, { kind: 'monster.cast', data: { tokenId: mage, spellId: 'fireball' } });
    const cast = t.session.state.chat.findLast((e): e is Cast => e.kind === 'spell_cast');
    expect(reason(t.session.handle(ANA.playerId, { kind: 'template.place', data: { mapId: t.mapId, at: { x: 5, y: 5 }, source: { entryId: cast?.id ?? '', part: 0 } } }))).toBe('Só quem conjurou posiciona a área');
  });

  it('players only see the targets they can see', () => {
    const t = table();
    const visible = t.place('Visível', 'goblin_warrior', 10, 10);
    const hidden = t.place('Escondido', 'goblin_warrior', 11, 10, 'medium', true);
    const ops = t.session.handle(GM.playerId, { kind: 'template.place', data: { mapId: t.mapId, at: { x: 11, y: 11 }, area: { shape: 'sphere', radius: 10 }, label: 'Teste' } }).change?.ops ?? [];
    expect(new Set(t.templates()[0]?.targets)).toEqual(new Set([visible, hidden]));
    const view = viewOf(t.session.state, { playerId: ANA.playerId, role: 'player' });
    expect(Object.values(view.templates)[0]?.targets).toEqual([visible]);
    const sent = opsFor(ops, { playerId: ANA.playerId, role: 'player' }, t.session.state);
    expect(sent[0]).toMatchObject({ value: { targets: [visible] } });
  });
});
