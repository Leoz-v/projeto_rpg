import { canUseSheet } from '../../../shared/sheet-access';
import { useState } from 'react';
import { DiceStyleScopeSchema, SHARED_DIE_FINISHES, SharedDieFinishSchema, type ActorDiceStyles, type Intent, type SessionState } from '../../../shared/protocol';
import { sendIntent } from '../store/table';
import { StyleFields } from './DiceRoleStylesPanel';

type Setting = Extract<Intent, { kind: 'dice.actor_finish' | 'dice.actor_style' }>;
type StyleData = Extract<Setting, { kind: 'dice.actor_style' }>['data'];

function ActorStyleEditor({ target, label, styles, busy, publish }: {
  target: StyleData['target']; label: string; styles: ActorDiceStyles | undefined; busy: boolean; publish: (data: StyleData) => void;
}) {
  const [scope, setScope] = useState<StyleData['scope']>('global');
  const current = styles?.[scope];
  return <details>
    <summary>Editar estilo de {label}</summary>
    <label>Dado{' '}<select value={scope} disabled={busy} onChange={event => { setScope(DiceStyleScopeSchema.parse(event.currentTarget.value)); }}>
      {DiceStyleScopeSchema.options.map(id => <option key={id} value={id}>{id === 'global' ? 'Conjunto inteiro' : id}</option>)}
    </select></label>
    <StyleFields key={scope + ':' + JSON.stringify(current)} saved={current} isGm busy={busy}
      submitLabel="Salvar estilo do ator" publish={style => { publish({ target, scope, style }); }} />
  </details>;
}

export function ActorDicePanel({ state, playerId, isGm }: { state: SessionState; playerId: string; isGm: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const characters = Object.values(state.characters).filter(c => isGm || canUseSheet(c, playerId)).map(c => ({
    id: c.id, label: c.name + ' (personagem)', finish: c.diceFinish, styles: c.diceStyles, target: { characterId: c.id },
  }));
  const npcs = Object.values(state.tokens).filter(t => t.mapId === state.activeMapId && t.characterId === null
    && t.monsterId !== null && (isGm || t.ownerIds.includes(playerId))).map(t => ({
    id: t.id, label: t.name + ' (NPC)', finish: t.diceFinish, styles: t.diceStyles, target: { tokenId: t.id },
  }));
  const actors = [...characters, ...npcs];

  function save(intent: Setting): void {
    setBusy(true);
    setError(null);
    void sendIntent(intent)
      .then(setError, () => { setError('Não foi possível atualizar a aparência dos dados.'); })
      .finally(() => { setBusy(false); });
  }

  return <section className="vtt-dsn-shared" aria-label="Dados por personagem">
    <p className="hint">Personalize o conjunto inteiro ou cada dado. Campos vazios herdam o estilo anterior. Os estilos da mesa têm prioridade.</p>
    {actors.length === 0 && <p className="hint">Nenhum personagem ou NPC sob seu controle neste mapa.</p>}
    <ul>{actors.map(actor => <li key={actor.id}>
      <label>{actor.label}{' '}
        <select disabled={busy} value={actor.finish ?? ''} onChange={event => {
          const value = event.target.value;
          save({ kind: 'dice.actor_finish', data: { target: actor.target, finish: value === '' ? null : SharedDieFinishSchema.parse(value) } });
        }}>
          <option value="">Sem acabamento próprio</option>
          {SharedDieFinishSchema.options.map(id => <option key={id} value={id}>{SHARED_DIE_FINISHES[id].label}</option>)}
        </select>
      </label>
      <ActorStyleEditor target={actor.target} label={actor.label} styles={actor.styles} busy={busy}
        publish={data => { save({ kind: 'dice.actor_style', data }); }} />
    </li>)}</ul>
    {error && <p role="alert">{error}</p>}
  </section>;
}
