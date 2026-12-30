import type { ReactNode } from 'react';
import { convertLength, lengthUnitLabel, useMeasurements } from '../../../store/measurements';
import { CREATURE_TYPE_SUMMARIES } from '../../../../../shared/reference-summaries';
import type { CreatureData, NpcDefenseTraits } from '../host-api';
import { humanizeId, senseLabel, sizeLabel } from '../labels';
import { useTidySetting } from '../settings/store';
import { ActorTraitListEntry, ActorTraitPills, type TraitPill } from './ActorTraitListEntry';

export interface NpcEffectiveDefenses extends NpcDefenseTraits {
  armorCastBlocked?: boolean;
  acBreakdown?: { label: string; value: number; kind: 'base' | 'bonus' | 'minimum' }[];
  speed?: CreatureData['speed'];
  baseAc: number;
  ac: number;
  resistances: readonly string[];
  immunities: readonly string[];
  conditionImmunities: readonly string[];
  vulnerabilities: readonly string[];
  reminders: readonly string[];
}

const CREATURE_TYPES: Readonly<Record<string, string>> = {
  aberration: 'Aberração', beast: 'Besta', celestial: 'Celestial', construct: 'Constructo',
  dragon: 'Dragão', elemental: 'Elemental', fey: 'Feérico', fiend: 'Ínfero', giant: 'Gigante',
  humanoid: 'Humanoide', monstrosity: 'Monstruosidade', ooze: 'Limo', plant: 'Planta', undead: 'Morto-vivo',
};

export function npcCreatureTypeLabel(creature: Pick<CreatureData, 'type' | 'tags' | 'swarmOf'>): string {
  const type = CREATURE_TYPES[creature.type] ?? humanizeId(creature.type);
  const swarm = creature.swarmOf ? `Enxame de criaturas (${sizeLabel(creature.swarmOf)}) · ` : '';
  return swarm + type + (creature.tags?.length ? ` (${creature.tags.join(', ')})` : '');
}

export function npcMovementPills(speed: CreatureData['speed']): TraitPill[] {
  const units = lengthUnitLabel();
  const modes = [
    ['walk', 'Caminhada'], ['fly', 'Voo'], ['swim', 'Natação'],
    ['climb', 'Escalada'], ['burrow', 'Escavação'],
  ] as const;
  const entries: TraitPill[] = modes.flatMap(([key, label]) => {
    const value = speed[key];
    if (value === undefined) return [];
    return [{ key, label: key === 'fly' && speed.hover ? label + ' (pairar)' : label, value: convertLength(value), units }];
  });
  if (speed.note) entries.push({ key: 'note', label: speed.note });
  return entries;
}

const pills = (values?: readonly string[]): TraitPill[] => values?.map(label => ({ label })) ?? [];

/** NpcTraitCreatureType.svelte, read-only because the host uses catalog blocks.
 * Keep a visible row for standalone statblocks, with no fake gear action. */
export function NpcTraitCreatureType({ creature }: { creature: CreatureData }) {
  const [creatureTypeReferences] = useTidySetting('referenceTooltipCreatureType');
  const summary = creatureTypeReferences && creature.type in CREATURE_TYPE_SUMMARIES
    ? CREATURE_TYPE_SUMMARIES[creature.type as keyof typeof CREATURE_TYPE_SUMMARIES]
    : undefined;
  return <div className="list-entry traits-creature-type">
    <div className="list-label flexrow">
      <h4 className="font-weight-label"><i className="fa-solid fa-paw" aria-hidden="true" /> Tipo de criatura</h4>
    </div>
    <div className="list-content"><div className="list-values trait-item">
      <ActorTraitPills entries={[{ label: npcCreatureTypeLabel(creature), ...(summary ? { title: summary } : {}) }]} />
    </div></div>
  </div>;
}

/** NpcTraits.svelte order and native trait classes. Base senses and movement
 * describe the published block; only the authorized host response supplies
 * effective token defenses. Never derive combat effects in the renderer. */
export function NpcTraits({ creature, base, effective, status, hitDice }: {
  creature: CreatureData;
  base?: NpcDefenseTraits;
  effective?: NpcEffectiveDefenses;
  status?: 'loading' | 'unavailable';
  hitDice?: ReactNode;
}) {
  const { length: lengthUnit } = useMeasurements();
  const units = lengthUnitLabel(lengthUnit);
  const defenses = effective ?? base;
  const senseSource = effective?.senseEntries !== undefined ? effective : base;
  const senses: TraitPill[] = senseSource?.senseEntries !== undefined
    ? senseSource.senseEntries.map(entry => ({ label: senseLabel(entry.sense), value: convertLength(entry.feet, lengthUnit), units, title: effective?.senseEntries !== undefined ? 'Sentido efetivo' : 'Sentido do bloco' }))
    : pills(senseSource?.senses);
  const languages = pills(creature.languages ? [creature.languages] : []);
  if (creature.telepathy !== undefined) languages.push({ label: 'Telepatia', value: convertLength(creature.telepathy, lengthUnit), units });
  const common = { configButtonLocation: 'label' as const };
  return <div className="list traits">
    {hitDice}
    <ActorTraitListEntry {...common} label={effective?.speed ? "Deslocamentos efetivos" : "Deslocamentos do bloco"} icon="fa-solid fa-person-running" traitClass="traits-speeds"
      pillClass="trait-speed" entries={npcMovementPills(effective?.speed ?? creature.speed)} />
    <ActorTraitListEntry {...common} label={effective?.senseEntries !== undefined ? "Sentidos efetivos" : "Sentidos do bloco"} icon="fa-solid fa-eye" traitClass="traits-senses"
      pillClass="trait-sense" entries={senses} />
    <ActorTraitListEntry {...common} label="Tamanho" icon="fa-solid fa-ruler-combined" traitClass="traits-size"
      entries={pills(creature.size.map(sizeLabel))} />
    <NpcTraitCreatureType creature={creature} />
    {status && <p className="font-default-small color-text-lighter" role="status">
      {status === 'loading' ? 'Atualizando defesas do token…' : 'Defesas efetivas indisponíveis; valores do bloco, quando disponíveis.'}
    </p>}
    {effective && <div className="list-entry">
      <div className="list-label flexrow"><h4 className="font-weight-label">Defesas efetivas</h4></div>
      <div className="list-content"><div className="list-values">
        <p className="font-default-small color-text-lighter">CA do bloco: {effective.baseAc} · CA efetiva: {effective.ac}. Modificadores situacionais dependem do ataque.</p>
      </div></div>
    </div>}
    <ActorTraitListEntry {...common} label="Resistências" icon="fa-solid fa-shield-halved" traitClass="traits-resistances"
      pillClass="positive trait-resistance" entries={pills(defenses?.resistances)} />
    <ActorTraitListEntry {...common} label="Imunidades a dano" icon="fa-solid fa-shield" traitClass="traits-damage-immunities"
      pillClass="positive trait-damage-immunity" entries={pills(defenses?.immunities)} />
    <ActorTraitListEntry {...common} label="Imunidades a condições" icon="fa-solid fa-shield-virus" traitClass="traits-condition-immunities"
      pillClass="positive trait-condition-immunity" entries={pills(defenses?.conditionImmunities)} />
    <ActorTraitListEntry {...common} label="Vulnerabilidades" icon="fa-solid fa-heart-crack" traitClass="traits-vulnerabilities"
      pillClass="negative trait-vulnerability" entries={pills(defenses?.vulnerabilities)} />
    <ActorTraitListEntry {...common} label="Modificação de dano" icon="fa-solid fa-heart-circle-plus" traitClass="traits-damage-modification"
      pillClass="trait-damage-modification" entries={defenses?.damageReductions?.map(entry => ({
        label: entry.damageType, sign: '−', value: entry.amount, title: entry.source,
      })) ?? []} />
    <ActorTraitListEntry {...common} label="Idiomas" icon="fa-solid fa-comments" traitClass="traits-languages"
      pillClass="trait-language" entries={languages} />
    <ActorTraitListEntry {...common} label="Equipamento do bloco (referência)" icon="fa-solid fa-axe" traitClass="traits-gear"
      pillClass="trait-gear" entries={creature.gear?.map(entry => ({ label: entry.name,
        ...(entry.quantity !== undefined ? { sign: '×', value: entry.quantity } : {}),
      })) ?? []} />
    {defenses?.reminders && defenses.reminders.length > 0 && <div className="list-entry">
      <div className="list-label"><h4 className="font-weight-label">Observações de defesa</h4></div>
      <div className="list-content"><div className="list-values">
        <ul className="font-default-small color-text-lighter">{defenses.reminders.map((note, index) => <li key={index}>{note}</li>)}</ul>
      </div></div>
    </div>}
  </div>;
}
