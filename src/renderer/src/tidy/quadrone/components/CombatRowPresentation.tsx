import { TooltipButton } from '../tooltips/TooltipButton';
import { TidyTooltip } from '../tooltips/TooltipPortal';
import { damageLabel, signed } from '../labels';
import { spellCastingDisplay, spellCastingTiming } from '../../../spell-casting-fields';
import type { WeaponAttack } from '../host-api';

export const CASTING_TIMES = {
  action: { label: 'Ação', abbr: 'A' },
  bonus: { label: 'Ação bônus', abbr: 'AB' },
  reaction: { label: 'Reação', abbr: 'R' },
} as const;

/** Like native ItemTimeColumn, show the type in the column without losing the trigger. */
export function SpellCastingTimeCell({ time, compact = false }: { time?: string; compact?: boolean }) {
  const text = time?.trim();
  if (!text || text === '—') return <span className="color-text-disabled">—</span>;
  const { activation: type, conditionSuffix } = spellCastingTiming(text);
  if (type === 'other') { const display=spellCastingDisplay('castingTime',text)??text; return <TidyTooltip content={text} renderTrigger={trigger => <span {...trigger} className="overflow-wrap-anywhere" tabIndex={0} aria-label={display}>{display}</span>} />; }
  const { label, abbr } = CASTING_TIMES[type];
  const full = label + conditionSuffix;
  return <TidyTooltip content={full} renderTrigger={trigger => <span {...trigger} className="overflow-wrap-anywhere" tabIndex={0} aria-label={full}>{compact ? abbr : label}</span>} />;
}

const COMPONENT_NAMES = { V: 'Verbal', S: 'Somático', M: 'Material' } as const;
type ComponentCode = keyof typeof COMPONENT_NAMES;
export function SpellComponentsCell({ value, concentration, ritual, materials }: {
  value: string; concentration?: boolean; ritual?: boolean; materials?: string;
}) {
  const text = value.trim();
  const canonical = /^(?:[VSM]+|[VSM](?:\s*,\s*[VSM])+)$/i.test(text);
  const tokens = canonical ? [...new Set(text.toUpperCase().replace(/[\s,]/g, '').split('').filter(
    (token): token is ComponentCode => Object.hasOwn(COMPONENT_NAMES, token),
  ))] : [];
  if (!text && !concentration && !ritual) return <span className="color-text-disabled">—</span>;
  const component = (code: string, label: string, special = false) => <TidyTooltip key={code} content={label}
    renderTrigger={trigger => <li {...trigger} className={"spell-component" + (special ? " spell-component-special" : "")} tabIndex={0} aria-label={label}>{code}</li>} />;
  return <ul className="unlist spell-components">
    {tokens.map(token => component(token, token === "M" && materials?.trim() ? COMPONENT_NAMES[token] + ": " + materials.trim() : COMPONENT_NAMES[token]))}
    {!canonical && text && <li>{text}</li>}
    {concentration && component("C", "Concentração", true)}
    {ritual && component("R", "Ritual", true)}
  </ul>;
}

export function attackDamageParts(attack: WeaponAttack) {
  const bonus = attack.damage.bonus.total;
  return [
    { formula: attack.damage.dice + (bonus ? signed(bonus) : ''), type: damageLabel(attack.damage.type).toLocaleLowerCase('pt-BR') },
    ...attack.extraDamage.map(part => ({ formula: part.dice, type: damageLabel(part.type).toLocaleLowerCase('pt-BR') })),
  ];
}

/** Keep damage rows short as native ItemDamageFormulasColumn does. The separate
 * expand control reveals the entire profile without triggering a roll. */
export function AttackDamageCell({ parts, onInspect, onExpand }: {
  parts: ReturnType<typeof attackDamageParts>;
  onInspect: () => void;
  onExpand: () => void;
}) {
  const hidden = parts.length - 2;
  return <div className="flexcol">
    {parts.slice(0, 2).map(({ formula, type }, index) => {
      const label = (index ? '+' : '') + formula + ' ' + type;
      return <div className="flexrow damage-formula-container" key={index}>
        {index === 0
          ? <TooltipButton type="button" className="unbutton flexshrink damage-formula truncate" title={label} onClick={onInspect}>{label}</TooltipButton>
          : <span className="flexshrink damage-formula truncate" title={label}>{label}</span>}
        {index === 1 && hidden > 0 && <TooltipButton type="button" className="button remaining-damages-count"
          title="Ver todos os danos" aria-label={`Ver todos os danos: +${hidden}`} onClick={onExpand}>+{hidden}</TooltipButton>}
      </div>;
    })}
  </div>;
}
