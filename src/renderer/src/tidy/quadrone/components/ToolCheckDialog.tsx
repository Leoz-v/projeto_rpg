import { useEffect, useRef, useState } from 'react';
import type { Ability, DeclaredRollMode, Roller, Skill, TidyToolCheckStat } from '../host-api';
import { ABILITY_LABEL, SKILL_LABEL } from '../labels';

const abilities = Object.keys(ABILITY_LABEL) as Ability[];
const skills = Object.keys(SKILL_LABEL) as Skill[];

export function ToolCheckDialog({ tool, roller, onClose }: {
  tool: Pick<TidyToolCheckStat, "toolId" | "instanceId" | "name" | "ability" | "utilize">;
  roller: Pick<Roller, "roll" | "rollWithMode">;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [ability, setAbility] = useState<Ability>(tool.ability);
  const [skill, setSkill] = useState<Skill | ''>('');
  const [mode, setMode] = useState<DeclaredRollMode>('normal');
  useEffect(() => {
    const node = dialog.current;
    if (node && !node.open) node.showModal();
    return () => node?.close();
  }, []);

  return <dialog ref={dialog} className="tidy-skill-config" aria-label={'Teste de ' + tool.name} onCancel={event => { event.preventDefault(); event.stopPropagation(); onClose(); }}>
    <form className="stack" onSubmit={event => {
      event.preventDefault();
      const target = { kind: 'tool' as const, toolId: tool.toolId, ...(tool.instanceId === undefined ? {} : { instanceId: tool.instanceId }), ability, ...(skill ? { skill } : {}) };
      if (roller.rollWithMode) roller.rollWithMode(target, mode);
      else roller.roll(target);
      onClose();
    }}>
      <h3>{tool.name}</h3>
      <p className="hint">{tool.utilize}</p>
      <label>Atributo
        <select aria-label="Atributo" value={ability} onChange={event => setAbility(event.target.value as Ability)}>
          {abilities.map(key => <option key={key} value={key}>{ABILITY_LABEL[key].long}</option>)}
        </select>
      </label>
      <label>Perícia relevante
        <select aria-label="Perícia relevante" value={skill} onChange={event => setSkill(event.target.value as Skill | '')}>
          <option value="">Nenhuma</option>
          {skills.map(key => <option key={key} value={key}>{SKILL_LABEL[key]}</option>)}
        </select>
      </label>
      {roller.rollWithMode && <label>Modo de rolagem
        <select aria-label="Modo de rolagem" value={mode} onChange={event => setMode(event.target.value as DeclaredRollMode)}>
          <option value="normal">Normal</option>
          <option value="advantage">Vantagem</option>
          <option value="disadvantage">Desvantagem</option>
        </select>
      </label>}
      <p className="hint">O mestre determina a perícia relevante. O Host calcula os bônus e a Vantagem ou Desvantagem.</p>
      <div className="row">
        <button type="submit" className="button">Rolar</button>
        <button type="button" className="button" onClick={onClose}>Cancelar</button>
      </div>
    </form>
  </dialog>;
}
