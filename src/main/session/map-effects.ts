import { MAX_EFFECT_SOUNDS, MAX_EFFECTS_SIZE, MAX_EFFECT_USES, MAX_MAP_EFFECTS, type EffectUse, type MapEffect, type MapEffects } from '../../shared/map-effect';
import type { Intent, PatchOp, Role } from '../../shared/protocol';
import { sniffAudioMime } from '../assets/store';
import { type SessionContext, violation } from './context';

type MapEffectIntent = Extract<Intent, { kind: 'map_effect.create' | 'map_effect.update' | 'map_effect.remove' | 'map_effect.use' | 'effect_sound.add' | 'effect_sound.remove' }>;

const EMPTY: MapEffects = { effects: {}, uses: [], sounds: {} };
const ASSET = 'asset:';

/** Os áudios importados que um efeito toca. */
const soundsOf = ({ sounds, advanced }: MapEffect): string[] =>
  [sounds.leave, sounds.land, ...(advanced?.layers ?? []).map((layer) => layer.sound)].flatMap((sound) => (sound?.source.startsWith(ASSET) ? [sound.source.slice(ASSET.length)] : []));

/** Efeitos da campanha (nota 0290): só aparência, criados e ligados pelo mestre. */
export function mutateMapEffects(ctx: SessionContext, role: Role, intent: MapEffectIntent): PatchOp[] {
  ctx.requireGm(role);
  const current = ctx.current.mapEffects ?? EMPTY;
  const save = (change: Partial<MapEffects>): PatchOp[] => [{ op: 'add', path: '/mapEffects', value: { ...current, ...change } }];
  const existing = (id: string, revision?: number) => {
    const record = current.effects[id];
    if (!record) throw violation('Efeito não encontrado');
    if (revision !== undefined && record.revision !== revision) throw violation('Efeito alterado; revise a versão atual');
    return record;
  };
  const check = ({ name, effect }: { name: string; effect: MapEffect }, id?: string): void => {
    const others = Object.values(current.effects).filter((each) => each.id !== id);
    if (JSON.stringify(others).length + JSON.stringify(effect).length > MAX_EFFECTS_SIZE) throw violation('Os efeitos da campanha ocupam espaço demais; exclua algum');
    if (Object.values(current.effects).some((each) => each.id !== id && each.name === name)) throw violation(`Já existe um efeito chamado ${name}`);
    if (soundsOf(effect).some((sha) => !current.sounds[sha])) throw violation('Importe o som antes de usá-lo no efeito');
  };

  switch (intent.kind) {
    case 'map_effect.create': {
      if (Object.keys(current.effects).length >= MAX_MAP_EFFECTS) throw violation('Limite de efeitos da campanha atingido');
      check(intent.data);
      const id = ctx.deps.newId();
      return save({ effects: { ...current.effects, [id]: { ...intent.data, id, revision: 1 } } });
    }
    case 'map_effect.update': {
      const { id, expectedRevision, ...data } = intent.data;
      const record = existing(id, expectedRevision);
      check(data, id);
      return save({ effects: { ...current.effects, [id]: { ...data, id, revision: record.revision + 1 } } });
    }
    case 'map_effect.remove': {
      const { id, expectedRevision } = intent.data;
      existing(id, expectedRevision);
      return save({ effects: Object.fromEntries(Object.entries(current.effects).filter(([key]) => key !== id)), uses: current.uses.filter((use) => use.effectId !== id) });
    }
    case 'map_effect.use': {
      const { kind, contentId, effectId } = intent.data;
      const others = current.uses.filter((use) => use.kind !== kind || use.contentId !== contentId);
      if (effectId === null) return save({ uses: others });
      existing(effectId);
      if (kind === 'spell' ? !ctx.deps.spell(contentId) : !isWeapon(ctx, contentId)) throw violation(kind === 'spell' ? 'Magia não encontrada' : 'Arma não encontrada');
      if (others.length >= MAX_EFFECT_USES) throw violation('Limite de magias e armas com efeito atingido');
      return save({ uses: [...others, { kind, contentId, effectId }] });
    }
    case 'effect_sound.add': {
      const { sha256, name } = intent.data;
      if (!current.sounds[sha256] && Object.keys(current.sounds).length >= MAX_EFFECT_SOUNDS) throw violation('Limite de sons da campanha atingido');
      const bytes = ctx.deps.readAsset?.(sha256);
      if (!bytes || !sniffAudioMime(bytes)) throw violation('Som inválido ou ausente no Host');
      return save({ sounds: { ...current.sounds, [sha256]: { name } } });
    }
    case 'effect_sound.remove': {
      const { sha256 } = intent.data;
      if (!current.sounds[sha256]) throw violation('Som não encontrado');
      const user = Object.values(current.effects).find(({ effect }) => soundsOf(effect).includes(sha256));
      if (user) throw violation(`O efeito ${user.name} usa este som`);
      return save({ sounds: Object.fromEntries(Object.entries(current.sounds).filter(([key]) => key !== sha256)) });
    }
  }
}

function isWeapon(ctx: SessionContext, id: string): boolean {
  const item = ctx.deps.item(id);
  return item?.kind === 'weapon' || (item?.kind === 'magic_item' && item.category === 'weapon');
}

/** O efeito ligado ao primeiro destes conteúdos, para a entrada do chat. */
export function mapEffectFor(ctx: SessionContext, kind: EffectUse['kind'], ...contentIds: (string | undefined)[]): { mapEffect?: string } {
  for (const id of contentIds) {
    const use = id === undefined ? undefined : ctx.current.mapEffects?.uses.find((each) => each.kind === kind && each.contentId === id);
    if (use) return { mapEffect: use.effectId };
  }
  return {};
}

/** O que os jogadores recebem: a aparência em uso, sem os nomes, os vínculos nem o que ainda é rascunho do mestre. */
export function playerMapEffects({ effects, uses, sounds }: MapEffects): MapEffects {
  const used = new Set(uses.map((use) => use.effectId));
  const shown = Object.values(effects).filter((record) => used.has(record.id));
  const heard = new Set(shown.flatMap(({ effect }) => soundsOf(effect)));
  return {
    effects: Object.fromEntries(shown.map((record) => [record.id, { ...record, name: 'Efeito' }])),
    uses: [],
    sounds: Object.fromEntries(Object.keys(sounds).filter((sha) => heard.has(sha)).map((sha) => [sha, { name: 'Som' }])),
  };
}
