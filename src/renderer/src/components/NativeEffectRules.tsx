import { conditions, faceEffects, MAX_EFFECT_RULES, needsValue, type Condition, type EffectRule, type FaceEffect } from '../dice/native/face-art';

export function NativeEffectRules({ sides, rules, onChange, preview }: {
  sides: number;
  rules: readonly EffectRule[];
  onChange: (rules: EffectRule[]) => void;
  preview: (effect: FaceEffect) => void;
}) {
  function replace(index: number, next: EffectRule) {
    onChange(rules.map((rule, i) => i === index ? next : rule));
  }
  function promote(index: number) {
    const next = [...rules];
    const [item] = next.splice(index, 1);
    if (item) next.splice(index - 1, 0, item);
    onChange(next);
  }
  return <div className="vtt-effect-rules">
    <strong>Regras de efeito</strong>
    {rules.map((rule, index) => <div className="vtt-rule-row" key={index} role="group" aria-label={'Regra ' + String(index + 1)}>
      <span>{index + 1}.</span>
      <select aria-label="Condição" value={rule.when} onChange={event => {
        const when = event.currentTarget.value as Condition;
        replace(index, { when, effect: rule.effect, value: needsValue(when) ? rule.value ?? sides : undefined });
      }}>{Object.entries(conditions).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
      {needsValue(rule.when) && <select aria-label="Resultado" value={rule.value} onChange={event => {
        replace(index, { ...rule, value: Number(event.currentTarget.value) });
      }}>{Array.from({ length: sides }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}</select>}
      <select aria-label="Efeito da regra" value={rule.effect} onChange={event => {
        replace(index, { ...rule, effect: event.currentTarget.value as FaceEffect });
      }}>{Object.entries(faceEffects).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
      <button type="button" onClick={() => { preview(rule.effect); }}>Prévia</button>
      {index > 0 && <button type="button" onClick={() => { promote(index); }}>Subir</button>}
      <button type="button" onClick={() => { onChange(rules.filter((_, i) => i !== index)); }}>Excluir</button>
    </div>)}
    {rules.length < MAX_EFFECT_RULES && <button type="button" onClick={() => {
      onChange([...rules, { when: rules.length ? 'minimum' : 'maximum', effect: 'sparkles' }]);
    }}>Adicionar regra</button>}
    {rules.length > 0 && <p className="hint">Vale a primeira regra que combinar com o resultado físico de 1 a {sides}. Efeitos da mesa e da face têm prioridade.</p>}
  </div>;
}
