import { canUseSheet } from '../../../shared/sheet-access';
import { type ReactNode, useEffect, useState } from 'react';
import { counterspellCheckDc } from 'rules-engine/counterspell';
import { availableSpellSlots } from 'rules-engine/spell-slots';
import { availableUses } from 'rules-engine/resources';
import { spellReactionProfile, type SpellReactionProfile } from 'rules-engine/schemas';
import type { ChatEntry, SessionState, SpellSlotRef } from '../../../shared/protocol';
import { effectiveCastLevel } from '../../../shared/counterspell';
import { ABILITY_LABEL, signed } from './sheet-labels';
import { RollOutcome } from './RollOutcome';
import { sendIntent } from '../store/table';

/**
 * Counterspell (nota 0138): o botão na magia conjurada para os personagens
 * de quem olha que têm a magia e um espaço de 3º círculo ou maior, e a
 * entrada da magia anulada. O Host confere a Reação, o alcance e se a magia
 * já teve efeito; aqui é só para não oferecer o que não cabe.
 */

export interface Viewer {
  playerId: string;
  role: 'gm' | 'player';
}

type CastEntry = Extract<ChatEntry, { kind: 'spell_cast' }>;

/** O id da magia no compêndio (o motor exporta `COUNTERSPELL_ID`, fora do pacote da tela). */
const COUNTERSPELL = 'counterspell';

export interface SlotCaster {
  characterId: string;
  name: string;
  spellId: string;
  spellName: string;
  profile: SpellReactionProfile;
  /** Os espaços que dão para a magia (do círculo dela ou maior), com algum disponível. */
  baseLevel: number;
  slots: { slot: SpellSlotRef; label: string; level: number }[];
  free?: boolean;
}

export function slotCastersFor(result: Awaited<ReturnType<typeof window.vtt.characterSheet>>, id: string, name: string,
  spent: Parameters<typeof availableSpellSlots>[1], kind: SpellReactionProfile['kind'], resources?: Record<string, number>): SlotCaster[] {
  const sheet = result.ok ? result.value.sheet : null;
  if (!result.ok || !sheet || !sheet.spellcasting.canCast) return [];
  const pools = availableSpellSlots(sheet.spellcasting, spent);
  return sheet.spellcasting.castable.flatMap((castable): SlotCaster[] => {
    const definition = result.value.spellDetails?.[castable.spellId]?.definition;
    const profile = definition && spellReactionProfile(definition);
    if (!definition || !profile || profile.kind !== kind) return [];
    const use = castable.free;
    const free = resources !== undefined && (use === 'at_will' || (typeof use === 'object' &&
      sheet.resources.some(r => r.id === use.resourceId && availableUses(r.max, resources, r.id) > 0)));
    const slots = !castable.slots ? [] : [
      ...pools.levels.filter((p) => p.level >= castable.level && p.available > 0).map((p) => ({ slot: { level: p.level }, level: p.level, label: `${p.level}º` })),
      ...(pools.pact && pools.pact.level >= castable.level && pools.pact.available > 0 ? [{ slot: 'pact' as const, level: pools.pact.level, label: `Pacto (${pools.pact.level}º)` }] : []),
    ];
    return slots.length || free ? [{ characterId: id, name, spellId: castable.spellId, spellName: definition.name, baseLevel: castable.level, profile, slots, free }] : [];
  });
}

/**
 * Os personagens de quem olha que podem conjurar a magia `spellId` com um
 * espaço agora (pela ficha calculada no processo main): o Counterspell e o
 * Shield (nota 0141).
 */
export function useSlotCasters(state: SessionState, viewer: Viewer, kind: SpellReactionProfile['kind']): SlotCaster[] {
  const [found, setFound] = useState<SlotCaster[]>([]);
  const mine = Object.values(state.characters).filter((c) => viewer.role === 'gm' || canUseSheet(c, viewer.playerId));
  const key = JSON.stringify(mine.map((c) => [c.id, c.name, c.spellSlotsSpent, kind === 'counterspell' ? c.resourcesSpent : undefined, c.steps, c.adjustments.map((a) => a.id)]));
  useEffect(() => {
    let alive = true;
    const list = JSON.parse(key) as [string, string, Parameters<typeof availableSpellSlots>[1], Record<string, number> | null, ...unknown[]][];
    void Promise.all(
      list.map(async ([id, name, spent, resources]): Promise<SlotCaster[]> => {
        const result = await window.vtt.characterSheet(id);
        return slotCastersFor(result, id, name, spent, kind, resources ?? undefined);
      }),
    ).then((all) => {
      if (alive) setFound(all.flat());
    });
    return () => {
      alive = false;
    };
  }, [key, kind]);
  return found;
}

/** A magia foi anulada (ou já teve efeito), pelo que está no chat. */
export function castCountered(state: SessionState, entryId: string): boolean {
  return state.chat.some((e) => e.kind === 'spell_countered' && e.entryOf === entryId);
}

function castUsed(state: SessionState, entry: CastEntry): boolean {
  return state.chat.some((e) => ('spellOf' in e && e.spellOf?.entryId === entry.id) || (e.kind === 'summoned' && e.entryOf === entry.id));
}

/** A magia ainda pode ser anulada: tem id, não é o próprio Counterspell, e nada dela foi usado. */
export function counterOpen(state: SessionState, entry: CastEntry): boolean {
  return !entry.counter && entry.spellId !== undefined && entry.spellId !== COUNTERSPELL && !castCountered(state, entry.id) && !castUsed(state, entry);
}

export function CounterspellActions({ entry, state, viewer }: { entry: CastEntry; state: SessionState; viewer: Viewer }) {
  const casters = useSlotCasters(state, viewer, 'counterspell');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const used = new Set(state.combat?.usedReactions?.flatMap((r) => (r.characterId !== undefined ? [r.characterId] : [])) ?? []);
  const level = effectiveCastLevel(entry);
  const options = casters.filter(c => c.characterId !== entry.characterId && !used.has(c.characterId) &&
    (c.profile.kind !== 'counterspell' || !c.profile.method ||
      (level !== undefined && !state.chat.some(e => e.kind === 'spell_cast' && e.characterId === c.characterId && e.counter?.entryId === entry.id))));
  if (!counterOpen(state, entry) || options.length === 0) return null;
  const send = (characterId: string, spellId: string, slot: SpellSlotRef | undefined): void => {
    setBusy(true);
    void sendIntent({ kind: 'spell.cast', data: { characterId, spellId, using: slot ? { slot } : 'free', counter: { entryId: entry.id } } }).then((refused) => {
      setBusy(false);
      setError(refused);
    });
  };
  return (
    <div className="proposal">
      {options.flatMap((c) =>
        [...c.slots, ...(c.free ? [{ slot: undefined, level: c.baseLevel, label: 'Grátis' }] : [])].map(s => {
          const check = c.profile.kind === 'counterspell' && c.profile.method === 'ability_check';
          const dc = check && level !== undefined ? counterspellCheckDc(level, s.level) : undefined;
          const outcome = !check ? 'salvaguarda de CON' : dc === undefined ? 'automática' : `teste CD ${dc}`;
          return (
            <button
              key={`${c.characterId}-${c.spellId}-${s.label}`}
              type="button"
              className="secondary small"
              disabled={busy}
              title={check ? 'A magia anulada mantém o gasto de espaço' : 'Se a salvaguarda falhar, o espaço da magia anulada volta'}
              onClick={() => {
                send(c.characterId, c.spellId, s.slot);
              }}
            >
              {c.spellName} ({c.name}, {s.label}) · {outcome}
            </button>
          );
        }),
      )}
      {error && <p className="error">{error}</p>}
    </div>
  );
}

export function CounterResult({ counter }: { counter: NonNullable<CastEntry['counter']> }) {
  if (counter.kind === 'save') return null;
  if (counter.kind === 'automatic') return <p className="hint">Anulação automática · círculo alvo {counter.targetLevel}</p>;
  return <>
    <p>Teste de {ABILITY_LABEL[counter.ability].long} · CD {counter.dc} (10 + {counter.targetLevel})</p>
    <p className="roll-result">
      {counter.dice.map((value, index) => (
        <span key={index} className={value === counter.natural ? 'die' : 'die dropped'}>{value}</span>
      ))}
      <span className="modifier">{signed(counter.modifier)}</span>
      <span className="roll-score">
        <span className="total">= {counter.total}</span>
        <RollOutcome success={counter.success}>{counter.success ? 'sucesso' : 'falha · a magia continua'}</RollOutcome>
      </span>
    </p>
    {[...counter.advantage.map(a => 'Vantagem · ' + a), ...counter.disadvantage.map(d => 'Desvantagem · ' + d), ...counter.notes].map((note, i) =>
      <p key={i} className="hint">{note}</p>)}
  </>;
}

export function SpellCounteredBody({ entry, header }: { entry: Extract<ChatEntry, { kind: 'spell_countered' }>; header: ReactNode }) {
  return (
    <li className="entry roll">
      {header}
      <p>
        <span className="roll-label">{entry.spellName}</span> · {entry.casterName} <span className="tag miss-tag">anulada</span>
      </p>
      <p className="hint">Counterspell de {entry.by}: a magia se dissipa sem efeito</p>
      {entry.notes.map((n, i) => (
        <p key={i} className="hint">
          {n}
        </p>
      ))}
    </li>
  );
}
