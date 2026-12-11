import { type SyntheticEvent, type KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react';
import { type ChatEntry, MAX_CHAT_HISTORY, type Role, type SessionState } from '../../../shared/protocol';
import { sendIntent } from '../store/table';
import { DiceTray } from './DiceTray';
import { parseChatInput } from './chat-command';
import { type RollPart, rollParts } from './roll-parts';
import { addToChatLog, type ChatLog, chatLogEntries, chatLogWithWindow, EMPTY_CHAT_LOG, firstChatIndex } from './chat-log';
import { FeatureUsedBody, StrikeFeatureActions } from './FeatureUses';
import { D20InspirationActions, InspirationRollBody, PendingAttackEntry, PendingInspirationEntry } from './Inspiration';
import { DawnBody, ItemChargesBody, ScrollCheckBody } from './ItemCharges';
import { ItemUsedBody } from './ItemUse';
import { RollReactionActions, RollReactionBody, type RollReactor, useRollReactors } from './RollReactions';
import { type AfterRollCaster, MetamagicActions, MetamagicRollBody, useAfterRollCasters } from './MetamagicAfterRoll';
import { MonsterActionBody, MonsterReactionActions, MonsterReactionBody, type MonsterReactionOption, useMonsterReactions } from './MonsterReactions';
import { PendingZeroHpEntry, ZeroHpBody } from './ZeroHp';
import { PendingSaveActions, AttackRollBody, D20RollBody, DamageAppliedBody, DamageReactionBody, DamageRollBody, MasteryDamageBody, SaveRollBody, TraitDamageBody } from './SheetRollEntries';
import { CONDITION_LABEL, DAMAGE_LABEL, TIMED_LABEL } from './sheet-labels';
import { DeathSaveBody, DeathStateBody } from './DeathSaves';
import { ConcentrationBody, ConcentrationSaveBody } from './Concentration';
import { HitDieBody, RestBody } from './Rest';
import { SpellSlotBody } from './SpellSlots';
import { ResourceBody } from './Resources';
import { SpellAppliedBody, SpellCastBody, SpellDamageBody, SpellEffectEndedBody } from './Casting';
import { SpellCounteredBody } from './Counterspell';
import { ShieldActions, SpellReactionBody } from './ShieldReaction';
import { SplitAction, SummonedBody, SummonEndedBody } from './Summons';
import { FormChangedBody } from './Forms';
import { ServicePaidBody } from './Services';
import { TrapTriggeredBody } from './Traps';
import { HazardAppliedBody } from './Hazards';
import { AfflictionBody } from './Afflictions';
import { TravelBody } from './Travel';
import { CraftingBody } from './Crafting';
import { MountBody } from './Mounts';
import { TrinketRolledBody } from './Trinkets';

/** Log da sessão (mensagens e rolagens) e campo de envio. */

const time = (at: number): string => new Date(at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

function Die({ part }: { part: RollPart }) {
  const { sides, value, negative } = part;
  const mark = sides === 20 && value === 20 ? ' crit' : sides === 20 && value === 1 ? ' fumble' : '';
  return (
    <span className={`die${mark}`} title={`d${sides}${negative ? ' (subtrai)' : ''}`}>
      {negative ? `−${value}` : value}
    </span>
  );
}

function RollResult({ formula, rolls, total }: { formula: string; rolls: { sides: number; value: number }[]; total: number }) {
  const { dice, modifier } = rollParts(formula, rolls);
  return (
    <p className="roll-result">
      {dice.map((part, i) => (
        <Die key={i} part={part} />
      ))}
      {modifier !== 0 && <span className="modifier">{modifier > 0 ? `+${modifier}` : `−${-modifier}`}</span>}
      <span className="total">= {total}</span>
    </p>
  );
}

/** Quem está olhando o chat: decide quem vê os botões das maestrias. */
export interface ChatViewer {
  playerId: string;
  role: Role;
}

interface EntryContext {
  /** Os personagens de quem olha com usos na rolagem dos outros (nota 0090), e as entradas recentes onde eles valem fora das propostas. */
  reactors: RollReactor[];
  /** As reações dos monstros que quem olha controla, por bloco (nota 0095). */
  monsters: ReadonlyMap<string, MonsterReactionOption[]>;
  /** Os personagens de quem olha com Empowered ou Seeking Spell (nota 0110). */
  casters: ReadonlyMap<string, AfterRollCaster>;
  recent: ReadonlySet<string>;
  state: SessionState;
  viewer: ChatViewer;
  /** Ataques cuja maestria já foi usada (alguma entrada tem `masteryOf` apontando para eles). */
  masteryUsed: ReadonlySet<string>;
}

function Entry({ entry, author, context }: { entry: ChatEntry; author: string; context: EntryContext }) {
  const { proposals } = context.state;
  const react = (part: 'roll' | 'damage', targetTokenId?: string) => (
    <>
      <RollReactionActions entry={entry} part={part} state={context.state} reactors={context.reactors} recent={context.recent.has(entry.id)} {...(targetTokenId !== undefined ? { targetTokenId } : {})} />
      {part === 'roll' && <MonsterReactionActions entry={entry} state={context.state} viewer={context.viewer} monsters={context.monsters} {...(targetTokenId !== undefined ? { targetTokenId } : {})} />}
    </>
  );
  const header = (
    <header>
      <strong>{author}</strong> <time>{time(entry.at)}</time>
    </header>
  );
  switch (entry.kind) {
    case 'message':
      return (
        <li className="entry message">
          {header}
          <p>{entry.text}</p>
        </li>
      );
    case 'roll':
      return (
        <li className={`entry roll${entry.visibility === 'gm' ? ' secret' : ''}`}>
          {header}
          <p>
            {entry.label && <span className="roll-label">{entry.label}: </span>}
            <code>{entry.formula}</code>
            {entry.visibility === 'gm' && <span className="tag">secreta</span>}
          </p>
          <RollResult formula={entry.formula} rolls={entry.rolls} total={entry.total} />
        </li>
      );
    case 'hidden_roll':
      if (entry.silent) return null;
      return (
        <li className="entry hidden">
          {header}
          <p>Fez uma rolagem secreta para o mestre.</p>
        </li>
      );
    case 'npc_d20_roll':
      return <D20RollBody entry={entry} header={header} />;
    case 'd20_roll':
      return (
        <>
          <D20RollBody entry={entry} header={header} />
          <D20InspirationActions entry={entry} state={context.state} viewer={context.viewer} />
          {react('roll')}
        </>
      );
    case 'inspiration_roll':
      return <InspirationRollBody entry={entry} header={header} />;
    case 'damage_roll':
      return (
        <>
          <DamageRollBody entry={entry} header={header} />
          {react('damage')}
        </>
      );
    case 'roll_reaction':
      return <RollReactionBody entry={entry} header={header} />;
    case 'metamagic_roll':
      return <MetamagicRollBody entry={entry} header={header} />;
    case 'monster_reaction':
      return <MonsterReactionBody entry={entry} header={header} />;
    case 'monster_action':
      return <MonsterActionBody entry={entry} header={header} />;
    case 'form_changed':
      return <FormChangedBody entry={entry} header={header} />;
    case 'summoned':
      return <SummonedBody entry={entry} header={header} />;
    case 'summon_ended':
      return <SummonEndedBody entry={entry} header={header} />;
    case 'trap_triggered':
      return <TrapTriggeredBody entry={entry} header={header} />;
    case 'hazard_applied':
      return <HazardAppliedBody entry={entry} header={header} />;
    case 'affliction':
      return <AfflictionBody entry={entry} header={header} />;
    case 'travel':
      return <TravelBody entry={entry} header={header} />;
    case 'mount':
      return <MountBody entry={entry} header={header} />;
    case 'crafting':
      return <CraftingBody entry={entry} header={header} />;
    case 'service_paid':
      return <ServicePaidBody entry={entry} header={header} />;
    case 'trinket_rolled':
      return <TrinketRolledBody entry={entry} header={header} />;
    case 'attack_roll':
      // O mestre recebe todas as propostas; o jogador, as das rolagens que ele vê (notas 0088 e 0090).
      return (
        <>
        <AttackRollBody
          entry={entry}
          header={header}
          pending={entry.damage !== undefined && entry.damage.proposalId in proposals}
          mastery={{
            used: context.masteryUsed.has(entry.id),
            canUse: context.viewer.role === 'gm' || entry.authorId === context.viewer.playerId,
            tokens: context.state.tokens,
            activeMapId: context.state.activeMapId,
          }}
        />
        <StrikeFeatureActions entry={entry} state={context.state} viewer={context.viewer} />
        <MetamagicActions entry={entry} state={context.state} casters={context.casters} />
        {/* O Shield de um personagem atingido (nota 0141). */}
        {context.recent.has(entry.id) && <ShieldActions entry={entry} state={context.state} viewer={context.viewer} />}
        {react('roll')}
        {react('damage')}
        </>
      );
    case 'mastery_damage':
      return (
        <>
          <MasteryDamageBody entry={entry} header={header} pending={entry.proposalId !== undefined && entry.proposalId in proposals} />
          {react('damage')}
        </>
      );
    case 'save_roll':
      return (
        <>
          <SaveRollBody entry={entry} header={header} viewer={context.viewer} state={context.state} react={(tokenId) => react('roll', tokenId)} />
          <MetamagicActions entry={entry} state={context.state} casters={context.casters} />
          {react('damage')}
        </>
      );
    case 'condition_changed': {
      const { change } = entry;
      const text =
        change.kind === 'added'
          ? `${entry.targetName} está ${CONDITION_LABEL[change.condition]}`
          : change.kind === 'removed'
            ? `${entry.targetName} não está mais ${CONDITION_LABEL[change.condition]}`
            : `${entry.targetName}: Exaustão ${change.from} → ${change.to}`;
      return (
        <li className="entry condition-event">
          {header}
          <p>{text}</p>
          {entry.notes.map((n, i) => (
            <p key={i} className="hint">
              {n}
            </p>
          ))}
        </li>
      );
    }
    case 'damage_applied':
      return (
        <>
          <DamageAppliedBody entry={entry} header={header} />
          <SplitAction entry={entry} state={context.state} viewer={context.viewer} />
        </>
      );
    case 'damage_reaction':
      return <DamageReactionBody entry={entry} header={header} />;
    case 'zero_hp':
      return <ZeroHpBody entry={entry} header={header} />;
    case 'initiative_roll':
      return (
        <li className="entry roll">
          {header}
          <p>
            <span className="roll-label">Iniciativa</span>
          </p>
          {entry.results.length === 0 && <p className="hint">Rolada pelo mestre.</p>}
          {entry.results.map((r) => {
            const kept = r.dice.indexOf(r.natural);
            return (
              <div key={r.tokenId}>
                <p className="roll-result">
                  <strong>{r.name}</strong>
                  {r.dice.map((value, i) => (
                    <span key={i} className={`die${i !== kept ? ' dropped' : ''}`}>
                      {value}
                    </span>
                  ))}
                  <span className="modifier">{r.modifier >= 0 ? `+${r.modifier}` : `−${-r.modifier}`}</span>
                  <span className="total">= {r.total}</span>
                </p>
                {r.notes.map((n, i) => (
                  <p key={i} className="hint">
                    {n}
                  </p>
                ))}
              </div>
            );
          })}
        </li>
      );
    case 'timed_effect': {
      const label = entry.effect === 'resistance' ? `Resistência a ${entry.damageType ? DAMAGE_LABEL[entry.damageType] : 'dano'}` : TIMED_LABEL[entry.effect];
      return (
        <li className="entry condition-event">
          <p>
            {entry.effect === 'resistance'
              ? entry.event === 'started'
                ? `${entry.targetName}: ${label} até o fim do turno`
                : `Fim da ${label} de ${entry.targetName}`
              : entry.event === 'started'
                ? `${label} de ${entry.sourceName} em ${entry.targetName}`
                : `Fim do ${label} de ${entry.sourceName} em ${entry.targetName}`}
          </p>
        </li>
      );
    }
    case 'spell_cast':
      return (
        <>
          <SpellCastBody entry={entry} header={header} state={context.state} viewer={context.viewer} />
          {/* O Counterspell da Protective Magic (nota 0138). */}
          {context.recent.has(entry.id) && <MonsterReactionActions entry={entry} state={context.state} viewer={context.viewer} monsters={context.monsters} />}
        </>
      );
    case 'spell_countered':
      return <SpellCounteredBody entry={entry} header={header} />;
    case 'spell_reaction':
      return <SpellReactionBody entry={entry} header={header} />;
    case 'trait_damage':
      return <TraitDamageBody entry={entry} header={header} proposals={proposals} />;
    case 'spell_damage':
      return (
        <>
          <SpellDamageBody entry={entry} header={header} proposals={proposals} />
          <MetamagicActions entry={entry} state={context.state} casters={context.casters} />
          {context.recent.has(entry.id) && <ShieldActions entry={entry} state={context.state} viewer={context.viewer} />}
          {react('damage')}
        </>
      );
    case 'feature_used':
      return <FeatureUsedBody entry={entry} header={header} />;
    case 'scroll_check':
      return <ScrollCheckBody entry={entry} header={header} />;
    case 'item_charges':
      return <ItemChargesBody entry={entry} header={header} />;
    case 'dawn':
      return <DawnBody entry={entry} header={header} />;
    case 'item_used':
      return <ItemUsedBody entry={entry} header={header} />;
    case 'spell_applied':
      return <SpellAppliedBody entry={entry} header={header} />;
    case 'spell_effect_ended':
      return <SpellEffectEndedBody entry={entry} header={header} />;
    case 'resource':
      return <ResourceBody entry={entry} header={header} />;
    case 'spell_slot':
      return <SpellSlotBody entry={entry} header={header} />;
    case 'rest':
      return <RestBody entry={entry} header={header} />;
    case 'hit_die':
      return <HitDieBody entry={entry} header={header} />;
    case 'concentration':
      return <ConcentrationBody entry={entry} header={header} />;
    case 'concentration_save':
      return (
        <>
          <ConcentrationSaveBody entry={entry} header={header} />
          {Object.values(context.state.pendingSaves)
            .filter((p) => p.entryId === entry.id)
            .map((p) => (
              <li key={p.id} className="entry">
                <PendingSaveActions pending={p} />
              </li>
            ))}
        </>
      );
    case 'death_save':
      return <DeathSaveBody entry={entry} header={header} />;
    case 'death_state':
      return <DeathStateBody entry={entry} header={header} />;
    case 'legendary_resistance':
      return (
        <li className="entry condition-event">
          {header}
          <p>
            {entry.name} {entry.used ? 'usa Resistência Lendária e passa em' : 'aceita a falha em'} {entry.label}
          </p>
        </li>
      );
    case 'recharge_roll':
      return (
        <li className="entry condition-event">
          {header}
          <p>
            {entry.name}: recarga de {entry.actionName}, 1d6 = {entry.roll} (precisa de {entry.min})
            <span className="hint"> {entry.roll >= entry.min ? 'recuperada' : 'continua gasta'}</span>
          </p>
        </li>
      );
    case 'turn_trigger': {
      const moment = { initiative: 'Iniciativa', turn_start: 'Início do turno', turn_end: 'Fim do turno' }[entry.on];
      return (
        <li className="entry turn-trigger">
          <p>
            <strong>
              {moment} de {entry.name}
            </strong>
          </p>
          <ul className="turn-trigger-items">
            {entry.items.map((item, i) => (
              <li key={i}>
                <span className="roll-label">{item.source}:</span> {item.healed !== undefined ? `recupera ${item.healed} PV` : item.text}
              </li>
            ))}
          </ul>
        </li>
      );
    }
    case 'combat_event':
      return (
        <li className="entry combat-event">
          <p>{entry.event === 'started' ? 'Combate iniciado: rodada 1' : entry.event === 'round' ? `Rodada ${entry.round}` : `Combate encerrado na rodada ${entry.round}`}</p>
        </li>
      );
    case 'ability_roll':
      return (
        <li className="entry roll">
          {header}
          <p>
            <span className="roll-label">Atributos de {entry.characterName}:</span> <code>4d6</code> × 6, descartando o menor
          </p>
          <ol className="ability-sets">
            {entry.sets.map((set, i) => (
              <li key={i} className="roll-result">
                {set.dice.map((value, d) => (
                  <span key={d} className={`die${d === set.dropped ? ' dropped' : ''}`} title={d === set.dropped ? 'descartado' : 'd6'}>
                    {value}
                  </span>
                ))}
                <span className="total">= {set.total}</span>
              </li>
            ))}
          </ol>
        </li>
      );
  }
}

export function Chat({ state, chatFrom, viewer, visible }: { visible: boolean; state: SessionState; chatFrom: number; viewer: ChatViewer }) {
  const [input, setInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLLIElement>(null);
  // Páginas antigas do chat carregadas sob demanda, por campanha; a janela vem do estado (nota 0047).
  const [saved, setSaved] = useState<{ campaignId: string; log: ChatLog }>({ campaignId: state.campaign.id, log: EMPTY_CHAT_LOG });
  const [loadingOlder, setLoadingOlder] = useState(false);
  const base = saved.campaignId === state.campaign.id ? saved.log : EMPTY_CHAT_LOG;
  const log = useMemo(() => chatLogWithWindow(base, chatFrom, state.chat), [base, chatFrom, state.chat]);
  const entries = useMemo(() => chatLogEntries(log), [log]);
  const first = firstChatIndex(log);
  const masteryUsed = useMemo(() => new Set(entries.flatMap((e) => ('masteryOf' in e && e.masteryOf !== undefined ? [e.masteryOf] : []))), [entries]);
  const reactors = useRollReactors(state, viewer);
  const monsters = useMonsterReactions(state, viewer);
  const casters = useAfterRollCasters(state, viewer);
  const recent = useMemo(() => new Set(entries.slice(-10).map((e) => e.id)), [entries]);
  const context: EntryContext = { state, viewer, masteryUsed, reactors, monsters, casters, recent };
  const lastId = state.chat.at(-1)?.id;

  useEffect(() => {
    if (visible) end.current?.scrollIntoView({ block: 'end' });
  }, [lastId, visible]);

  const loadOlder = async (): Promise<void> => {
    setLoadingOlder(true);
    const result = await window.vtt.chatHistory(first, MAX_CHAT_HISTORY);
    setLoadingOlder(false);
    if (!result.ok) {
      setError(result.error.message);
      return;
    }
    // Guarda a janela atual junto: ela pode sair da janela antes do próximo pedido.
    setSaved({ campaignId: state.campaign.id, log: addToChatLog(log, result.value.from, result.value.entries) });
  };

  const submit = async (event?: SyntheticEvent, quickRoll?: string): Promise<void> => {
    event?.preventDefault();
    if (busy) return;
    const command = parseChatInput(quickRoll ?? input);
    if (!command.ok) {
      setError(command.message);
      return;
    }
    setBusy(true);
    const refused = await sendIntent(command.intent);
    setBusy(false);
    setError(refused);
    if (!refused && !quickRoll) setInput((draft) => draft === input ? '' : draft);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void submit();
    }
  };

  return (
    <section className="chat" aria-label="Chat e rolagens">
      <h2><i className="fa-solid fa-comments" aria-hidden /> Chat e rolagens</h2>
      <ol className="log">
        {first > 0 && (
          <li className="chat-older">
            <button type="button" className="link" disabled={loadingOlder} onClick={() => void loadOlder()}>
              {loadingOlder ? 'Carregando…' : 'Carregar mensagens anteriores'}
            </button>
          </li>
        )}
        {entries.length === 0 && (
          <li className="chat-empty">
            <i className="fa-solid fa-feather-pointed" aria-hidden />
            <strong>Início da conversa</strong>
            <span>Envie uma mensagem ou role um dado.</span>
            <span><code>/r 2d6+3</code> para a mesa<br /><code>/gr 1d20</code> só para você e o mestre</span>
          </li>
        )}
        {entries.map((entry) => (
          <Entry key={entry.id} entry={entry} author={state.players[entry.authorId]?.displayName ?? 'Desconhecido'} context={context} />
        ))}
        {Object.values(state.pendingAttacks).map((p) => (
          <PendingAttackEntry key={p.id} pending={p} state={state} viewer={viewer} />
        ))}
        {Object.values(state.pendingInspirations).map((p) => (
          <PendingInspirationEntry key={p.id} pending={p} state={state} viewer={viewer} />
        ))}
        {Object.values(state.pendingZeroHp).map((p) => (
          <PendingZeroHpEntry key={p.id} pending={p} state={state} viewer={viewer} />
        ))}
        <li ref={end} aria-hidden />
      </ol>
      <DiceTray busy={busy} onRoll={(command) => void submit(undefined, command)} />
      <form className="composer" onSubmit={(e) => void submit(e)}>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <textarea
          value={input}
          onChange={(e) => {
            setInput(e.target.value);
            setError(null);
          }}
          onKeyDown={onKeyDown}
          placeholder="Mensagem ou /r 2d6+3"
          rows={2}
          aria-label="Mensagem"
        />
        <button type="submit" disabled={busy || !input.trim()} aria-label="Enviar" title="Enviar (Enter)">
          <i aria-hidden className="fa-solid fa-paper-plane" />
        </button>
      </form>
    </section>
  );
}
