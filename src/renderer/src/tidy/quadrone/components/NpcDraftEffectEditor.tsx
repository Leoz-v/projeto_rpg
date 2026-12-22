import { ConditionSchema, DamageTypeSchema, SenseSchema, type Creature } from 'rules-engine/schemas';
import { conditionLabel, damageLabel, senseLabel } from '../labels';
import { TooltipButton } from '../tooltips/TooltipButton';
import { NpcNumber, type NpcDraftChange } from './NpcDefinitionFields';
import { defaultNpcDraftEffect, npcDraftEffectRows, updateNpcDraftEffect, type NpcEffectCategory, type NpcDraftEffect } from './npc-trait-draft';

const addLabels: Record<NpcEffectCategory, string> = {
  senses: 'Adicionar sentido', resistance: 'Adicionar resistência', damageImmunity: 'Adicionar imunidade a dano',
  conditionImmunity: 'Adicionar imunidade a condição', vulnerability: 'Adicionar vulnerabilidade', damageModification: 'Adicionar redução de dano',
};

export function NpcDraftEffectEditor({ draft, category, change }: { draft: Creature; category: NpcEffectCategory; change: NpcDraftChange }) {
  const rows = npcDraftEffectRows(draft, category);
  const add = (absorption = false) => change({ ...draft, effects: [...(draft.effects ?? []), defaultNpcDraftEffect(category, absorption)] });
  return <div className="flexcol npc-draft-effect-editor">
    <p className="font-default-small color-text-lighter">Declarações do bloco. Efeitos vindos de traços e equipamentos não são alterados aqui.</p>
    {rows.map(({ effect, index }, rowIndex) => {
      const update = (next: NpcDraftEffect) => change(updateNpcDraftEffect(draft, index, next));
      return <section key={index} className="card npc-draft-effect flexcol">
        <div className="flexrow"><strong className="flex1">{effect.type === 'damage_absorption' ? 'Absorção' : effect.type === 'damage_reduction' ? 'Redução' : 'Declaração'} {rowIndex + 1}</strong>
          <TooltipButton type="button" className="button button-borderless button-icon-only" aria-label={'Remover declaração ' + (rowIndex + 1)} title="Remover declaração"
            onClick={() => change(updateNpcDraftEffect(draft, index))}><i className="fas fa-trash" aria-hidden="true" /></TooltipButton></div>
        {effect.type === 'grant_sense' ? <div className="npc-edit-fields">
          <label>Sentido<select aria-label={'Sentido ' + (rowIndex + 1)} value={effect.sense} onChange={event => {
            const sense = SenseSchema.parse(event.target.value);
            update({ ...effect, sense, magicalDarkness: sense === 'darkvision' ? effect.magicalDarkness : undefined });
          }}>{SenseSchema.options.map(sense => <option key={sense} value={sense}>{senseLabel(sense)}</option>)}</select></label>
          <label>Alcance (ft)<NpcNumber label={'Alcance do sentido ' + (rowIndex + 1)} min={5} step={5} value={effect.range} onChange={range => update({ ...effect, range: range ?? 0 })} /></label>
          <label>Somar alcance<input type="checkbox" checked={effect.extend ?? false} onChange={event => update({ ...effect, extend: event.target.checked ? true : undefined })}/></label>
          {effect.sense === 'darkvision' && <label>Escuridão mágica<input type="checkbox" checked={effect.magicalDarkness ?? false}
            onChange={event => update({ ...effect, magicalDarkness: event.target.checked ? true : undefined })} /></label>}
        </div> : effect.type === 'immunity' && effect.condition !== undefined && category === 'conditionImmunity' ? <label>Condição<select aria-label={'Condição ' + (rowIndex + 1)} value={effect.condition}
          onChange={event => update({ ...effect, condition: ConditionSchema.parse(event.target.value), damageType: undefined })}>
          {ConditionSchema.options.map(condition => <option key={condition} value={condition}>{conditionLabel(condition)}</option>)}</select></label>
          : (effect.type === 'resistance' || effect.type === 'vulnerability' || effect.type === 'immunity' || effect.type === 'damage_reduction' || effect.type === 'damage_absorption') && <div className="npc-edit-fields">
          <label>Tipo de dano<select aria-label={'Tipo de dano ' + (rowIndex + 1)} value={effect.damageType ?? ''}
            onChange={event => {
              const damageType = DamageTypeSchema.parse(event.target.value);
              if (effect.type === 'immunity') update({ ...effect, damageType, condition: undefined });
              else update({ ...effect, damageType });
            }}>{DamageTypeSchema.options.map(damageType => <option key={damageType} value={damageType}>{damageLabel(damageType)}</option>)}</select></label>
          {effect.type === 'damage_reduction' && <label>Redução<input aria-label={'Redução ' + (rowIndex + 1)} value={effect.amount}
            onChange={event => update({ ...effect, amount: event.target.value })}/></label>}
        </div>}
        {effect.when !== undefined && <p className="hint">Condicional; a condição existente é preservada. Edite-a em Efeitos avançados.</p>}
        <label>Observação<input aria-label={'Observação ' + (rowIndex + 1)} value={effect.note ?? ''} onChange={event => update({ ...effect, note: event.target.value || undefined })}/></label>
      </section>;
    })}
    <div className="flexrow">
      <button type="button" className="button button-secondary" onClick={() => add()}><i className="fas fa-plus" aria-hidden="true" /> {addLabels[category]}</button>
      {category === 'damageModification' && <button type="button" className="button button-secondary" onClick={() => add(true)}>Adicionar absorção</button>}
    </div>
  </div>;
}
