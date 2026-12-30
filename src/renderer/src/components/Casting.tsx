import { spellCastingDisplay } from '../spell-casting-fields';
import { useMeasurements } from '../store/measurements';
import { SpellMaterialSupplies } from '../tidy/quadrone/components/SpellMaterialSupplies';
import { ChatText } from './ChatText';
import { missingSpellMaterial, requiredSpellMaterials, waysToCastFromSource } from './sheet-availability';
import { spellSourceAbilities, sourceClassId } from '../../../shared/spell-source-routes';
import { spellStateBlock } from '../../../shared/spell-state';
import { classSourceForCast, spellClassOptions } from '../../../shared/spell-class-sources';
import { useContext, useEffect, useImperativeHandle, useRef, type ReactNode, type Ref, useState } from 'react';
import type { DerivedSheet } from 'rules-engine';
import { spaceSquares } from 'rules-engine/space';
import { applySpellBoosts, initialSpellPartIndices, resolveSpellParts } from 'rules-engine/spells';
import { transmuteParts, METAMAGIC_AFTER_ROLL, OVERCHANNEL_COUNTER, overchannelBacklash, TRANSMUTABLE_DAMAGE } from 'rules-engine/metamagic';
import { availableUses } from 'rules-engine/resources';
import type { Ability, DamageType, MetamagicOption } from 'rules-engine/schemas';
import { MAX_SAVE_TARGETS, WORLD_UNITS_PER_CELL, type ChatEntry, type IntentData, type Point, type SessionCharacter, type SessionState, type SpellEffectPart, type TableCondition } from '../../../shared/protocol';
import { sendIntent, useTable } from '../store/table';
import type { SpellPresentation } from '../../../shared/ipc';
import type { MonsterSpellEntry } from '../tidy/quadrone/host-api';
import { followMarks, type FollowState, useMarkedTargets } from './marked-targets';
import { defaultSpellTargets } from './spell-target-defaults';
import { GoldHeaderUnderline } from '../tidy/quadrone/components/GoldHeaderUnderline';
import { cancelAreaPlacement, getAreaPlacement, startAreaPlacement, TeleportDraftOwnerContext, type AreaPlacementRequest } from '../store/area-placement';
import { TeleportDestinationPicker } from './TeleportDestinationPicker';
import { TeleportDestinationPicker3D } from './TeleportDestinationPicker3D';
import { teleportDestinationProblem } from '../../../shared/teleportation';
import type { ChatViewer } from './Chat';
import { TargetChecklist } from './SaveEffect';
import { CastSummon } from './Summons';
import { CastShape } from './Forms';
import { castCountered, CounterResult, CounterspellActions } from './Counterspell';
import { ProposalActions } from './SheetRollEntries';
import { describeEffect } from './effect-forms';
import { ABILITY_LABEL, CONDITION_LABEL, DAMAGE_LABEL, signed } from './sheet-labels';

/**
 * Conjurar (nota 0053): escolher a magia e a forma (espaço, sem espaço ou
 * ritual); o Host gasta, cuida da Concentração e publica a magia no chat.
 * As partes configuradas na ficha podem ser resolvidas na mesma intenção;
 * o chat mantém a opção de resolução posterior para gabaritos e reações.
 */


const levelLabel = (level: number): string => (level === 0 ? 'truque' : `${level}º`);

export function CastSpellForm({ character, sheet, names, initialSpellId, initialSourceKey, initialPreferPact, spellDetails, onDone, onCancel, onPendingChange }: { character: SessionCharacter; sheet: DerivedSheet; names: Record<string, string>; initialSpellId?: string; initialSourceKey?: string | undefined; initialPreferPact?: boolean | undefined; spellDetails?: Record<string, SpellPresentation> | undefined; onDone?: (() => void) | undefined; onCancel?: (() => void) | undefined; onPendingChange?: ((pending: boolean) => void) | undefined }) {
  useMeasurements();
  const castable = [...sheet.spellcasting.castable].sort((a, b) => a.level - b.level || (names[a.spellId] ?? a.spellId).localeCompare(names[b.spellId] ?? b.spellId));
  const [selectedSpellId, setSpellId] = useState(() => initialSpellId ?? '');
  const spellId = castable.some((entry) => entry.spellId === selectedSpellId) ? selectedSpellId : '';
  const [wayKey, setWayKey] = useState('');
  const [ability, setAbility] = useState<Ability | ''>('');
  const [classId,setClassId] = useState('');
  const [metamagic, setMetamagic] = useState<MetamagicOption[]>([]);
  const [transmuteTo, setTransmuteTo] = useState<DamageType | ''>('');
  const [overchannel, setOverchannel] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [defer, setDefer] = useState(false);
  const inFlight = useRef(false);
  const drafts = useRef<Record<number, SpellPartDraftHandle | null>>({});
  const table = useTable();
  const state = table.status === 'table' ? table.view.state : undefined;
  const targets = Object.values(state?.tokens ?? {}).filter(t => t.mapId === state?.activeMapId).map(t => ({ id: t.id, name: t.name, characterId: t.characterId }));
  const inDialog = onCancel !== undefined;
  if (castable.length === 0 || (inDialog && initialSpellId !== undefined && spellId === '')) return <>
    <p className="hint">Nenhuma magia disponível para conjurar.</p>
    {onCancel && <footer className="button-bar"><button type="button" className="button button-secondary" onClick={onCancel}>Fechar</button></footer>}
  </>;
  // Metamagic ao conjurar (nota 0109): Empowered e Seeking ficam para depois da rolagem.
  const metaOptions = sheet.metamagic.options.filter((o) => !METAMAGIC_AFTER_ROLL.has(o.option));
  const metaResource = metaOptions[0] ? sheet.resources.find((r) => r.id === metaOptions[0]?.resourceId) : undefined;
  const metaLeft = metaResource ? availableUses(metaResource.max, character.resourcesSpent, metaResource.id) : 0;
  const metaCost = metaOptions.filter((o) => metamagic.includes(o.option)).reduce((sum, o) => sum + o.cost, 0);
  const transmuting = metamagic.includes('transmuted');
  const toggleMeta = (option: MetamagicOption): void => {
    setMetamagic(metamagic.includes(option) ? metamagic.filter((o) => o !== option) : [...metamagic, option]);
  };
  const sourceKey = spellId === initialSpellId ? initialSourceKey : undefined;
  const sourceClass = sourceClassId(sourceKey);
  const ways = spellId ? waysToCastFromSource(sheet, character, spellId, sourceKey) : [];
  const preferredWay = initialPreferPact && sourceClass !== undefined ? ways.find(w => w.key === 'pact') : undefined;
  const way = ways.find((w) => w.key === wayKey) ?? preferredWay ?? ways[0];
  // Magia de duas fontes com atributos diferentes: quem conjura escolhe (sem escolha, o Host usa a de maior CD).
  const mode = way === undefined ? undefined : typeof way.using === 'object' ? 'slots' : way.using;
  const sourceAbilities = mode === undefined ? undefined : spellSourceAbilities(sheet.spellcasting, spellId, sourceKey, mode);
  const casters = (castable.find((c) => c.spellId === spellId)?.casters ?? []).filter(c => (way?.using === 'ritual' || !c.ritualOnly) && (sourceAbilities === undefined || sourceAbilities.includes(c.ability)));
  const caster = casters.find((c) => c.ability === ability);
  const classOptions = spellClassOptions(sheet.spellcasting,spellId).filter(option=>mode!==undefined && option.modes.includes(mode) && (sourceClass === undefined || option.classId === sourceClass));
  const preferredClass = sourceClass ?? (classId || character.spellClassSources?.[spellId]);
  const chosenClass = mode === undefined || !classOptions.length ? undefined : classSourceForCast(sheet.spellcasting,spellId,mode,preferredClass);
  // Overchannel (nota 0110): com espaço de 1º até o máximo; do segundo uso, o dano em quem conjura.
  const slotLevel = way && typeof way.using === 'object' ? (way.using.slot === 'pact' ? sheet.spellcasting.pactSlots?.level : way.using.slot.level) : undefined;
  const overchannelFits = sheet.overchannel !== undefined && slotLevel !== undefined && slotLevel <= sheet.overchannel.maxSlotLevel;
  const overchannelUse = (character.resourcesSpent[OVERCHANNEL_COUNTER] ?? 0) + 1;
  const backlash = sheet.overchannel && slotLevel !== undefined ? overchannelBacklash(sheet.overchannel, overchannelUse, slotLevel) : undefined;
  // A prévia usa as mesmas funções puras do motor; o Host resolve e valida de novo.
  const materialStatus = spellDetails?.[spellId];
  const requiredMaterials = requiredSpellMaterials(materialStatus?.materialSupplies, metamagic.includes('subtle'));
  const missingMaterial = missingSpellMaterial(materialStatus?.materialSupplies, metamagic.includes('subtle'));
  const materialProblem = missingMaterial
    ? missingMaterial.label + ': material necessário ' + String(missingMaterial.quantity) + ', disponível ' + String(missingMaterial.available)
    : undefined;
  const definition = materialStatus?.definition;
  const known = castable.find(c => c.spellId === spellId);
  const previewCaster = chosenClass ? { ability: chosenClass.ability, saveDc: chosenClass.saveDc.total, attack: chosenClass.attack } : caster ?? casters[0];
  const previewLevel = (slotLevel ?? known?.level ?? 0) + (metamagic.includes('twinned') ? 1 : 0);
  const previewClassIds = chosenClass ? [chosenClass.classId] : sheet.spellcasting.classes.filter(c => c.cantrips.includes(spellId) || (c.spells.includes(spellId) && (c.preparedSpellIds === undefined || c.preparedSpellIds.includes(spellId) || (way?.using === 'ritual' && c.classId === 'wizard')))).map(c => c.classId);
  const preview: PartFormEntry | undefined = definition && previewCaster && way ? {
    id: '', characterId: character.id, spellName: definition.name, level: known?.level ?? 0, metamagic,
    effect: {
      spellId, ability: previewCaster.ability, saveDc: previewCaster.saveDc, attackBonus: previewCaster.attack.total,
      parts: (() => {
        const { parts } = applySpellBoosts(definition, resolveSpellParts(definition, { slotLevel: previewLevel, characterLevel: sheet.level, modifier: sheet.abilities[previewCaster.ability].modifier }), sheet.spellBoosts, {
          classIds: previewClassIds, slotLevel: typeof way.using === 'object' ? previewLevel : undefined,
          campaignDice: { customFaces: denomination => state?.customDiceTerms?.find(term => term.denomination === denomination)?.values ?? [] },
        });
        return transmuting && transmuteTo !== '' ? transmuteParts(parts, transmuteTo) : parts;
      })(),
      ...(definition.area ? { area: definition.area } : {}),
    },
  } : undefined;
  const previewParts = preview?.effect?.parts ?? [];
  const targetCountProblem = previewParts.some(part => part.count !== undefined && (!Number.isSafeInteger(part.count) || part.count < 1 || part.count > MAX_SAVE_TARGETS));
  const initialParts = definition ? initialSpellPartIndices(definition) : [];
  const immediate = !defer && initialParts.length > 0;
  const laterCount = previewParts.length - initialParts.length;
  const selectedAbility = caster?.ability ?? (sourceAbilities !== undefined ? casters[0]?.ability : undefined);
  const cast = (): void => {
    if (!way || (sourceAbilities !== undefined && !chosenClass && selectedAbility === undefined) || inFlight.current || materialProblem || targetCountProblem) return;
    const effects: SpellEffectDraft[] = [];
    if (immediate) {
      for (const index of initialParts) {
        const request = drafts.current[index]?.request();
        if (!request) {
          setError('Complete os alvos e as opções das partes iniciais da magia.');
          return;
        }
        effects.push(request);
      }
    }
    inFlight.current = true;
    onPendingChange?.(true);
    setBusy(true);
    setError(null);
    const meta = metamagic.length > 0 ? { metamagic: { options: metamagic, ...(transmuting && transmuteTo !== '' ? { damageType: transmuteTo } : {}) } } : {};
    const over = overchannel && overchannelFits ? { overchannel: true as const } : {};
    void sendIntent({ kind: 'spell.cast', data: { characterId: character.id, spellId, using: way.using, ...(chosenClass ? { classId:chosenClass.classId } : selectedAbility ? { ability: selectedAbility } : {}), ...meta, ...over, ...(effects.length ? { effects } : {}) } }).then((refused) => {
      inFlight.current = false;
      onPendingChange?.(false);
      setBusy(false);
      setError(refused);
      if (!refused) {
        setMetamagic([]);
        setTransmuteTo('');
        setOverchannel(false);
        onDone?.();
      }
    }).catch(() => {
      inFlight.current = false;
      onPendingChange?.(false);
      setBusy(false);
      setError('Não foi possível conjurar a magia.');
    });
  };
  const castDisabled = busy || !way || (sourceAbilities !== undefined && !chosenClass && selectedAbility === undefined) || !!materialProblem || targetCountProblem || !sheet.spellcasting.canCast || (transmuting && transmuteTo === '');
  const castLabel = immediate ? 'Conjurar e resolver' : 'Conjurar';
  return (
    <form className={inDialog ? 'spell-cast-config' : 'cast-form'} onSubmit={event => { event.preventDefault(); event.stopPropagation(); if (!castDisabled) cast(); }} aria-busy={busy}>
      <fieldset className="spell-cast-fields" disabled={busy}>
      {inDialog && <legend>Conjuração <GoldHeaderUnderline /></legend>}
      {(!inDialog || initialSpellId === undefined) && <label className={inDialog ? 'spell-cast-field' : undefined}>
        {inDialog && <span>Magia</span>}
      <select
        aria-label="Magia a conjurar"
        value={spellId}
        onChange={(e) => {
          setSpellId(e.target.value);
          setWayKey('');
          setAbility('');
          setClassId('');
          setMetamagic([]);
          setTransmuteTo('');
          setOverchannel(false);
          setDefer(false);
          setError(null);
        }}
      >
        <option value="">Conjurar…</option>
        {castable.map((c) => (
          <option key={c.spellId} value={c.spellId}>
            {names[c.spellId] ?? c.spellId} ({levelLabel(c.level)}
            {c.concentration ? ', C' : ''}
            {c.ritual ? ', R' : ''})
          </option>
        ))}
      </select>
      </label>}
      {inDialog && initialSpellId !== undefined && known && <p className="font-label-medium">{levelLabel(known.level)}{known.level > 0 ? ' círculo' : ''}{known.ritual ? ' · Ritual' : ''}</p>}
      {inDialog && definition && <div className="spell-cast-summary">
        <span><i className="fas fa-clock" aria-hidden="true" /> {definition.castingTime}</span>
        <span><i className="fas fa-bullseye" aria-hidden="true" /> {spellCastingDisplay('range', definition.range)}</span>
        <span><i className="fas fa-hourglass-half" aria-hidden="true" /> {definition.duration}</span>
        {definition.concentration && <span><i className="fas fa-brain" aria-hidden="true" /> Concentração</span>}
      </div>}
      <SpellMaterialSupplies rows={requiredMaterials} problem={materialProblem} />
      {targetCountProblem && <p role="alert">Quantidade de alvos/aplicações da magia inválida (máximo 20).</p>}
      {spellId !== '' &&
        (ways.length > 0 ? (
          <>
            <label className={inDialog ? 'spell-cast-field' : undefined}>
              {inDialog && <span>Como conjurar</span>}
            <select aria-label="Como conjurar" value={way?.key ?? ''} onChange={(e) => { setWayKey(e.target.value); }}>
              {ways.map((w) => (
                <option key={w.key} value={w.key}>
                  {w.label}
                </option>
              ))}
            </select>
            </label>
            {classOptions.length > 0 && (classOptions.length > 1 || sourceClass !== undefined) && <label className={inDialog ? 'spell-cast-field' : undefined}>
              {inDialog && <span>Classe de conjuração</span>}
              <select aria-label="Classe de conjuração" value={chosenClass?.classId ?? ''} onChange={e=>{setClassId(e.target.value);}}>
              {classOptions.map(option=><option key={option.classId} value={option.classId}>{names[option.classId] ?? option.classId} — {ABILITY_LABEL[option.ability].long}</option>)}
            </select></label>}
            {!chosenClass && casters.length > 0 && (casters.length > 1 || sourceAbilities !== undefined) && (
              <label className={inDialog ? 'spell-cast-field' : undefined}>
                {inDialog && <span>Atributo de conjuração</span>}
              <select aria-label="Atributo de conjuração" value={caster?.ability ?? casters[0]?.ability ?? ''} onChange={(e) => { setAbility(casters.find((c) => c.ability === e.target.value)?.ability ?? ''); }}>
                {casters.map((c) => (
                  <option key={c.ability} value={c.ability}>
                    {ABILITY_LABEL[c.ability].long} (CD {c.saveDc}, {signed(c.attack.total)})
                  </option>
                ))}
              </select></label>
            )}
            {metaOptions.length > 0 && (
              <fieldset className="metamagic spell-cast-section">
                <legend>
                  Metamagic{metaResource ? ` (${metaResource.name}: ${metaLeft}/${metaResource.max})` : ''}{inDialog && <GoldHeaderUnderline />}
                </legend>
                {metaOptions.map((o) => (
                  <label key={o.option} className={inDialog ? 'checkbox' : undefined}>
                    <input type="checkbox" checked={metamagic.includes(o.option)} onChange={() => { toggleMeta(o.option); }} />
                    {o.name} ({o.cost})
                  </label>
                ))}
                {transmuting && (
                  <select aria-label="Tipo novo do dano" value={transmuteTo} onChange={(e) => { setTransmuteTo(TRANSMUTABLE_DAMAGE.find((t) => t === e.target.value) ?? ''); }}>
                    <option value="">tipo novo…</option>
                    {TRANSMUTABLE_DAMAGE.map((t) => (
                      <option key={t} value={t}>
                        {DAMAGE_LABEL[t]}
                      </option>
                    ))}
                  </select>
                )}
                {metaCost > 0 && <span className="hint">Custo: {metaCost}</span>}
              </fieldset>
            )}
            {sheet.overchannel && overchannelFits && (
              <label className={inDialog ? 'overchannel checkbox' : 'overchannel'} title="Dano máximo no turno em que conjura">
                <input type="checkbox" checked={overchannel} onChange={() => { setOverchannel(!overchannel); }} />
                {sheet.overchannel.name}
                {overchannel && <span className="hint"> {backlash ? `${overchannelUse}º uso: ${backlash} ${DAMAGE_LABEL[sheet.overchannel.backlash.damageType].toLowerCase()} em você` : 'primeiro uso: sem dano'}</span>}
              </label>
            )}
            {preview && previewParts.length > 0 && <fieldset className="spell-cast-section">
              <legend>Efeitos e alvos {inDialog && <GoldHeaderUnderline />}</legend>
              {initialParts.length > 0 && <label className={inDialog ? 'checkbox' : undefined}><input type="checkbox" checked={defer} onChange={event => { setDefer(event.target.checked); }} /> Aguardar reações ou gabarito antes de resolver</label>}
              {initialParts.length === 0 ? <p className="hint">Esta magia tem efeitos condicionais, alternativos ou posteriores. Use-os no chat no momento apropriado.</p> :
                defer ? <p className="hint">A magia será publicada sem rolar os efeitos. A mesa pode reagir antes da resolução no chat.</p> : <div className={inDialog ? 'spell-cast-parts' : 'spell-parts'}>
                <p className="hint">Resolução imediata: não há pausa para Counterspell. Marque a opção acima se a mesa precisar reagir.</p>
                {previewParts.map((part, index) => initialParts.includes(index) && <section className="spell-cast-part" key={JSON.stringify([spellId, index, part.kind, 'count' in part ? part.count : null, 'damage' in part ? part.damage.map(d => d.type) : null])}>
                  <p className="spell-cast-part-summary">{part.label && <strong>{part.label}: </strong>}{preview.effect && partSummary(part, preview.effect)}</p>
                  <SpellPartForm entry={preview} part={part} index={index} targets={targets} inDialog={inDialog} draftRef={handle => { drafts.current[index] = handle; }} />
                </section>)}
                {laterCount > 0 && <p className="hint">{laterCount} {laterCount === 1 ? 'parte fica disponível' : 'partes ficam disponíveis'} no chat para resolver depois.</p>}
                {definition?.area && <p className="hint">Para posicionar um gabarito no mapa, escolha aguardar antes de resolver.</p>}
              </div>}
            </fieldset>}
          </>
        ) : (
          <span className="hint">{spellStateBlock(character) ?? (sheet.spellcasting.canCast ? 'Sem espaço ou uso disponível.' : 'Não pode conjurar com a armadura atual.')}</span>
        ))}
      {!sheet.spellcasting.canCast && <span className="hint">Armadura sem treinamento: não pode conjurar.</span>}
      </fieldset>
      {error && <p className="error spell-cast-error" role="alert">{error}</p>}
      <footer className={inDialog ? 'button-bar spell-cast-footer' : 'row editor-actions'}>
        {onCancel && <button type="button" className="button button-secondary" disabled={busy} onClick={onCancel}>Cancelar</button>}
        <button type="submit" className={inDialog ? 'button button-primary' : 'small'} disabled={castDisabled}>
          {inDialog && <i className={busy ? 'fas fa-spinner fa-spin' : 'fas fa-wand-sparkles'} aria-hidden="true" />}
          {busy ? 'Conjurando…' : castLabel}
        </button>
      </footer>
    </form>
  );
}

const usingLabel = (entry: Extract<ChatEntry, { kind: 'spell_cast' }>): string => {
  const { using } = entry;
  if (using === 'ritual') return 'ritual';
  if (entry.tokenId !== undefined) return 'do bloco';
  if (using === 'free') return entry.level === 0 ? 'truque' : 'sem espaço';
  if ('item' in using) return 'por item';
  return using.slot === 'pact' ? 'espaço de Pacto' : `espaço de ${using.slot.level}º`;
};

type CastEntry = Extract<ChatEntry, { kind: 'spell_cast' }>;
type PartFormEntry = Pick<CastEntry, 'id' | 'characterId' | 'tokenId' | 'spellName' | 'level' | 'metamagic' | 'effect'>;
export type SpellEffectDraft = Omit<IntentData<'spell.effect'>, 'entryId' | 'templateId'>;
interface SpellPartDraftHandle { request(): SpellEffectDraft | null }
/** An undefined request defers all effects to the chat; null means incomplete input. */
export interface NpcSpellEffectsHandle { request(): SpellEffectDraft[] | undefined | null }

/** Reuses the character spell part forms with a preview of actual statblock casting values. */
export function NpcSpellTargetOptions({ tokenId, entry, effectsRef, onImmediateChange }:
  { tokenId: string; entry: MonsterSpellEntry; effectsRef: Ref<NpcSpellEffectsHandle>; onImmediateChange: (immediate: boolean) => void }) {
  const table = useTable();
  const state = table.status === 'table' ? table.view.state : undefined;
  const caster = state?.tokens[tokenId];
  const targets = Object.values(state?.tokens ?? {}).filter(t => t.mapId === state?.activeMapId).map(t => ({ id: t.id, name: t.name, characterId: t.characterId }));
  const [defer, setDefer] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const drafts = useRef<Record<number, SpellPartDraftHandle | null>>({});
  const initial = entry.effectPreview?.initialParts ?? [];
  const parts = entry.effectPreview?.parts ?? [];
  const area = entry.effectPreview?.area;
  const preview: PartFormEntry | undefined = entry.casting && parts.length > 0 ? {
    id: '', tokenId, spellName: entry.name, level: entry.level,
    effect: { spellId: entry.spellId, ability: entry.casting.ability, saveDc: entry.casting.saveDc, attackBonus: entry.casting.attackBonus, parts, ...(area ? { area } : {}) },
  } : undefined;
  // Weapon attacks currently need a character sheet; unavailable initial parts stay in chat.
  const supported = preview !== undefined && caster !== undefined && caster.mapId === state?.activeMapId && initial.length > 0 && initial.every(index => parts[index] !== undefined && parts[index].kind !== 'weapon_attack');
  const immediate = supported && !defer;
  useEffect(() => { onImmediateChange(immediate); }, [immediate, onImmediateChange]);
  useImperativeHandle(effectsRef, () => ({ request: () => {
    if (!immediate) return undefined;
    const effects: SpellEffectDraft[] = [];
    for (const index of initial) {
      const request = drafts.current[index]?.request();
      if (!request) {
        setError('Complete os alvos e as opções das partes iniciais da magia.');
        return null;
      }
      effects.push(request);
    }
    setError(null);
    return effects;
  } }));
  if (!preview?.effect) return null;
  return <fieldset className="spell-cast-section npc-spell-target-options">
    <legend>Efeitos e alvos <GoldHeaderUnderline /></legend>
    {supported && <label className="checkbox"><input type="checkbox" checked={defer} onChange={event => { setDefer(event.target.checked); setError(null); }} /> Aguardar reações ou gabarito antes de resolver</label>}
    {!immediate ? <p className="hint">A magia será publicada sem rolar os efeitos. Use-os no chat no momento apropriado.</p> : <div className="spell-cast-parts">
      <p className="hint">Resolução imediata: não há pausa para reações. Marque a opção acima para resolver depois.</p>
      {parts.map((part, index) => initial.includes(index) && <section className="spell-cast-part" key={JSON.stringify([entry.spellId, entry.action?.id, index, part.kind, 'count' in part ? part.count : null])}>
        <p className="spell-cast-part-summary">{part.label && <strong>{part.label}: </strong>}{preview.effect && partSummary(part, preview.effect)}</p>
        <SpellPartForm entry={preview} part={part} index={index} targets={targets} inDialog draftRef={handle => { drafts.current[index] = handle; }} />
      </section>)}
      {parts.length > initial.length && <p className="hint">Outras partes ficam disponíveis no chat para resolver depois.</p>}
      {area && <p className="hint">Para posicionar um gabarito no mapa, escolha aguardar antes de resolver.</p>}
    </div>}
    {error && <p role="alert">{error}</p>}
  </fieldset>;
}
type SpellDamageEntry = Extract<ChatEntry, { kind: 'spell_damage' }>;
type SpellAppliedEntry = Extract<ChatEntry, { kind: 'spell_applied' }>;

const END_LABEL = { spell: 'até a magia acabar', caster_turn_start: 'até o início do próximo turno de quem conjurou', caster_turn_end: 'até o fim do próximo turno de quem conjurou', target_turn_end: 'até o fim do turno do alvo' } as const;

/** Ataque e dano direto: um alvo por ataque ou projétil (pode repetir). Os demais: alvos distintos, até `count`. */
const pickPerSlot = (part: SpellEffectPart): part is Extract<SpellEffectPart, { kind: 'attack' | 'damage' }> => part.kind === 'attack' || part.kind === 'damage';

const typeLabel = (type: DamageType | DamageType[]): string => (typeof type === 'string' ? DAMAGE_LABEL[type] : type.map((t) => DAMAGE_LABEL[t]).join(' ou ')).toLowerCase();

/** Resumo de uma parte: "ataque à distância +7 · 2d10 fogo", "salvaguarda de Sabedoria CD 13 · na falha: Paralisado (até a magia acabar)", "cura 2d8+3". */
function partSummary(part: SpellEffectPart, effect: NonNullable<CastEntry['effect']>): string {
  if (part.kind === 'teleport') return `teleporte de quem conjura até ${part.distanceFeet} ft${part.requiresSight ? ' para espaço visível e desocupado' : ' para espaço desocupado'}`;
  const targets = part.count !== undefined && !pickPerSlot(part) ? ` (até ${part.count} alvo${part.count > 1 ? 's' : ''})` : '';
  if (part.kind === 'buff') {
    const effects = [...part.effects.map(describeEffect), ...(part.hpMax !== undefined ? [`+${part.hpMax} PV máximos e PV (rolados por alvo)`] : [])].join(' · ');
    const choice = part.options.length > 0 ? `à escolha: ${part.options.map((o) => o.label).join(', ')}` : '';
    const ends = part.endConditions.length > 0 ? ` · termina ${part.endConditions.map((c) => CONDITION_LABEL[c]).join(', ')}` : '';
    const end = part.effectsEnd ? ` (${END_LABEL[part.effectsEnd]})` : '';
    return `${[effects, choice].filter((t) => t !== '').join(' · ')}${end}${targets}${ends}`;
  }
  if (part.kind === 'weapon_attack') {
    // True Strike (nota 0143): o ataque com a arma, com o atributo de conjuração.
    const extra = part.extra !== undefined ? ` · +${part.extra} ${DAMAGE_LABEL[part.damageType].toLowerCase()}` : '';
    return `um ataque com a arma usada na magia, com ${ABILITY_LABEL[effect.ability].long} · dano da arma ou ${DAMAGE_LABEL[part.damageType].toLowerCase()}${extra}`;
  }
  if (part.kind === 'cure') {
    // Restauração (nota 0140): uma das opções.
    return `acaba com ${part.options.length > 1 ? 'uma: ' : ''}${part.options.map((o) => o.label).join(', ')}${targets}`;
  }
  if (part.kind === 'revive') {
    // De volta da morte (nota 0139).
    if (part.mode === 'stabilize') return `estabiliza quem está com 0 PV${targets}`;
    const hp = part.hp === 'full' ? 'todos os PV' : `${part.hp ?? 1} PV`;
    const within = part.diedWithin !== undefined ? ` · morto há no máximo ${part.diedWithin}` : '';
    const penalty = part.penalty !== undefined ? ` · -${part.penalty} nos Testes d20 (cai a cada descanso longo)` : '';
    const ends = part.endConditions.length > 0 ? ` · termina ${part.endConditions.map((c) => CONDITION_LABEL[c]).join(', ')}` : '';
    return `revive com ${hp}${within}${penalty}${ends}${part.endAfflictions ? ' · acaba com maldições e contágios' : ''}${targets}`;
  }
  if (part.kind === 'heal') {
    const amount = part.healing === 'full' ? 'todos os PV' : part.healing;
    const ends = part.endConditions.length > 0 ? ` · termina ${part.endConditions.map((c) => CONDITION_LABEL[c]).join(', ')}` : '';
    return `${part.temporary ? 'PV temporários' : 'cura'} ${amount}${part.split ? ' divididos entre os alvos' : ''}${targets}${ends}`;
  }
  const conditions = part.kind === 'attack' ? part.onHitConditions : part.kind === 'save' ? part.onFailConditions : part.kind === 'condition' ? part.conditions : [];
  const end = 'conditionsEnd' in part && part.conditionsEnd ? ` (${END_LABEL[part.conditionsEnd]})` : '';
  const conditionText = conditions.map((c) => CONDITION_LABEL[c]).join(part.kind === 'save' && part.conditionChoice ? ' ou ' : ', ');
  if (part.kind === 'condition') return `${conditionText}${end}${targets}`;
  const damage = part.damage.map((d) => `${d.dice} ${typeLabel(d.type)}`).join(' + ');
  const count = pickPerSlot(part) && part.count > 1 ? `${part.count}× ` : '';
  let how: string;
  if (part.kind === 'attack') {
    how = `${count}ataque ${part.attackKind === 'melee' ? 'corpo a corpo' : 'à distância'} ${signed(effect.attackBonus)}${part.onMiss ? ' (metade no erro)' : ''}${part.drain ? ' · quem conjura recupera metade do dano' : ''}`;
  } else if (part.kind === 'save') {
    const success = part.damage.length === 0 ? '' : part.onSuccess === 'half' ? ' (metade no sucesso)' : ' (nada no sucesso)';
    how = `salvaguarda de ${ABILITY_LABEL[part.ability].long} CD ${effect.saveDc}${success}${targets}`;
  } else {
    how = `${count}dano direto`;
  }
  const extra = conditions.length > 0 ? ` · ${part.kind === 'attack' ? 'no acerto' : 'na falha'}: ${conditionText}${end}` : '';
  const failEffects = part.kind === 'save' && part.onFailEffects.length > 0 ? ` · na falha: ${part.onFailEffects.map(describeEffect).join(' · ')}` : '';
  const failOptions = part.kind === 'save' && part.options.length > 0 ? ` · na falha, à escolha: ${part.options.map((o) => o.label).join(', ')}` : '';
  // A área que fica no mapa (nota 0146): o Host rola no turno de quem está nela.
  const zone = part.kind === 'save' && part.zone ? ` · ${part.zone.enter ? 'quem entra no gabarito ou começa o turno nele' : 'quem começa o turno no gabarito'} salva sozinho` : '';
  const breaks = part.kind === 'save' && part.breaksConcentration ? ' · na falha, perde a Concentração' : '';
  return `${how}${damage ? ` · ${damage}` : ''}${extra}${breaks}${failEffects}${failOptions}${zone}`;
}

/** Armas empunhadas do personagem alvo, pela ficha dele. */
function WeaponPicker({ characterId, value, onChange }: { characterId: string | null; value: string; onChange: (id: string) => void }) {
  const [weapons, setWeapons] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => {
    let alive = true;
    onChange('');
    if (characterId !== null) {
      void window.vtt.characterSheet(characterId).then((result) => {
        if (alive && result.ok) setWeapons((result.value.sheet?.attacks ?? []).map((a) => ({ id: a.instanceId, name: a.name })));
      });
    }
    return () => {
      alive = false;
    };
  }, [characterId, onChange]);
  return (
    <select aria-label="Arma" value={value} onChange={(e) => { onChange(e.target.value); }}>
      <option value="">{weapons.length > 0 ? 'arma…' : 'sem arma empunhada'}</option>
      {weapons.map((w) => (
        <option key={w.id} value={w.id}>
          {w.name}
        </option>
      ))}
    </select>
  );
}

function CastPartField({ label, native, children }: { label: string; native: boolean; children: ReactNode }) {
  return native ? <label className="spell-cast-field"><span>{label}</span>{children}</label> : <>{children}</>;
}

/** Alvos e opções de uma parte: um alvo por ataque ou projétil (pode repetir), ou alvos distintos (salvaguarda, cura, condição). */
type SpellPartFormProps = { entry: PartFormEntry; part: SpellEffectPart; index: number; targets: { id: string; name: string; characterId: string | null }[]; draftRef?: Ref<SpellPartDraftHandle> | undefined; inDialog?: boolean };

function SpellPartForm(props: SpellPartFormProps) {
  const { part, ...rest } = props;
  return part.kind === 'teleport'
    ? <TeleportPartForm {...rest} part={part} />
    : <RegularSpellPartForm {...rest} part={part} />;
}

function TeleportPartForm({ entry, part, index, draftRef }: Omit<SpellPartFormProps, 'part'> & { part: Extract<SpellEffectPart, { kind: 'teleport' }> }) {
  const table = useTable();
  const state = table.status === 'table' ? table.view.state : undefined;
  const caster = state && Object.values(state.tokens).find(t => entry.tokenId !== undefined
    ? t.id === entry.tokenId
    : t.characterId !== null && t.characterId === entry.characterId && t.mapId === state.activeMapId);
  const map = state && caster ? Object.values(state.maps).find(m => m.id === caster.mapId) : undefined;
  const native3d = map !== undefined && map.scene3d !== null;
  const supported = state !== undefined && caster !== undefined && map !== undefined && map.id === state.activeMapId
    && caster.elevation >= 0 && (native3d || caster.elevation === 0) && !caster.mounted;
  const [col, setCol] = useState('');
  const [row, setRow] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showMap, setShowMap] = useState(false);
  const draftOwner=useContext(TeleportDraftOwnerContext);
  const activePick=useRef<AreaPlacementRequest|null>(null);
  useEffect(()=>()=>{if(activePick.current&&getAreaPlacement()===activePick.current)cancelAreaPlacement();},[]);
  const destination = /^\d+(?:\.5)?$/.test(col) && /^\d+(?:\.5)?$/.test(row)
    ? { x: Number(col) * WORLD_UNITS_PER_CELL, y: Number(row) * WORLD_UNITS_PER_CELL } : undefined;
  const problem = supported && !native3d && destination
    ? teleportDestinationProblem(map, caster, destination, Object.values(state.tokens), part.distanceFeet) : undefined;
  const request: SpellEffectDraft | null = supported && destination && Number.isSafeInteger(destination.x) && Number.isSafeInteger(destination.y)
    && destination.x / WORLD_UNITS_PER_CELL + spaceSquares(caster.size) <= map.width
    && destination.y / WORLD_UNITS_PER_CELL + spaceSquares(caster.size) <= map.height && problem === undefined
    ? { part: index, targetTokenIds: [caster.id], destination }
    : null;
  useImperativeHandle(draftRef, () => ({ request: () => request }));
  return <div className="spell-part-form">
    <p className="hint">Teleporte até {part.distanceFeet} ft. Escolha a célula de destino (a partir de 0, no canto superior esquerdo).</p>
    {!supported ? <p className="hint">Teleporte automático requer o token no mapa ativo, na superfície e sem montaria. Use a resolução manual quando necessário.</p> : <>
      {native3d && <p className="hint">Destino no terreno ou superfície de modelo validada pelo Host. Mapas antigos com modelos precisam ser salvos novamente no editor; líquidos e geometria sem apoio verificável exigem resolução manual.</p>}
      {(!draftRef || draftOwner) && <button type="button" className="button button-primary" disabled={busy} onClick={() => {
        setShowMap(false);
        const request:AreaPlacementRequest={
          area: { shape: 'cube', size: spaceSquares(caster.size) * 5, origin: 'point' },
          label: entry.spellName,
          fromTokenId: caster.id,
          teleport: { entryId: entry.id, part: index, tokenId: caster.id, mapId: map.id, distanceFeet: part.distanceFeet, requiresSight: part.requiresSight,
            ...(draftRef?{draftOwner,selectDestination:(at:Point)=>{
              setCol(String(at.x/WORLD_UNITS_PER_CELL));setRow(String(at.y/WORLD_UNITS_PER_CELL));
            }}:{}) },
        };
        activePick.current=request;
        startAreaPlacement(request);
      }}>Escolher destino na mesa</button>}
      {draftRef && destination && request && <p role="status" className="hint">Destino selecionado: coluna {col}, linha {row}. Confirme a conjuração para teleportar.</p>}
      {draftRef && <>
        <button type="button" className="secondary small" aria-expanded={showMap} onClick={() => {setShowMap(value => !value);}}>
          {showMap ? 'Ocultar prévia' : 'Abrir prévia em janela'}
        </button>
        {showMap && (native3d
          ? <TeleportDestinationPicker3D key={`${map.id}:${caster.id}`} map={map} token={caster}
              distanceFeet={part.distanceFeet} requiresSight={part.requiresSight} selected={destination}
              onSelect={at=>{setCol(String(at.x/WORLD_UNITS_PER_CELL));setRow(String(at.y/WORLD_UNITS_PER_CELL));}} />
          : <TeleportDestinationPicker key={`${map.id}:${caster.id}`} map={map} token={caster}
              distanceFeet={part.distanceFeet} requiresSight={part.requiresSight} selected={destination}
              onSelect={at=>{setCol(String(at.x/WORLD_UNITS_PER_CELL));setRow(String(at.y/WORLD_UNITS_PER_CELL));}} />)}
      </>}
      {problem && <p role="status" className="hint">{problem === 'range' ? 'Destino fora do alcance.' : 'Destino indisponível.'}</p>}
      <label>Coluna <input type="number" min={0} max={map.width - spaceSquares(caster.size)} step={native3d || spaceSquares(caster.size)===0.5 ? 0.5 : 1} value={col} onChange={e => {setCol(e.target.value);}} /></label>
      <label>Linha <input type="number" min={0} max={map.height - spaceSquares(caster.size)} step={native3d || spaceSquares(caster.size)===0.5 ? 0.5 : 1} value={row} onChange={e => {setRow(e.target.value);}} /></label>
      {!draftRef && <button type="button" disabled={!request || busy} onClick={() => {
        if (!request || busy) return;
        setBusy(true);
        void sendIntent({ kind: 'spell.effect', data: { ...request, entryId: entry.id } }).then(refused => { setError(refused); setBusy(false); });
      }}>Teleportar</button>}
      {error && <p role="alert">{error}</p>}
    </>}
  </div>;
}

function RegularSpellPartForm({ entry, part, index, targets, draftRef, inDialog = false }: Omit<SpellPartFormProps, 'part'> & { part: Exclude<SpellEffectPart, { kind: 'teleport' }> }) {
  const invalidCount = part.count !== undefined && (!Number.isSafeInteger(part.count) || part.count < 1 || part.count > MAX_SAVE_TARGETS);
  const slots = pickPerSlot(part) && !invalidCount ? part.count : 0;
  const table = useTable();
  const state = table.status === 'table' ? table.view.state : undefined;
  const mapTargets = useMarkedTargets(targets.map(t => t.id));
  const defaults = () => defaultSpellTargets(mapTargets, targets.map(t => t.id), slots, part.kind === 'weapon_attack' ? 1 : Math.min(part.count ?? MAX_SAVE_TARGETS, MAX_SAVE_TARGETS));
  const [picks, setPicks] = useState<string[]>(() => defaults().picks);
  const [selected, setSelected] = useState<string[]>(() => defaults().selected);
  const choices = 'damage' in part ? part.damage.flatMap((d) => (typeof d.type === 'string' ? [] : d.type)) : [];
  const conditionChoices = part.kind === 'save' && part.conditionChoice ? part.onFailConditions.filter((c): c is TableCondition => c !== 'exhaustion') : [];
  // A restauração (nota 0140) com mais de uma opção também pede a escolha; com uma só, o Host usa ela.
  const options: readonly { label: string }[] = part.kind === 'buff' || part.kind === 'save' ? part.options : part.kind === 'cure' && part.options.length > 1 ? part.options : [];
  // Mass Heal (nota 0140): os PV de cada alvo escolhido.
  const split = part.kind === 'heal' && part.split === true;
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  // True Strike (nota 0143): a arma de quem conjurou, e o tipo é o dela ou o da magia.
  const weaponAttack = part.kind === 'weapon_attack' ? part : undefined;
  const needsWeapon = (part.kind === 'buff' && part.weapon !== undefined) || weaponAttack !== undefined;
  const [weaponId, setWeaponId] = useState('');
  const [option, setOption] = useState('');
  const [damageType, setDamageType] = useState<DamageType | ''>('');
  const [condition, setCondition] = useState<TableCondition | ''>('');
  const [mode, setMode] = useState<'normal' | 'advantage' | 'disadvantage'>('normal');
  const [careful, setCareful] = useState<string[]>([]);
  const [heightened, setHeightened] = useState('');
  const [sculpt, setSculpt] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Sculpt Spells (nota 0114): quem conjurou tem, numa salvaguarda; o Host confere a magia.
  const sculptName = useSculptSpells(part.kind === 'save' ? entry.characterId : undefined);
  const sculptMax = 1 + entry.level;
  // Metamagic da conjuração (nota 0109): Careful e Heightened Spell nas salvaguardas.
  const withCareful = part.kind === 'save' && entry.metamagic?.includes('careful') === true;
  const withHeightened = part.kind === 'save' && entry.metamagic?.includes('heightened') === true;
  // A área no mapa (nota 0099): o gabarito desta parte marca os alvos que estão dentro.
  const area = !draftRef && !pickPerSlot(part) ? entry.effect?.area : undefined;
  const templates = state && !draftRef ? Object.values(state.templates).filter((t) => t.source !== undefined && 'entryId' in t.source && t.source.entryId === entry.id && t.source.part === index) : [];
  const template = templates[0];
  const areaCount = area && 'count' in area ? area.count ?? 1 : 1;
  const templateTargets = new Set(templates.flatMap(t => t.targets));
  // Um gabarito novo (ou posicionado de novo) troca a seleção pelos alvos dentro; depois, quem conjura ajusta.
  const templateKey = templates.length ? templates.map(t => t.id + ':' + t.targets.join(',')).sort().join('|') : undefined;
  const [seenTemplate, setSeenTemplate] = useState<string | undefined>(undefined);
  if (templateKey !== seenTemplate) {
    setSeenTemplate(templateKey);
    if (template) setSelected(targets.filter((t) => templateTargets.has(t.id)).map((t) => t.id));
  }
  // Marcar outro alvo com o formulário aberto troca os escolhidos (nota 0310); o gabarito tem prioridade.
  const [followed, setFollowed] = useState<FollowState<true>>(() => ({ marks: mapTargets.join(','), choice: null }));
  const following = followMarks(followed, mapTargets);
  if (following !== followed) {
    setFollowed(following);
    if (!template && mapTargets.length > 0) {
      const next = defaults();
      setPicks(next.picks);
      setSelected(next.selected);
    }
  }
  const casterToken = state ? (entry.tokenId ?? Object.values(state.tokens).find((t) => t.characterId !== null && t.characterId === entry.characterId && t.mapId === state.activeMapId)?.id) : undefined;
  const chosen = pickPerSlot(part) ? picks.filter((p) => p !== '') : selected;
  const limit = weaponAttack ? 1 : !pickPerSlot(part) ? part.count : undefined;
  const weaponOwner = weaponAttack ? (entry.characterId ?? null) : (targets.find((t) => t.id === selected[0])?.characterId ?? null);
  const splitPool = part.kind === 'heal' && part.split === true ? Number(part.healing) : 0;
  const splitTotal = chosen.reduce((sum, id) => sum + Number(amounts[id] ?? 0), 0);
  const ready =
    !invalidCount && chosen.length > 0 && chosen.length <= MAX_SAVE_TARGETS && chosen.every(id => targets.some(t => t.id === id)) &&
    (limit === undefined || chosen.length <= limit) &&
    (choices.length === 0 || damageType !== '') &&
    (conditionChoices.length === 0 || condition !== '') &&
    (options.length === 0 || option !== '') &&
    (!split || (chosen.every((id) => /^\d+$/.test(amounts[id] ?? '')) && splitTotal <= splitPool)) &&
    (!needsWeapon || weaponId !== '');
  const request: SpellEffectDraft = {
    part: index,
    targetTokenIds: chosen,
    ...(damageType !== '' ? { damageType } : {}),
    ...(condition !== '' ? { condition } : {}),
    ...(option !== '' ? { option: Number(option) } : {}),
    ...(split ? { amounts: chosen.map((id) => Number(amounts[id] ?? 0)) } : {}),
    ...(needsWeapon ? { weaponId } : {}),
    ...((part.kind === 'attack' || part.kind === 'save' || part.kind === 'weapon_attack') && mode !== 'normal' ? { [mode]: true } : {}),
    ...(withCareful && careful.some((id) => chosen.includes(id)) ? { careful: careful.filter((id) => chosen.includes(id)) } : {}),
    ...(withHeightened && heightened !== '' && chosen.includes(heightened) ? { heightened } : {}),
    ...(sculptName !== undefined && sculpt.some((id) => chosen.includes(id)) ? { sculpt: sculpt.filter((id) => chosen.includes(id)) } : {}),
  };
  useImperativeHandle(draftRef, () => ({ request: () => ready ? request : null }));
  const send = (): void => {
    setBusy(true);
    void sendIntent({
      kind: 'spell.effect',
      data: { ...request, entryId: entry.id, ...(template ? { templateId: template.id } : {}) },
    }).then((refused) => {
      setBusy(false);
      setError(refused);
    });
  };
  const verb = { attack: 'Atacar', save: 'Forçar salvaguarda', damage: 'Causar dano', heal: part.kind === 'heal' && part.temporary ? 'Dar PV temporários' : 'Curar', condition: 'Aplicar', buff: 'Aplicar', cure: 'Restaurar', revive: part.kind === 'revive' && part.mode === 'stabilize' ? 'Estabilizar' : 'Reviver', weapon_attack: 'Atacar' }[part.kind];
  return (
    <div className="spell-part-form">
      {invalidCount && <p role="alert">Quantidade de alvos/aplicações da magia inválida (máximo 20).</p>}
      {!template && <div className={inDialog ? 'spell-cast-target-heading' : undefined}>
        {inDialog && <span className="font-label-medium">Alvos · {chosen.length}{limit !== undefined ? `/${limit}` : slots > 0 ? `/${slots}` : ''}</span>}
        <button type="button" className={inDialog ? 'button button-secondary button-small' : 'link'} onClick={() => {
          const next = defaults();
          setPicks(next.picks);
          setSelected(next.selected);
        }}>{inDialog && <i className="fas fa-crosshairs" aria-hidden="true" />} Usar alvos do mapa</button>
      </div>}
      {area && (
        <p>
          {Array.from({ length: areaCount }, (_, areaIndex) => {
            const placed = templates.some(t => (t.areaIndex ?? 0) === areaIndex);
            return <button key={areaIndex} type="button" className="secondary small" onClick={() => {
              startAreaPlacement({ area, label: entry.spellName, source: { entryId: entry.id, part: index }, ...(areaCount > 1 ? { areaIndex } : {}), ...(casterToken !== undefined ? { fromTokenId: casterToken } : {}) });
            }}>{areaCount === 1 ? (placed ? 'Posicionar a área de novo' : 'Área no mapa') : (placed ? 'Reposicionar área ' : 'Posicionar área ') + String(areaIndex + 1)}</button>;
          })}
          {areaCount > 1 && <span className="hint"> {templates.length}/{areaCount} áreas posicionadas.</span>}
          {template && <span className="hint"> {targets.filter(t => templateTargets.has(t.id)).length} na área: marcados abaixo</span>}
          {chosen.length > MAX_SAVE_TARGETS && <span className="hint"> Selecione até {MAX_SAVE_TARGETS} alvos antes de resolver.</span>}
        </p>
      )}
      {!pickPerSlot(part) ? (
        <>
          <TargetChecklist targets={targets} selected={selected} onChange={setSelected} />
          {limit !== undefined && chosen.length > limit && <p className="hint">No máximo {limit} alvo(s) neste círculo.</p>}
        </>
      ) : (
        <div className="row">
          {picks.map((value, i) => (
            <label key={i} className={inDialog ? 'spell-cast-field' : undefined}>
              {inDialog && <span>{slots > 1 ? `Alvo ${i + 1}` : 'Alvo'}</span>}
            <select
              aria-label={`Alvo ${i + 1}`}
              value={value}
              onChange={(e) => {
                setPicks(picks.map((p, j) => (j === i ? e.target.value : p)));
              }}
            >
              <option value="">{slots > 1 ? `alvo ${i + 1}…` : 'alvo…'}</option>
              {targets.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select></label>
          ))}
        </div>
      )}
      <div className="row">
        {choices.length > 0 && (
          <CastPartField label="Tipo de dano" native={inDialog}><select aria-label="Tipo de dano" value={damageType} onChange={(e) => { setDamageType(choices.find((c) => c === e.target.value) ?? ''); }}>
            <option value="">tipo de dano…</option>
            {choices.map((c) => (
              <option key={c} value={c}>
                {DAMAGE_LABEL[c]}
              </option>
            ))}
          </select></CastPartField>
        )}
        {options.length > 0 && (
          <CastPartField label="Opção da magia" native={inDialog}><select aria-label="Opção da magia" value={option} onChange={(e) => { setOption(e.target.value); }}>
            <option value="">escolha…</option>
            {options.map((o, i) => (
              <option key={i} value={String(i)}>
                {o.label}
              </option>
            ))}
          </select></CastPartField>
        )}
        {needsWeapon && <CastPartField label="Arma" native={inDialog}><WeaponPicker key={weaponOwner ?? ''} characterId={weaponOwner} value={weaponId} onChange={setWeaponId} /></CastPartField>}
        {weaponAttack && (
          <CastPartField label="Tipo de dano" native={inDialog}><select aria-label="Tipo de dano" value={damageType} onChange={(e) => { setDamageType(e.target.value === weaponAttack.damageType ? weaponAttack.damageType : ''); }}>
            <option value="">dano da arma</option>
            <option value={weaponAttack.damageType}>{DAMAGE_LABEL[weaponAttack.damageType]}</option>
          </select></CastPartField>
        )}
        {conditionChoices.length > 0 && (
          <CastPartField label="Condição" native={inDialog}><select aria-label="Condição" value={condition} onChange={(e) => { setCondition(conditionChoices.find((c) => c === e.target.value) ?? ''); }}>
            <option value="">condição…</option>
            {conditionChoices.map((c) => (
              <option key={c} value={c}>
                {CONDITION_LABEL[c]}
              </option>
            ))}
          </select></CastPartField>
        )}
        {(part.kind === 'attack' || part.kind === 'save' || part.kind === 'weapon_attack') && (inDialog ?
          <div className="spell-cast-roll-mode">
            <span className="font-label-medium">{part.kind === 'save' ? 'Rolagem dos alvos' : 'Rolagem de ataque'}</span>
            <div className="button-group" role="group" aria-label={part.kind === 'save' ? 'Rolagem dos alvos' : 'Rolagem de ataque'}>
              {(['disadvantage', 'normal', 'advantage'] as const).map(value => <button key={value} type="button"
                className={`button button-secondary button-toggle${mode === value ? ' active' : ''}`}
                aria-pressed={mode === value} onClick={() => { setMode(value); }}>
                {value === 'disadvantage' ? 'Desvantagem' : value === 'advantage' ? 'Vantagem' : 'Normal'}
              </button>)}
            </div>
          </div> :
          <select
            aria-label={part.kind !== 'save' ? 'Vantagem ou Desvantagem no ataque' : 'Vantagem ou Desvantagem dos alvos'}
            value={mode}
            onChange={(e) => { setMode(e.target.value === 'advantage' ? 'advantage' : e.target.value === 'disadvantage' ? 'disadvantage' : 'normal'); }}
          >
            <option value="normal">normal</option>
            <option value="advantage">{part.kind !== 'save' ? 'com Vantagem' : 'alvos com Vantagem'}</option>
            <option value="disadvantage">{part.kind !== 'save' ? 'com Desvantagem' : 'alvos com Desvantagem'}</option>
          </select>
        )}
        {!draftRef && <button type="button" className="secondary small" disabled={busy || !ready} onClick={send}>
          {verb}
        </button>}
      </div>
      {split && chosen.length > 0 && (
        <div className="row">
          {chosen.map((id) => (
            <label key={id}>
              {targets.find((t) => t.id === id)?.name ?? 'Alvo'}{' '}
              <input
                type="number"
                min={0}
                max={splitPool}
                value={amounts[id] ?? ''}
                onChange={(e) => {
                  setAmounts({ ...amounts, [id]: e.target.value });
                }}
              />
            </label>
          ))}
          <span className={splitTotal > splitPool ? 'error' : 'hint'}>
            {splitTotal}/{splitPool} PV
          </span>
        </div>
      )}
      {(withCareful || withHeightened || sculptName !== undefined) && chosen.length > 0 && (
        <div className="row">
          {sculptName !== undefined && (
            <fieldset>
              <legend>
                {sculptName}: passam sozinhos (até {sculptMax})
              </legend>
              {targets
                .filter((t) => chosen.includes(t.id))
                .map((t) => (
                  <label key={t.id}>
                    <input
                      type="checkbox"
                      checked={sculpt.includes(t.id)}
                      disabled={!sculpt.includes(t.id) && sculpt.filter((id) => chosen.includes(id)).length >= sculptMax}
                      onChange={() => {
                        setSculpt(sculpt.includes(t.id) ? sculpt.filter((id) => id !== t.id) : [...sculpt, t.id]);
                      }}
                    />
                    {t.name}
                  </label>
                ))}
            </fieldset>
          )}
          {withCareful && (
            <fieldset>
              <legend>Careful Spell: passam sozinhos</legend>
              {targets
                .filter((t) => chosen.includes(t.id))
                .map((t) => (
                  <label key={t.id}>
                    <input
                      type="checkbox"
                      checked={careful.includes(t.id)}
                      onChange={() => {
                        setCareful(careful.includes(t.id) ? careful.filter((id) => id !== t.id) : [...careful, t.id]);
                      }}
                    />
                    {t.name}
                  </label>
                ))}
            </fieldset>
          )}
          {withHeightened && (
            <select aria-label="Heightened Spell: alvo com Desvantagem" value={heightened} onChange={(e) => { setHeightened(e.target.value); }}>
              <option value="">Heightened Spell: ninguém</option>
              {targets
                .filter((t) => chosen.includes(t.id))
                .map((t) => (
                  <option key={t.id} value={t.id}>
                    Desvantagem: {t.name}
                  </option>
                ))}
            </select>
          )}
        </div>
      )}
      {inDialog && !ready && <p className="hint" role="status">Selecione os alvos e preencha as opções necessárias.</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}

/** As partes da magia estruturada, com o formulário de alvos para quem conjurou (ou o mestre). */
function SpellEffect({ entry, state, viewer }: { entry: CastEntry; state: SessionState; viewer: ChatViewer }) {
  const [open, setOpen] = useState<number | null>(null);
  const { effect } = entry;
  if (!effect) return null;
  const character = entry.characterId !== undefined ? state.characters[entry.characterId] : undefined;
  const casterToken = entry.tokenId !== undefined ? state.tokens[entry.tokenId] : undefined;
  const canUse = viewer.role === 'gm' || character?.ownerId === viewer.playerId || casterToken?.ownerIds.includes(viewer.playerId) === true;
  // Partes já usadas (magia instantânea: uma vez cada).
  const used = new Set(state.chat.flatMap((e) => ('spellOf' in e && e.spellOf?.entryId === entry.id ? [e.spellOf.part] : [])));
  const once = entry.duration === 'Instantaneous';
  const mapId = state.activeMapId;
  // Todos os tokens do mapa, inclusive o de quem conjurou (cura e Invisibility em si mesmo).
  const targets = Object.values(state.tokens)
    .filter((t) => t.mapId === mapId)
    .map((t) => ({ id: t.id, name: t.name, characterId: t.characterId }));
  return (
    <ul className="spell-parts">
      {effect.parts.map((part, i) => {
        const spent = (once || part.kind==='teleport') && used.has(i);
        return (
          <li key={i}>
            <p>
              {part.label && <strong>{part.label}: </strong>}
              {partSummary(part, effect)}
              {spent && <span className="tag">usada</span>}
            </p>
            {canUse && !spent && (
              open === i ? (
                <SpellPartForm entry={entry} part={part} index={i} targets={targets} />
              ) : (
                <button type="button" className="link" onClick={() => { setOpen(i); }}>
                  usar…
                </button>
              )
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Efeito de magia que saiu da ficha: a Concentração acabou, ou alguém o encerrou. */
export function SpellEffectEndedBody({ entry, header }: { entry: Extract<ChatEntry, { kind: 'spell_effect_ended' }>; header: ReactNode }) {
  return (
    <li className="entry condition-event">
      {header}
      <p>
        {entry.characterName}: fim de {entry.effectName}
        <span className="hint"> ({{ concentration: 'a Concentração acabou', removed: 'encerrado', duration: 'fim da duração', replaced: 'a magia foi usada em outro alvo', broken: 'condição, armadura ou morte', triggered: 'valeu e acabou', saved: 'salvou na salvaguarda repetida' }[entry.reason]})</span>
      </p>
    </li>
  );
}

/** Cura ou condição de magia aplicada direto: a cura rolada e o que mudou em cada alvo. */
export function SpellAppliedBody({ entry, header }: { entry: SpellAppliedEntry; header: ReactNode }) {
  const { healing } = entry;
  return (
    <li className="entry roll spell-applied">
      {header}
      <p>
        <span className="roll-label">{entry.casterName}</span> · {entry.label}
      </p>
      {healing && (
        <p className="roll-result">
          {healing.full ? (
            <span className="hint">todos os PV</span>
          ) : healing.rollUnused ? (
            <span className="hint">A rolagem não foi usada</span>
          ) : (
            <>
              {healing.dice && <code>{healing.dice}</code>}
              {healing.rolls.map((r, i) => (
                <span key={i} className="die">
                  {r.custom?.effectiveScore ?? r.custom?.score ?? r.value}
                </span>
              ))}
              <span className="total">
                = {healing.total} {healing.temporary ? 'PV temporários' : 'de cura'}
              </span>
            </>
          )}
        </p>
      )}
      {entry.results.map((r) => (
        <p key={r.targetTokenId} className="hint">
          {r.targetName}: {r.notes.join(' · ') || 'nada mudou'}
        </p>
      ))}
    </li>
  );
}

/** Dano direto de magia (Magic Missile): cada projétil, o alvo e a proposta para o mestre. */
export function SpellDamageBody({ entry, header, proposals }: { entry: SpellDamageEntry; header: ReactNode; proposals: SessionState['proposals'] }) {
  return (
    <li className={`entry roll attack${entry.visibility === 'gm' ? ' secret' : ''}`}>
      {header}
      <p>
        <span className="roll-label">{entry.casterName}</span> · {entry.label}
      </p>
      {entry.results.map((r, i) => (
        <div key={i}>
          <p className="roll-result">
            <span className="hint">{r.targetName}:</span>
            {r.groups.map((g, gi) => (
              <span key={gi} className="damage-group">
                <code>{g.dice}</code>
                {g.rolls.map((roll, ri) => (
                  <span key={ri} className="die">
                    {roll.custom?.effectiveScore ?? roll.custom?.score ?? roll.value}
                  </span>
                ))}
                <span className="hint">{DAMAGE_LABEL[g.type].toLowerCase()}</span>
              </span>
            ))}
            <span className="total">= {r.total} de dano</span>
          </p>
          {r.defenses.map((d, di) => (
            <p key={di} className="hint">
              {d}
            </p>
          ))}
          {r.proposalId !== undefined && r.proposalId in proposals && <ProposalActions proposalId={r.proposalId} />}
        </div>
      ))}
    </li>
  );
}

export function SpellCastBody({ entry, header, state, viewer }: { entry: CastEntry; header: ReactNode; state: SessionState; viewer: ChatViewer }) {
  useMeasurements();
  // Anulada pelo Counterspell (nota 0138): sem as partes, a invocação e a forma.
  const countered = castCountered(state, entry.id);
  return (
    <li className="entry spell-cast">
      {header}
      <p>
        <span className="roll-label">{entry.spellName}</span> · {entry.characterName}
        <span className="tag">{levelLabel(entry.level)}</span>
        <span className="tag">{usingLabel(entry)}</span>
        {entry.concentration && <span className="tag">Concentração</span>}
        {entry.overchannel && <span className="tag">Overchannel</span>}
        {countered && <span className="tag miss-tag">anulada</span>}
      </p>
      <p className="hint">
        {entry.castingTime} · {spellCastingDisplay('range', entry.range)} · {entry.duration}
      </p>
      {entry.counter && <CounterResult counter={entry.counter} />}
      {entry.overchannel?.backlash && (
        <p className="roll-result">
          <span className="roll-label">Em {entry.characterName}:</span>
          {entry.overchannel.backlash.rolls.map((r, i) => (
            <span key={i} className="die">
              {r.value}
            </span>
          ))}
          <span className="total">
            = {entry.overchannel.backlash.total} {DAMAGE_LABEL[entry.overchannel.backlash.type].toLowerCase()}
          </span>
          {entry.overchannel.backlash.proposalId !== undefined && entry.overchannel.backlash.proposalId in state.proposals && <span className="tag">proposto</span>}
        </p>
      )}
      {entry.notes.map((n, i) => (
        <p key={i} className="hint">
          {n}
        </p>
      ))}
      {!countered && (
        <>
          <SpellEffect entry={entry} state={state} viewer={viewer} />
          <CastSummon entry={entry} state={state} viewer={viewer} />
          <CastShape entry={entry} state={state} viewer={viewer} />
          <CounterspellActions entry={entry} state={state} viewer={viewer} />
        </>
      )}
      <details>
        <summary>Texto da magia</summary>
        <ChatText text={entry.description} rules />
      </details>
    </li>
  );
}

/** O nome do Sculpt Spells de quem conjurou, se a ficha tem (nota 0114). */
function useSculptSpells(characterId: string | undefined): string | undefined {
  const [name, setName] = useState<string | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    if (characterId === undefined) return;
    void window.vtt.characterSheet(characterId).then((result) => {
      if (alive) setName(result.ok ? result.value.sheet?.sculptSpells?.name : undefined);
    });
    return () => {
      alive = false;
    };
  }, [characterId]);
  return characterId === undefined ? undefined : name;
}
