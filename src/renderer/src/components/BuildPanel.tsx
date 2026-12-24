import { EquipmentGrantPanel, equipmentGrantSummary } from './EquipmentGrantPanel';
import { confirmThen } from '../store/confirm';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { TidyItemSheet, TidySettingsScope, type TidyItemSheetData } from '../tidy';
import type { DerivedSheet, PendingChoice } from 'rules-engine';
import { type Ability, ABILITIES, CUSTOM_BACKGROUND_ID, type Selection, type Skill, SKILLS } from 'rules-engine/schemas';
import type { CharacterSheetView, CreationOptions, ProgressionSource } from '../../../shared/ipc';
import type { SessionCharacter } from '../../../shared/protocol';
import { sendIntent } from '../store/table';
import { type AbilityIncreases, type CustomBackground, addClassLevel, addSelection, removeLastLevel, removeSelection, setBackground, setFirstClass, setSpecies } from './build-steps';
import { ABILITY_LABEL, humanizeId, nameOf, SIZE_LABEL, SKILL_LABEL } from './sheet-labels';
import { bindProgressionChoices } from './progression-choices';
import { knownSpellSelection, settingsChoiceVisible, type CharacterSettingsMode } from './tidy-settings-choices';

/**
 * Construção do personagem: origem (espécie, antecedente, classe inicial) e as
 * escolhas pendentes que o motor lista, com os candidatos que ele já filtrou.
 * Cada mudança manda a lista de passos inteira ao Host (`character.update`).
 */

type Steps = SessionCharacter['steps'];
// The settings and Features renderers share the same in-flight guard.
const pendingBuilds = new Set<string>();

let optionsRequest: Promise<CreationOptions | string> | undefined;

/** Espécies, antecedentes e classes: pedidos uma vez ao processo main. */
function useCreationOptions(): CreationOptions | string | undefined {
  const [options, setOptions] = useState<CreationOptions | string>();
  useEffect(() => {
    let alive = true;
    optionsRequest ??= window.vtt.creationOptions().then((r) => (r.ok ? r.value : r.error.message));
    void optionsRequest.then((value) => {
      if (alive) setOptions(value);
    });
    return () => {
      alive = false;
    };
  }, []);
  return options;
}

const isSkill = (id: string): id is (typeof SKILLS)[number] => (SKILLS as readonly string[]).includes(id);
const isAbility = (id: string): id is Ability => id in ABILITY_LABEL;

/** Nome de qualquer id que aparece numa escolha: perícia, atributo ou entrada do compêndio. */
function labelOf(id: string, names: Readonly<Record<string, string>>): string {
  if (isSkill(id)) return SKILL_LABEL[id];
  if (isAbility(id)) return ABILITY_LABEL[id].long;
  return nameOf(id, names);
}

const FEAT_CATEGORY: Record<string, string> = { origin: 'Talento de Origem', general: 'Talento', fighting_style: 'Estilo de Luta', epic_boon: 'Dádiva Épica' };
const PROFICIENCY_CATEGORY: Record<string, string> = { skill: 'perícia', tool: 'ferramenta', language: 'idioma' };

function choiceTitle(choice: PendingChoice): string {
  const { options } = choice;
  switch (options.pick) {
    case 'proficiency':
      return `Proficiência (${options.categories.map((c) => PROFICIENCY_CATEGORY[c] ?? c).join(' ou ')})`;
    case 'skill_expertise':
      return 'Especialização';
    case 'ability':
      return 'Atributo';
    case 'ability_score':
      return 'Aumento de atributo';
    case 'feat':
      return options.categories.map((c) => FEAT_CATEGORY[c] ?? c).join(' ou ');
    case 'weapon_mastery':
      return 'Maestria em armas';
    case 'subclass':
      return 'Subclasse';
    case 'spell':
      return options.maxLevel === 0 ? 'Truques' : options.minLevel === options.maxLevel ? `Magias de nível ${options.maxLevel}` : `Magias (até o nível ${options.maxLevel})`;
    case 'known_spell':
      return options.maxLevel === 0 ? 'Truque conhecido' : 'Magia conhecida';
    case 'option':
      return humanizeId(choice.choiceId);
    case 'beast_form':
      return 'Formas de Fera (Wild Shape)';
  }
}

function candidateName(choice: PendingChoice, id: string, names: Readonly<Record<string, string>>): string {
  if (choice.options.pick === 'option') return choice.options.options.find((o) => o.id === id)?.name ?? humanizeId(id);
  return labelOf(id, names);
}

function candidateDetail(choice: PendingChoice, id: string, details: Readonly<Record<string, string>>, names: Readonly<Record<string, string>>): string | undefined {
  if (choice.options.pick !== 'option') return details[id];
  const option = choice.options.options.find((o) => o.id === id);
  if (!option) return undefined;
  const features = option.grants.flatMap((g) => (g.kind === 'feature' ? [`${g.feature.name}: ${g.feature.description}`] : []));
  const equipment = option.grants.flatMap(grant => grant.kind === 'equipment' ? [grant.name + ': ' + equipmentGrantSummary(grant,names)] : []);
  const text = [option.description, ...features, ...equipment].filter(Boolean).join('\n\n');
  return text === '' ? undefined : text;
}

/** Escolha pendente: o jogador marca `count` candidatos e confirma. */
function ChoicePicker({
  choice,
  view,
  onConfirm,
  onDetail,
  busy,
}: {
  choice: PendingChoice;
  view: CharacterSheetView;
  onConfirm: (picks: string[]) => void;
  onDetail: (title: string, text: string) => void;
  busy: boolean;
}) {
  const [picks, setPicks] = useState<string[]>([]);
  const [filter, setFilter] = useState('');
  const name = (id: string): string => candidateName(choice, id, view.names);
  const shown = choice.candidates.filter((id) => filter === '' || name(id).toLowerCase().includes(filter.toLowerCase()));
  const countOf = (id: string): number => picks.filter((p) => p === id).length;

  const toggle = (id: string): void => {
    if (choice.count === 1) setPicks([id]);
    else if (picks.includes(id)) setPicks(picks.filter((p) => p !== id));
    else if (picks.length < choice.count) setPicks([...picks, id]);
  };

  return (
    <li className="choice">
      <header>
        <strong>{choiceTitle(choice)}</strong> <small className="hint">· {choice.source.name}</small>
        <span className="choice-count">
          {picks.length} de {choice.count}
        </span>
      </header>
      {choice.candidates.length === 0 ? (
        <p className="hint">Nenhuma opção disponível agora. Confira as pendências acima ou fale com o mestre.</p>
      ) : (
        <>
          {choice.candidates.length > 12 && (
            <input
              type="search"
              placeholder="Filtrar…"
              aria-label="Filtrar opções"
              value={filter}
              onChange={(e) => {
                setFilter(e.target.value);
              }}
            />
          )}
          <ul className="candidates">
            {shown.map((id) => {
              const detail = candidateDetail(choice, id, view.details, view.names);
              const count = countOf(id);
              return (
                <li key={id} className={count > 0 ? 'picked' : ''}>
                  {choice.repeatable ? (
                    <span className="stepper inline">
                      <button
                        type="button"
                        className="secondary"
                        aria-label={`Tirar ${name(id)}`}
                        disabled={count === 0}
                        onClick={() => {
                          const i = picks.indexOf(id);
                          setPicks(picks.filter((_, j) => j !== i));
                        }}
                      >
                        −
                      </button>
                      <output>{count}</output>
                      <button
                        type="button"
                        className="secondary"
                        aria-label={`Escolher ${name(id)}`}
                        disabled={picks.length >= choice.count}
                        onClick={() => {
                          setPicks([...picks, id]);
                        }}
                      >
                        +
                      </button>
                      <span>{name(id)}</span>
                    </span>
                  ) : (
                    <label className="check">
                      <input
                        type={choice.count === 1 ? 'radio' : 'checkbox'}
                        name={`${choice.stepIndex}:${choice.source.id}:${choice.choiceId}`}
                        checked={count > 0}
                        disabled={count === 0 && choice.count > 1 && picks.length >= choice.count}
                        onChange={() => {
                          toggle(id);
                        }}
                      />
                      {name(id)}
                    </label>
                  )}
                  {detail && (
                    <button
                      type="button"
                      className="link"
                      onClick={() => {
                        onDetail(name(id), detail);
                      }}
                    >
                      detalhes
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}
      <div className="row editor-actions">
        <button
          type="button"
          disabled={busy || picks.length !== choice.count}
          onClick={() => {
            onConfirm(picks);
          }}
        >
          Confirmar
        </button>
      </div>
    </li>
  );
}

/** Aumentos do antecedente: +2/+1 em dois dos três atributos ou +1 em cada um. */
function BackgroundIncreases({ abilities, value, onChange }: { abilities: [Ability, Ability, Ability]; value: AbilityIncreases; onChange: (v: AbilityIncreases) => void }) {
  const entries = Object.entries(value) as [Ability, number][];
  const spread = entries.length === 3;
  const plusTwo = entries.find(([, n]) => n === 2)?.[0] ?? abilities[0];
  const plusOne = entries.find(([, n]) => n === 1)?.[0] ?? abilities[1];
  const evenly: AbilityIncreases = { [abilities[0]]: 1, [abilities[1]]: 1, [abilities[2]]: 1 };
  const split = (two: Ability, one: Ability): AbilityIncreases => ({ [two]: 2, [one]: 1 });
  const other = (a: Ability): Ability => abilities.find((x) => x !== a) ?? a;
  const select = (label: string, value: Ability, onPick: (a: Ability) => void) => (
    <label>
      {label}
      <select
        value={value}
        onChange={(e) => {
          const picked = abilities.find((a) => a === e.target.value);
          if (picked) onPick(picked);
        }}
      >
        {abilities.map((a) => (
          <option key={a} value={a}>
            {ABILITY_LABEL[a].long}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <div className="increases">
      <div className="method-tabs">
        <button
          type="button"
          className={`pill${spread ? ' active' : ''}`}
          onClick={() => {
            onChange(evenly);
          }}
        >
          +1 / +1 / +1
        </button>
        <button
          type="button"
          className={`pill${spread ? '' : ' active'}`}
          onClick={() => {
            onChange(split(abilities[0], abilities[1]));
          }}
        >
          +2 / +1
        </button>
      </div>
      {!spread && (
        <div className="row">
          {select('+2 em', plusTwo, (two) => {
            onChange(split(two, two === plusOne ? other(two) : plusOne));
          })}
          {select('+1 em', plusOne, (one) => {
            onChange(split(one === plusTwo ? other(one) : plusTwo, one));
          })}
        </div>
      )}
    </div>
  );
}

/**
 * Antecedente próprio (SRD 5.2.1, "Creating a Background"; nota 0131): o
 * nome, três atributos, um talento de Origem, duas perícias e uma
 * ferramenta. O motor confere; o equipamento de 50 PO entra pelo inventário.
 */
function CustomBackgroundForm({ value, options, busy, onChange }: { value: CustomBackground; options: CreationOptions; busy: boolean; onChange: (next: CustomBackground) => void }) {
  const [name, setName] = useState(value.name);
  const [seen, setSeen] = useState(value.name);
  if (seen !== value.name) {
    setSeen(value.name);
    setName(value.name);
  }
  const ability = (i: 0 | 1 | 2) => (
    <select
      aria-label={`Atributo ${i + 1}`}
      value={value.abilityOptions[i]}
      disabled={busy}
      onChange={(e) => {
        const picked = ABILITIES.find((a) => a === e.target.value);
        if (!picked) return;
        const next: [Ability, Ability, Ability] = [...value.abilityOptions];
        // Trocar por um que já está na lista troca os dois de lugar: os três ficam diferentes.
        const other = next.indexOf(picked);
        if (other >= 0) next[other] = next[i];
        next[i] = picked;
        onChange({ ...value, abilityOptions: next });
      }}
    >
      {ABILITIES.map((a) => (
        <option key={a} value={a}>
          {ABILITY_LABEL[a].long}
        </option>
      ))}
    </select>
  );
  const skill = (i: 0 | 1) => (
    <select
      aria-label={`Perícia ${i + 1}`}
      value={value.skills[i]}
      disabled={busy}
      onChange={(e) => {
        const picked = SKILLS.find((s) => s === e.target.value);
        if (!picked) return;
        const next: [Skill, Skill] = [...value.skills];
        if (next[1 - i] === picked) next[1 - i] = next[i];
        next[i] = picked;
        onChange({ ...value, skills: next });
      }}
    >
      {SKILLS.map((s) => (
        <option key={s} value={s}>
          {SKILL_LABEL[s]}
        </option>
      ))}
    </select>
  );
  return (
    <fieldset className="stack" disabled={busy}>
      <legend>Antecedente próprio</legend>
      <label>
        Nome
        <input
          value={name}
          maxLength={100}
          onChange={(e) => {
            setName(e.target.value);
          }}
          onBlur={() => {
            const trimmed = name.trim();
            if (trimmed !== '' && trimmed !== value.name) onChange({ ...value, name: trimmed });
            else setName(value.name);
          }}
        />
      </label>
      <div className="row">
        <span>Atributos</span>
        {ability(0)}
        {ability(1)}
        {ability(2)}
      </div>
      <label>
        Talento de Origem
        <select
          value={value.featId}
          onChange={(e) => {
            onChange({ ...value, featId: e.target.value });
          }}
        >
          {options.originFeats.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
            </option>
          ))}
        </select>
      </label>
      <div className="row">
        <span>Perícias</span>
        {skill(0)}
        {skill(1)}
      </div>
      <label>
        Ferramenta
        <select
          value={value.toolId}
          onChange={(e) => {
            onChange({ ...value, toolId: e.target.value });
          }}
        >
          {options.tools.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </label>
      <p className="hint">O equipamento (até 50 PO, sem armas marciais nem armadura) entra pelo inventário.</p>
    </fieldset>
  );
}

function Origin({ record, options, apply, busy }: { record: SessionCharacter; options: CreationOptions; apply: (steps: Steps) => void; busy: boolean }) {
  const species = record.steps.find((s) => s.kind === 'species');
  const background = record.steps.find((s) => s.kind === 'background');
  const classLevels = record.steps.filter((s) => s.kind === 'class_level');
  const firstClass = classLevels[0];
  const speciesInfo = options.species.find((s) => s.id === species?.speciesId);
  const custom = background?.custom;
  const backgroundInfo = custom
    ? { id: CUSTOM_BACKGROUND_ID, name: custom.name, abilityOptions: custom.abilityOptions, traits: [`Talento: ${options.originFeats.find((f) => f.id === custom.featId)?.name ?? custom.featId}`] }
    : options.backgrounds.find((b) => b.id === background?.backgroundId);
  const classInfo = options.classes.find((c) => c.id === firstClass?.classId);

  /** Trocar a fonte apaga as escolhas feitas dentro dela: confirma antes. */
  const replacing = (selections: readonly Selection[] | undefined, run: () => void): void => {
    if (!selections || selections.length === 0) run();
    else confirmThen({ title: 'Trocar esta opção?', detail: 'As escolhas feitas dentro da atual serão perdidas.', action: 'Trocar', danger: true }, run);
  };

  return (
    <div className="origin">
      <label>
        Espécie
        <select
          value={species?.speciesId ?? ''}
          disabled={busy}
          onChange={(e) => {
            const next = options.species.find((s) => s.id === e.target.value);
            if (next) replacing(species?.selections, () => { apply(setSpecies(record.steps, next.id, next.sizes.length === 1 ? undefined : next.sizes[0])); });
          }}
        >
          <option value="" disabled>
            Escolha…
          </option>
          {options.species.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </label>
      {speciesInfo && species && speciesInfo.sizes.length > 1 && (
        <label>
          Tamanho
          <select
            value={species.size ?? ''}
            disabled={busy}
            onChange={(e) => {
              const size = speciesInfo.sizes.find((s) => s === e.target.value);
              if (size) apply(setSpecies(record.steps, speciesInfo.id, size));
            }}
          >
            {speciesInfo.sizes.map((s) => (
              <option key={s} value={s}>
                {SIZE_LABEL[s]}
              </option>
            ))}
          </select>
        </label>
      )}
      {speciesInfo && <p className="hint traits">{[`Deslocamento ${speciesInfo.speed} ft`, ...speciesInfo.traits].join(' · ')}</p>}

      <label>
        Antecedente
        <select
          value={background?.backgroundId ?? ''}
          disabled={busy}
          onChange={(e) => {
            if (e.target.value === CUSTOM_BACKGROUND_ID) {
              const first: CustomBackground = { name: 'Antecedente próprio', abilityOptions: ['str', 'dex', 'con'], featId: options.originFeats[0]?.id ?? '', skills: ['athletics', 'perception'], toolId: options.tools[0]?.id ?? '' };
              apply(setBackground(record.steps, CUSTOM_BACKGROUND_ID, { str: 1, dex: 1, con: 1 }, first));
              return;
            }
            const next = options.backgrounds.find((b) => b.id === e.target.value);
            if (next) replacing(background?.selections, () => { apply(setBackground(record.steps, next.id, { [next.abilityOptions[0]]: 1, [next.abilityOptions[1]]: 1, [next.abilityOptions[2]]: 1 })); });
          }}
        >
          <option value="" disabled>
            Escolha…
          </option>
          {options.backgrounds.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
          <option value={CUSTOM_BACKGROUND_ID}>Antecedente próprio…</option>
        </select>
      </label>
      {custom && (
        <CustomBackgroundForm
          value={custom}
          options={options}
          busy={busy}
          onChange={(next) => {
            const sameAbilities = next.abilityOptions.every((a, i) => a === custom.abilityOptions[i]);
            const increases = sameAbilities ? background.abilityIncreases : { [next.abilityOptions[0]]: 1, [next.abilityOptions[1]]: 1, [next.abilityOptions[2]]: 1 };
            apply(setBackground(record.steps, CUSTOM_BACKGROUND_ID, increases, next));
          }}
        />
      )}
      {backgroundInfo && background && (
        <>
          <p className="hint traits">
            Atributos: {backgroundInfo.abilityOptions.map((a) => ABILITY_LABEL[a].short).join(', ')}
            {backgroundInfo.traits.length > 0 && ` · ${backgroundInfo.traits.join(' · ')}`}
          </p>
          <BackgroundIncreases
            abilities={backgroundInfo.abilityOptions}
            value={background.abilityIncreases}
            onChange={(v) => {
              apply(setBackground(record.steps, backgroundInfo.id, v, custom));
            }}
          />
        </>
      )}

      <label>
        Classe
        <select
          value={firstClass?.classId ?? ''}
          disabled={busy || classLevels.length > 1}
          onChange={(e) => {
            const next = e.target.value;
            replacing(firstClass?.selections, () => { apply(setFirstClass(record.steps, next)); });
          }}
        >
          <option value="" disabled>
            Escolha…
          </option>
          {options.classes.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      {classLevels.length > 1 && <p className="hint traits">A classe inicial só muda no nível 1. Para trocar, desfaça os níveis seguintes.</p>}
      {classInfo && (
        <p className="hint traits">
          {[`d${classInfo.hitDie} de vida`, `principal: ${classInfo.primaryAbilities.map((a) => ABILITY_LABEL[a].short).join('/')}`, ...classInfo.traits].join(' · ')}
        </p>
      )}
    </div>
  );
}

/**
 * Subir de nível: escolher a classe do próximo nível (a mesma ou multiclasse,
 * com os requisitos que o motor confere) e depois resolver as escolhas dele.
 * Só com a ficha completa: um nível não fica para trás com escolhas pendentes.
 */
function LevelUp({ record, sheet, options, apply, busy }: { record: SessionCharacter; sheet: DerivedSheet; options: CreationOptions; apply: (steps: Steps) => void; busy: boolean }) {
  const [open, setOpen] = useState(false);
  const [classId, setClassId] = useState<string | null>(null);
  if (sheet.level === 0) return null;
  const name = (id: string): string => options.classes.find((c) => c.id === id)?.name ?? humanizeId(id);
  const current = sheet.levelUp.filter((o) => !o.multiclass);
  const others = sheet.levelUp.filter((o) => o.multiclass);
  const canUndo = record.steps.at(-1)?.kind === 'class_level' && sheet.level > 1;
  const blocked = !sheet.complete ? 'Resolva as escolhas pendentes deste nível antes de subir.' : sheet.levelUp.length === 0 ? 'Nível máximo.' : null;

  const option = (o: (typeof sheet.levelUp)[number]) => (
    <li key={o.classId} className={classId === o.classId ? 'picked' : ''}>
      <label className="check">
        <input
          type="radio"
          name="level-up-class"
          checked={classId === o.classId}
          disabled={o.problems.length > 0}
          onChange={() => {
            setClassId(o.classId);
          }}
        />
        {name(o.classId)}
        {!o.multiclass && <small className="hint">nível {(sheet.classes.find((c) => c.classId === o.classId)?.level ?? 0) + 1}</small>}
      </label>
      {o.problems.length > 0 && <small className="hint">{o.problems.join(' ')}</small>}
    </li>
  );

  return (
    <div className="level-up">
      <div className="row">
        <strong>Nível {sheet.level}</strong>
        <span className="hint">{sheet.classes.map((c) => `${name(c.classId)} ${c.level}`).join(' / ')}</span>
        <span className="spacer" />
        {canUndo && (
          <button
            type="button"
            className="link danger"
            disabled={busy}
            onClick={() => {
              confirmThen({ title: `Desfazer o nível ${sheet.level}?`, detail: 'As escolhas feitas nele serão perdidas.', action: 'Desfazer nível', danger: true }, () => { apply(removeLastLevel(record.steps)); });
            }}
          >
            desfazer nível {sheet.level}
          </button>
        )}
        {!open && (
          <button
            type="button"
            disabled={busy || blocked !== null}
            title={blocked ?? undefined}
            onClick={() => {
              setOpen(true);
              setClassId(current[0]?.classId ?? null);
            }}
          >
            Subir para o nível {sheet.level + 1}
          </button>
        )}
      </div>
      {blocked && !sheet.complete && <p className="hint">{blocked}</p>}
      {open && (
        <div className="level-up-picker">
          <h4>Classe do nível {sheet.level + 1}</h4>
          <ul className="candidates">{current.map(option)}</ul>
          <h4>Multiclasse</h4>
          <ul className="candidates">{others.map(option)}</ul>
          <div className="row editor-actions">
            <button
              type="button"
              className="secondary"
              onClick={() => {
                setOpen(false);
              }}
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={busy || classId === null}
              onClick={() => {
                if (classId === null) return;
                setOpen(false);
                apply(addClassLevel(record.steps, classId));
              }}
            >
              Subir de nível
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Escolhas já feitas, com a opção de desfazer. */
function MadeChoices({ record, names, apply, busy, spellIds, confirmUndo = false }: { record: SessionCharacter; names: Readonly<Record<string, string>>; apply: (steps: Steps) => void; busy: boolean; spellIds?: ReadonlySet<string>; confirmUndo?: boolean }) {
  const made = record.steps.flatMap((step, stepIndex) => step.selections.map((sel, index) => ({ sel, stepIndex, index })))
    .filter(({sel}) => spellIds === undefined || knownSpellSelection(sel.picks, spellIds));
  if (made.length === 0) return null;
  return (
    <details className="made-choices">
      <summary>Escolhas feitas ({made.length})</summary>
      <ul>
        {made.map(({ sel, stepIndex, index }) => (
          <li key={`${stepIndex}:${index}`}>
            <span>
              <small className="hint">{sel.source.kind === 'creation' ? 'Criação' : nameOf(sel.source.id, names)} · {humanizeId(sel.choiceId)}:</small>{' '}
              {sel.picks.map((p) => labelOf(p, names)).join(', ')}
            </span>
            <button
              type="button"
              className="link danger"
              disabled={busy}
              onClick={() => {
                const undo = () => { apply(removeSelection(record.steps, stepIndex, index)); };
                if (confirmUndo) confirmThen({ title: 'Desfazer esta escolha?', detail: 'Escolhas dependentes podem precisar ser refeitas.', action: 'Desfazer', danger: true }, undo);
                else undo();
              }}
            >
              desfazer
            </button>
          </li>
        ))}
      </ul>
    </details>
  );
}

/** Fonte que declarou a escolha, no formato da seleção (só fontes de construção). */
function selectionSource(choice: PendingChoice): Selection['source'] | undefined {
  const { kind, id } = choice.source;
  return kind === 'item' || kind === 'adjustment' || kind === 'rule' ? undefined : { kind, id };
}

function ProgressionSheet({ record, sheet, view, source, apply, busy, error, onClose, scope, levelDelta, onLevelRequestDone, isGm, inCombat }: {
  record: SessionCharacter; sheet: DerivedSheet; view: CharacterSheetView; source: ProgressionSource;
  apply: (steps: Steps) => void; busy: boolean; error: string | null; onClose: () => void;
  scope: { campaignId: string; playerId: string };
  levelDelta?: -1 | 1;
  onLevelRequestDone: () => void; isGm: boolean; inCombat: boolean;
}) {
  const [detail, setDetail] = useState<{ title: string; text: string } | null>(null);
  const { rows, otherPending } = bindProgressionChoices(source, sheet.pending, record.steps);
  const option = source.kind === 'class' ? sheet.levelUp.find(entry => entry.classId === source.id && !entry.multiclass) : undefined;
  const eligible = sheet.complete && option !== undefined && option.problems.length === 0;
  const lastStep = record.steps.at(-1);
  const canUndo = source.kind === 'class' && sheet.level > 1 && lastStep?.kind === 'class_level' && lastStep.classId === source.id;
  const item: TidyItemSheetData = {
    id: JSON.stringify([record.id, source.kind, source.id]),
    name: source.name, subtype: source.kind,
    description: source.description ?? 'Progressão do compêndio.',
    advancements: rows.map(({ row, pending, recorded }) => ({
      id: row.id, level: row.level, type: row.type, title: row.title,
      summary: [
        row.level > source.level ? 'Nível futuro'
          : pending ? 'Escolha pendente'
          : recorded ? 'Escolha registrada'
          : row.choiceId !== undefined ? 'Nível alcançado · confira as escolhas da fonte'
          : 'Nível alcançado',
        recorded ? recorded.selection.picks.map(id => labelOf(id, view.names)).join(', ') : undefined,
        row.summary,
      ].filter(Boolean).join(' · '),
    })),
  };
  const picker = (choice: PendingChoice) => <ChoicePicker
    key={JSON.stringify([choice.stepIndex, choice.source.kind, choice.source.id, choice.choiceId, choice.candidates])}
    choice={choice} view={view} busy={busy} onDetail={(title, text) => { setDetail({ title, text }); }}
    onConfirm={picks => {
      const selected = selectionSource(choice);
      if (!busy && selected) apply(addSelection(record.steps, choice.stepIndex, { source: selected, choiceId: choice.choiceId, picks }));
    }} />;
  const panel = <section className="stack">
    <h3>Progressão atual · nível {source.level}</h3>
    <p className="hint">As definições são somente leitura. O Host resolve as escolhas e concessões.</p>
    <EquipmentGrantPanel record={record} sheet={sheet} names={view.names} source={source} isGm={isGm} inCombat={inCombat}/>
    {source.kind === 'class' && levelDelta !== -1 && <button type="button" disabled={busy || !eligible}
      title={!sheet.complete ? 'Resolva as pendências antes de subir.' : option?.problems.join(' ') || undefined}
      onClick={() => {
        if (!eligible || busy) return;
        confirmThen({ title: `Subir o nível de ${source.name}?`, action: 'Subir de nível' }, () => {
          apply(addClassLevel(record.steps, source.id));
          onLevelRequestDone();
        });
      }}>
      {levelDelta === 1 ? 'Confirmar: ' : ''}Subir para o nível {source.level + 1} desta classe
    </button>}
    {source.kind === 'class' && levelDelta !== 1 && (canUndo || levelDelta === -1) && <button type="button" className="link danger"
      disabled={busy || !canUndo} title={canUndo ? undefined : 'Somente o último nível do personagem pode ser desfeito.'}
      onClick={() => {
        if (!canUndo || busy) return;
        confirmThen({ title: `Desfazer o nível ${sheet.level} de ${source.name}?`, detail: 'As escolhas feitas nele serão perdidas.', action: 'Desfazer nível', danger: true }, () => {
          apply(removeLastLevel(record.steps));
          onLevelRequestDone();
        });
      }}>
      {levelDelta === -1 ? 'Confirmar: ' : ''}{source.level === 1 ? 'Remover o último nível desta classe' : `Desfazer nível ${source.level} desta classe`}
    </button>}
    {levelDelta !== undefined && <button type="button" className="secondary" disabled={busy} onClick={onClose}>Cancelar alteração de nível</button>}
    {rows.filter(entry => entry.pending || entry.recorded).map(({ row, pending, recorded }) => <section key={row.id} className="stack" data-progression-row-id={row.id} aria-label={`Progressão: ${humanizeId(row.title)} · nível ${row.level}`}>
      <h4>Nível {row.level} · {humanizeId(row.title)}</h4>
      {pending && <ul className="choices">{picker(pending)}</ul>}
      {recorded && <div className="row">
        <span>Escolha registrada: {recorded.selection.picks.map(id => labelOf(id, view.names)).join(', ')}</span>
        <button type="button" className="link danger" disabled={busy} onClick={() => {
          confirmThen({ title: 'Desfazer esta escolha?', detail: 'Escolhas dependentes podem ser removidas pelo Host.', action: 'Desfazer', danger: true },
            () => { apply(removeSelection(record.steps, recorded.stepIndex, recorded.index)); });
        }}>Desfazer escolha</button>
      </div>}
    </section>)}
    {otherPending.length > 0 && <section className="stack">
      <h4>Outras escolhas da fonte</h4>
      <ul className="choices">{otherPending.map(picker)}</ul>
    </section>}
    {!rows.some(entry => entry.pending) && otherPending.length === 0 && <p className="hint">Nenhuma escolha pendente desta fonte.</p>}
    {detail && <div className="stack"><strong>{detail.title}</strong><p style={{ whiteSpace: 'pre-wrap' }}>{detail.text}</p><button type="button" onClick={() => { setDetail(null); }}>Fechar detalhes</button></div>}
    {error && <p className="error" role="alert">{error}</p>}
  </section>;
  const extra = { initialTab: 'advancement' as const, advancementPanel: panel, instancePanel: panel };
  return createPortal(<TidySettingsScope scope={scope}><TidyItemSheet item={item} canEdit={false} onClose={onClose} {...extra} /></TidySettingsScope>, document.body);
}

export type ProgressionRequest = Pick<ProgressionSource, 'kind' | 'id'> & { levelDelta?: -1 | 1 };

export function BuildPanel({
  record,
  view,
  sheet,
  onDetail,
  progressionScope,
  progressionRequest,
  onProgressionRequestHandled,
  panelActive = true,
  settingsMode,
  isGm = false, inCombat = false,
}: {
  record: SessionCharacter;
  view: CharacterSheetView;
  sheet: DerivedSheet;
  onDetail: (title: string, text: string) => void;
  progressionScope?: { campaignId: string; playerId: string };
  progressionRequest?: ProgressionRequest;
  onProgressionRequestHandled?: (request: ProgressionRequest) => void;
  panelActive?: boolean;
  settingsMode?: CharacterSettingsMode;
  isGm?: boolean; inCombat?: boolean;
}) {
  const options = useCreationOptions();
  const [detail,setDetail] = useState<{title:string;text:string} | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sourceKey, setSourceKey] = useState<string | null>(null);
  const [levelDelta, setLevelDelta] = useState<-1 | 1>();
  const inFlight = useRef(false);
  // Reuse the same editor and in-flight mutation guard for identity-row requests.
  // Adjust selection during render; acknowledge the external request after commit.
  const [handledRequest, setHandledRequest] = useState<ProgressionRequest>();
  if (panelActive && progressionRequest && progressionScope && handledRequest !== progressionRequest) {
    setHandledRequest(progressionRequest);
    const requested = view.progressionSources?.find(entry =>
      entry.kind === progressionRequest.kind && entry.id === progressionRequest.id);
    setSourceKey(requested ? JSON.stringify([requested.kind, requested.id]) : null);
    setLevelDelta(requested?.kind === 'class' ? progressionRequest.levelDelta : undefined);
  }
  if (!panelActive && sourceKey !== null) {
    setSourceKey(null);
    setLevelDelta(undefined);
  }
  useEffect(() => {
    if (panelActive && progressionRequest && handledRequest === progressionRequest) {
      onProgressionRequestHandled?.(progressionRequest);
    }
  }, [panelActive, progressionRequest, handledRequest, onProgressionRequestHandled]);
  // Hidden panels never render the progression portal. Reset its selection
  // during the inactive render rather than during StrictMode effect cleanup.
  const source = view.progressionSources?.find(entry => JSON.stringify([entry.kind, entry.id]) === sourceKey);
  const apply = (steps: Steps): void => {
    const key = JSON.stringify([progressionScope?.campaignId, record.id]);
    if (inFlight.current || pendingBuilds.has(key)) { setError('Aguarde a alteração anterior.'); return; }
    pendingBuilds.add(key);
    inFlight.current = true;
    setBusy(true);
    setError(null);
    void sendIntent({ kind: 'character.update', data: { characterId: record.id, steps } })
      .then(setError)
      .catch((cause: unknown) => { setError(cause instanceof Error ? cause.message : String(cause)); })
      .finally(() => { pendingBuilds.delete(key); inFlight.current = false; setBusy(false); });
  };

  // Na ordem do motor; as escolhas de dentro de uma opção aparecem depois de confirmá-la.
  const choices = sheet.pending.filter(choice => settingsChoiceVisible(settingsMode, choice.options.pick));
  const spellIds = settingsMode === 'spells' ? new Set(Object.keys(view.spellDetails ?? {})) : undefined;

  return (
    <section className="build-panel" aria-label="Construção do personagem">
      <h3>{settingsMode === 'spells' ? 'Escolhas de magia' : settingsMode === 'traits' ? 'Origem e escolhas de traços' : 'Construção'}</h3>
      {settingsMode === 'spells' && <p className="hint">Escolha apenas entre as opções liberadas pelo motor. Para alterar uma escolha já feita, desfaça-a e selecione novamente; concessões fixas não podem mudar de classe.</p>}
      {settingsMode === undefined && progressionScope && !!view.progressionSources?.length && <div className="stack">
        <h4>Fichas de progressão</h4>
        <div className="row">{view.progressionSources.map(entry => <button type="button" key={JSON.stringify([entry.kind, entry.id])} className="secondary small" onClick={() => { setLevelDelta(undefined); setSourceKey(JSON.stringify([entry.kind, entry.id])); }}>{entry.name} · Nv. {entry.level}</button>)}</div>
      </div>}
      {settingsMode === undefined && panelActive && source && progressionScope && <ProgressionSheet key={JSON.stringify([record.id, source.kind, source.id])} record={record} sheet={sheet} view={view} source={source} apply={apply} busy={busy} error={error} scope={progressionScope} isGm={isGm} inCombat={inCombat} levelDelta={levelDelta} onLevelRequestDone={() => { setLevelDelta(undefined); }} onClose={() => { setLevelDelta(undefined); setSourceKey(null); }} />}
      {settingsMode === undefined && <EquipmentGrantPanel record={record} sheet={sheet} names={view.names} isGm={isGm} inCombat={inCombat}/>}
      {settingsMode !== 'spells' && typeof options === 'string' && <p className="error">{options}</p>}
      {settingsMode !== 'spells' && options === undefined && <p className="hint">Carregando o compêndio…</p>}
      {settingsMode !== 'spells' && typeof options === 'object' && <Origin record={record} options={options} apply={apply} busy={busy} />}
      {settingsMode === undefined && typeof options === 'object' && <LevelUp record={record} sheet={sheet} options={options} apply={apply} busy={busy} />}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {choices.length > 0 && (
        <ul className="choices">
          {choices.map((choice) => (
            <ChoicePicker
              key={`${choice.stepIndex}:${choice.source.kind}:${choice.source.id}:${choice.choiceId}`}
              choice={choice}
              view={view}
              busy={busy}
              onDetail={settingsMode === undefined ? onDetail : (title, text) => { setDetail({ title, text }); }}
              onConfirm={(picks) => {
                const source = selectionSource(choice);
                if (source) apply(addSelection(record.steps, choice.stepIndex, { source, choiceId: choice.choiceId, picks }));
              }}
            />
          ))}
        </ul>
      )}
      {settingsMode !== undefined && choices.length === 0 && <p className="hint">Nenhuma escolha pendente nesta categoria.</p>}
      {detail && settingsMode !== undefined && <section className="stack"><h4>{detail.title}</h4><p style={{whiteSpace:'pre-wrap'}}>{detail.text}</p><button type="button" className="secondary" onClick={() => { setDetail(null); }}>Fechar detalhe</button></section>}
      <MadeChoices record={record} names={view.names} apply={apply} busy={busy} {...(spellIds === undefined ? {} : {spellIds})} confirmUndo={settingsMode !== undefined} />
    </section>
  );
}
