import { type ComponentProps, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { TableView } from '../../../../shared/ipc';
import { consumableTypeOf, lootTypeOf } from 'rules-engine/schemas';
import {
  CONTENT_KIND_LABEL,
  HomebrewRestoreConditionSchema,
  HomebrewSummonCreatureSchema,
  MAX_ITEM_DEFINITION_DRAFTS,
  MAX_PUBLISHED_ITEM_DEFINITIONS,
  PublishedItemDefinitionSchema,
  itemDrafts,
  publishedItems,
  type ContentKind,
  type ContentRecord,
  type HomebrewRestoration,
  type Intent,
} from '../../../../shared/protocol';
import { confirmThen } from '../../store/confirm';
import { TidyItemSheet, TidySettingsScope, type TidyItemDefinitionSaveRequest, type TidyItemDefinitionSaveResult } from '../../tidy';
import { EffectStudioButton } from '../effects/EffectStudio';
import { EntryContextMenu, type ContextMenuItem, type ContextMenuState } from '../EntryContextMenu';
import { Icon } from '../Icon';
import { SettingsWindow } from '../SettingsWindow';
import {
  ammunitionOptions,
  definitionSaveIntent,
  magicBaseOptions,
  newHomebrewDefinition,
  publishedDefinitionSaveIntent,
  toTidyDefinition,
  type HomebrewItemKind,
} from '../tidy-definition';
import { BatchContentPublish } from './BatchContentPublish';
import { CONTENT_EDITORS, ITEM_EDITOR, contentEditorOf, newContentId } from './content-kinds';
import { ContentSheet, useContentRefs } from './ContentWorkspace';
import type { JsonValue } from './schema-form';

type IconName = ComponentProps<typeof Icon>['name'];
type HomebrewSection = 'catalog' | 'create' | 'batch' | 'effects';

interface KindMeta {
  kind: ContentKind;
  plural: string;
  singular: string;
  createHeading: string;
  description: string;
  icon: IconName;
}

const KIND_ORDER: readonly KindMeta[] = [
  { kind: 'item', plural: 'Itens', singular: 'Item', createHeading: 'Novo item', description: 'Armas, armaduras, poções, varinhas, pergaminhos e itens mágicos.', icon: 'shield-halved' },
  { kind: 'spell', plural: 'Magias', singular: 'Magia', createHeading: 'Nova magia', description: 'Truques e magias com resolução, área e animação no mapa.', icon: 'hat-wizard' },
  { kind: 'creature', plural: 'Criaturas', singular: 'Criatura', createHeading: 'Nova criatura', description: 'Monstros e NPCs prontos para encontros e tokens no mapa.', icon: 'chess-pawn' },
  { kind: 'class', plural: 'Classes', singular: 'Classe', createHeading: 'Nova classe', description: 'Dado de vida, progressão por nível e conjuração.', icon: 'address-book' },
  { kind: 'subclass', plural: 'Subclasses', singular: 'Subclasse', createHeading: 'Nova subclasse', description: 'Especializações ligadas a uma classe do SRD ou da campanha.', icon: 'address-book' },
  { kind: 'species', plural: 'Espécies', singular: 'Espécie', createHeading: 'Nova espécie', description: 'Tamanho, deslocamento, visão e características ancestrais.', icon: 'users' },
  { kind: 'background', plural: 'Antecedentes', singular: 'Antecedente', createHeading: 'Novo antecedente', description: 'Aumentos de atributo, talento de origem e proficiências.', icon: 'users' },
  { kind: 'feat', plural: 'Talentos', singular: 'Talento', createHeading: 'Novo talento', description: 'Talentos de origem, gerais, estilos de luta e bênçãos épicas.', icon: 'crown' },
  { kind: 'trap', plural: 'Armadilhas', singular: 'Armadilha', createHeading: 'Nova armadilha', description: 'Gatilhos, salvaguardas e efeitos para cenas e masmorras.', icon: 'compass' },
  { kind: 'hazard', plural: 'Perigos', singular: 'Perigo', createHeading: 'Novo perigo', description: 'Perigos ambientais recorrentes por turno, minuto ou dia.', icon: 'compass' },
  { kind: 'affliction', plural: 'Maldições e contágios', singular: 'Maldição ou contágio', createHeading: 'Nova maldição ou contágio', description: 'Exposição, incubação, sintomas e formas de cura.', icon: 'compass' },
];

const KIND_META_MAP = new Map<ContentKind, KindMeta>(KIND_ORDER.map(meta => [meta.kind, meta]));

const KIND_GROUPS: readonly { label: string; kinds: readonly ContentKind[] }[] = [
  { label: 'Itens e magias', kinds: ['item', 'spell'] },
  { label: 'Criaturas', kinds: ['creature'] },
  { label: 'Personagem', kinds: ['class', 'subclass', 'species', 'background', 'feat'] },
  { label: 'Mundo e perigos', kinds: ['trap', 'hazard', 'affliction'] },
];

const QUICK_STARTERS: readonly { kind: ContentKind; label: string; icon: IconName }[] = [
  { kind: 'item', label: 'Item', icon: 'shield-halved' },
  { kind: 'spell', label: 'Magia', icon: 'hat-wizard' },
  { kind: 'creature', label: 'Criatura', icon: 'chess-pawn' },
  { kind: 'class', label: 'Classe', icon: 'address-book' },
];

const ITEM_KIND_GROUPS: readonly { label: string; options: readonly (readonly [HomebrewItemKind, string])[] }[] = [
  {
    label: 'Equipamento e ferramentas',
    options: [
      ['gear', 'Equipamento simples'],
      ['loot', 'Saque mundano (gema, arte, mercadoria…)'],
      ['magic-loot', 'Saque mágico'],
      ['tool', 'Ferramenta mundana'],
    ],
  },
  {
    label: 'Armas e armaduras',
    options: [
      ['weapon', 'Arma simples corpo a corpo'],
      ['ranged-weapon', 'Arma à distância com munição'],
      ['magic-weapon', 'Arma mágica (bônus fixo)'],
      ['armor-light', 'Armadura leve'],
      ['armor-medium', 'Armadura média'],
      ['armor-heavy', 'Armadura pesada'],
      ['shield', 'Escudo'],
      ['magic-armor', 'Armadura ou escudo mágico (bônus fixo)'],
    ],
  },
  {
    label: 'Poções e consumíveis',
    options: [
      ['consumable', 'Consumível mundano'],
      ['magic-consumable', 'Consumível mágico'],
      ['healing', 'Poção mágica de cura'],
      ['restoration', 'Poção de restauração'],
      ['slot-recovery', 'Poção de recuperação de espaço de magia'],
      ['buff', 'Poção de efeito temporário'],
      ['composite', 'Poção de cura e efeito temporário'],
      ['weapon-oil', 'Óleo temporário de arma'],
      ['summon', 'Consumível de invocação fixa'],
      ['damage', 'Consumível de dano direto'],
      ['save', 'Consumível com salvaguarda'],
      ['attack', 'Consumível com ataque'],
    ],
  },
  {
    label: 'Itens mágicos e pergaminhos',
    options: [
      ['protection', 'Anel mágico de proteção'],
      ['passive', 'Item maravilhoso com efeitos passivos'],
      ['casting', 'Varinha de conjuração com cargas'],
      ['scroll', 'Pergaminho de magia (círculo fixo)'],
      ['advancement', 'Manual de treinamento permanente'],
    ],
  },
];

const ALL_ITEM_KINDS = new Set<string>(ITEM_KIND_GROUPS.flatMap(group => group.options.map(([value]) => value)));

const SECTIONS: Record<HomebrewSection, string> = {
  catalog: 'Catálogo',
  create: 'Criar novo',
  batch: 'Publicar em lote',
  effects: 'Efeitos',
};

const SECTION_ICONS: Record<HomebrewSection, IconName> = {
  catalog: 'list',
  create: 'plus',
  batch: 'upload',
  effects: 'sparkles',
};

const NAV_GROUPS: readonly { name: string; items: readonly HomebrewSection[] }[] = [
  { name: 'Conteúdo', items: ['catalog', 'create', 'batch'] },
  { name: 'Efeitos visuais', items: ['effects'] },
];

const ITEM_INSTANCE_HINT_DRAFT = 'Edite nome, descrição, detalhes nativos de arma, fórmula/tipo da atividade Cura ou valor (1–3) do efeito Bônus de CA, conforme o modelo. Na atividade Conjuração: magic_missile, hold_person ou fireball; custo e máximo de 1–10, recuperação 1d4/1d6/1d8 (+1 a +3 opcional). Nos consumíveis ofensivos, edite 1–3 partes de dano e os campos da rolagem (CD fixa 1–40, bônus fixo de ataque −5 a +20). Efeitos passivos: até 6 modificações no mesmo efeito, flat_bonus (ac, initiative, save.all; valor 1–3), resistance/immunity (chave damage.fire etc., valor true), immunity (condition.poisoned etc., valor true). Somente CA aceita condição JSON wearingArmor ou wieldingShield. Poção composta: edite também a fórmula e o tipo de cura. Poção temporária: mantenha o vínculo Efeitos passivos e alvo próprio; duração especial: Até o início do próximo turno ou Até o fim do próximo turno. Manual: na aba Progressão, mantenha nível 0, pontos 0, limite 2, máximo 20; edite os aumentos fixos (até 2 pontos no total) e até duas perícias (IDs nativos, modo padrão). Aplicação exclusiva do mestre. Armadura: CA base leve 11–14, média 12–16, pesada 14–18; escudo bônus 1–3. Limite de DES na média 0–3, FOR na pesada 1–20; Furtividade opcional. Categoria fixa. Ferramenta: categoria e atributo nativo (str, dex, con, int, wis, cha); sem bônus arbitrários. Arma, armadura ou escudo mágico: edite somente Bônus Mágico (1–3); a base SRD é fixa. Pergaminho: círculo fixo e magia escolhida no inventário; edite somente os dados descritivos. Arma à distância: munição fixa, gasto manual; edite dano, alcance e categoria à distância. Poção de restauração: condições fixadas na criação, exibidas para consulta; edite somente dados descritivos. Poção de recuperação: círculo máximo fixo de 1–3, somente quem usa. Óleo de arma: bônus fixo 1–3, arma própria em combate, até o início do próximo turno. Invocação: criatura fixa escolhida na criação; uma ativa por definição, 30 ft, duração manual. Mantenha as demais configurações. Salve e feche a ficha antes de publicar.';

async function sendIntentResult(intent: Intent): Promise<TidyItemDefinitionSaveResult> {
  try {
    const result = await window.vtt.sendIntent(intent);
    if (!result.ok) return { ok: false, message: result.error.message };
    if (result.value.status === 'rejected') return { ok: false, message: result.value.message };
    if (result.value.status !== 'applied') return { ok: false, message: 'Aguardando confirmação do Host.' };
    return { ok: true };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : 'Falha ao enviar alteração.' };
  }
}

function itemModelHint(kind: HomebrewItemKind): string | null {
  switch (kind) {
    case 'consumable': case 'magic-consumable': return 'Escolha a categoria, subtipo e atividades de uso na ficha nativa de regras.';
    case 'loot': case 'magic-loot': return 'Escolha a categoria, subtipo, raridade e preço na ficha nativa de regras.';
    case 'weapon': return 'Modelo inicial: 1d6 contundente, maestria Sap, sem propriedades especiais.';
    case 'armor-light':
    case 'armor-medium':
    case 'armor-heavy':
    case 'shield': return 'Modelo de armadura mundana: edite CA base (bônus para escudo), limite de DES na média, FOR mínima na pesada e desvantagem em Furtividade na armadura. Categoria fixa.';
    case 'tool': return 'Modelo: ferramenta de artesão, DES. Edite categoria, atributo (str, dex, con, int, wis, cha) e descrição; o mestre resolve o uso.';
    case 'healing': return 'Modelo: cura 2d4+2, um alvo, consome uma unidade.';
    case 'protection': return 'Modelo: +1 CA, exige sintonização.';
    case 'casting': return 'Modelo: magic_missile, 5 cargas, custo 1, recuperação 1d4+1 ao amanhecer, exige sintonização.';
    case 'damage':
    case 'save':
    case 'attack': return 'Modelo: 2d6 ácido, um alvo no mapa, uma unidade consumida. Dano sujeito à aprovação do mestre.';
    case 'passive': return 'Modelo: resistência a fogo e +1 CA sem armadura, exige sintonização.';
    case 'buff': return 'Modelo: +1 CA até o início do próximo turno, somente quem usa em combate.';
    case 'composite': return 'Modelo: cura 2d4+2 e +1 CA até o próximo turno, uma unidade, somente quem usa em combate.';
    case 'advancement': return 'Modelo: +1 FOR (máximo 20) e proficiência Arcana. Somente o mestre pode aplicar; consome uma unidade.';
    default: return null;
  }
}

interface CreatorProps {
  kind: ContentKind;
  onChangeKind: (kind: ContentKind) => void;
  atItemDraftLimit: boolean;
  blocked: boolean;
  onCreated: (created: { kind: ContentKind; definitionId: string; name: string }) => void;
}

function HomebrewCreator({ kind, onChangeKind, atItemDraftLimit, blocked, onCreated }: CreatorProps) {
  const [name, setName] = useState('');
  const [from, setFrom] = useState('');
  const [templates, setTemplates] = useState<{ id: string; name: string }[]>([]);
  const [itemKind, setItemKind] = useState<HomebrewItemKind>('gear');
  const [baseItemId, setBaseItemId] = useState('');
  const [scrollLevel, setScrollLevel] = useState(1);
  const [recoveryMaxLevel, setRecoveryMaxLevel] = useState(3);
  const [weaponOilBonus, setWeaponOilBonus] = useState(1);
  const [restoreConditions, setRestoreConditions] = useState<HomebrewRestoration['conditions']>(['poisoned']);
  const [restoreExhaustion, setRestoreExhaustion] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const nameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    nameRef.current?.focus();
  }, [kind]);

  useEffect(() => {
    if (kind === 'item') return;
    let live = true;
    void window.vtt.contentTemplates(kind).then(result => {
      if (live && result.ok) setTemplates(result.value);
    });
    return () => { live = false; };
  }, [kind]);

  const meta = KIND_META_MAP.get(kind);
  const isItem = kind === 'item';
  const baseOptions = isItem
    ? itemKind === 'summon'
      ? HomebrewSummonCreatureSchema.options
      : itemKind === 'ranged-weapon'
        ? ammunitionOptions()
        : magicBaseOptions(itemKind)
    : [];
  const selectedBase = baseOptions.includes(baseItemId) ? baseItemId : baseOptions[0];
  const disabled = busy || blocked || (isItem && atItemDraftLimit);
  const restorationInvalid = isItem && itemKind === 'restoration' && restoreConditions.length === 0 && !restoreExhaustion;
  const hint = isItem ? itemModelHint(itemKind) : null;

  function selectKind(next: ContentKind) {
    if (next === kind) return;
    setFrom('');
    setTemplates([]);
    setError('');
    onChangeKind(next);
  }

  async function handleSubmit() {
    const trimmed = name.trim();
    if (disabled || !trimmed || restorationInvalid) return;
    setBusy(true);
    setError('');
    try {
      const id = newContentId();
      if (isItem) {
        let definition;
        try {
          definition = newHomebrewDefinition(
            id,
            trimmed,
            itemKind,
            selectedBase,
            scrollLevel,
            { kind: 'restore', conditions: restoreConditions, ...(restoreExhaustion ? { exhaustion: true } : {}) },
            recoveryMaxLevel,
            weaponOilBonus,
          );
        } catch {
          setError('Definição inicial inválida.');
          return;
        }
        const outcome = await sendIntentResult({ kind: 'item_definition.create', data: { definition } });
        if (!outcome.ok) {
          setError(outcome.message);
          return;
        }
        setName('');
        onCreated({ kind: 'item', definitionId: id, name: trimmed });
        return;
      }

      const editor = CONTENT_EDITORS.find(entry => entry.kind === kind);
      if (!editor) {
        setError('Tipo de conteúdo indisponível.');
        return;
      }
      let definition: JsonValue = editor.blank(id, trimmed);
      if (from) {
        const template = await window.vtt.contentTemplate({ kind, id: from });
        if (!template.ok || !template.value) {
          setError('Não foi possível carregar o modelo do SRD.');
          return;
        }
        definition = { ...(template.value.definition as unknown as Record<string, JsonValue>), id, name: trimmed };
      }
      const checked = editor.validate(definition);
      if (!checked.ok) {
        setError(checked.issues[0]?.message ?? 'Definição inicial inválida.');
        return;
      }
      const outcome = await sendIntentResult({ kind: 'content.create', data: { content: checked.payload } });
      if (!outcome.ok) {
        setError(outcome.message);
        return;
      }
      setName('');
      setFrom('');
      onCreated({ kind, definitionId: id, name: trimmed });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="homebrew-create-layout">
      <div className="homebrew-kind-picker" role="group" aria-label="Tipo de conteúdo">
        {KIND_GROUPS.map(group => (
          <div key={group.label} className="homebrew-kind-group">
            <h4>{group.label}</h4>
            <div className="homebrew-kind-chips">
              {group.kinds.map(entryKind => {
                const entryMeta = KIND_META_MAP.get(entryKind);
                return (
                  <button
                    key={entryKind}
                    type="button"
                    className="homebrew-kind-chip"
                    aria-pressed={kind === entryKind}
                    disabled={busy}
                    onClick={() => { selectKind(entryKind); }}
                  >
                    <Icon name={entryMeta?.icon ?? 'feather-pointed'} />
                    <span>{CONTENT_KIND_LABEL[entryKind]}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      <section className="compendium-card accent" aria-label="Criar conteúdo homebrew">
        <div className="compendium-card-header">
          <h4>
            <Icon name={meta?.icon ?? 'feather-pointed'} />
            {meta?.createHeading ?? 'Novo homebrew'}
          </h4>
        </div>
        {meta && <p className="hint" style={{ margin: 0 }}>{meta.description}</p>}

        <form className="stack" onSubmit={event => { event.preventDefault(); void handleSubmit(); }}>
          {error && <p role="alert" className="error">{error}</p>}

          <label className="stack">
            Nome
            <input
              ref={nameRef}
              value={name}
              maxLength={200}
              required
              placeholder={isItem ? 'Ex.: Lâmina do crepúsculo' : 'Nome da entrada…'}
              disabled={disabled}
              onChange={event => { setName(event.target.value); }}
            />
          </label>

          {isItem ? (
            <>
              {atItemDraftLimit && (
                <p role="alert" className="error">Limite de {MAX_ITEM_DEFINITION_DRAFTS} rascunhos de item atingido.</p>
              )}
              <label className="stack">
                Tipo inicial
                <select
                  aria-label="Tipo inicial"
                  value={itemKind}
                  disabled={disabled}
                  onChange={event => {
                    const value = event.target.value;
                    setItemKind(ALL_ITEM_KINDS.has(value) ? value as HomebrewItemKind : 'gear');
                  }}
                >
                  {ITEM_KIND_GROUPS.map(group => (
                    <optgroup key={group.label} label={group.label}>
                      {group.options.map(([value, label]) => (
                        <option key={value} value={value}>{label}</option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </label>

              {baseOptions.length > 0 && (
                <>
                  <label className="stack">
                    {itemKind === 'summon' ? 'Criatura do SRD' : itemKind === 'ranged-weapon' ? 'Munição do SRD' : 'Item base do SRD'}
                    <select value={selectedBase ?? ''} disabled={disabled} onChange={event => { setBaseItemId(event.target.value); }}>
                      {baseOptions.map(id => <option key={id} value={id}>{id.replaceAll('_', ' ')}</option>)}
                    </select>
                  </label>
                  <p className="hint">
                    {itemKind === 'summon'
                      ? 'Uma criatura por uso, no máximo uma ativa desta definição; duração acompanhada pelo mestre.'
                      : itemKind === 'ranged-weapon'
                        ? 'Munição fixa; edite dano, alcance e categoria à distância. A mesa controla o gasto da munição, como no SRD.'
                        : 'A base fica fixa. Na ficha, edite Bônus Mágico (1–3); os demais valores vêm do item base.'}
                  </p>
                </>
              )}

              {itemKind === 'scroll' && (
                <>
                  <label className="stack">
                    Círculo do pergaminho
                    <select value={scrollLevel} disabled={disabled} onChange={event => { setScrollLevel(Number(event.target.value)); }}>
                      {Array.from({ length: 10 }, (_, level) => (
                        <option key={level} value={level}>{level === 0 ? 'Truque' : `${level}º círculo`}</option>
                      ))}
                    </select>
                  </label>
                  <p className="hint">Círculo, raridade, CD e bônus fixos pela tabela SRD. Escolha a magia ao adicionar ao inventário.</p>
                </>
              )}

              {itemKind === 'weapon-oil' && (
                <>
                  <label className="stack">
                    Bônus de ataque e dano
                    <select value={weaponOilBonus} disabled={disabled} onChange={event => { setWeaponOilBonus(Number(event.target.value)); }}>
                      {[1, 2, 3].map(bonus => <option key={bonus} value={bonus}>+{bonus}</option>)}
                    </select>
                  </label>
                  <p className="hint">Arma própria corpo a corpo não mágica, cortante ou perfurante, em combate; expira no início do próximo turno.</p>
                </>
              )}

              {itemKind === 'slot-recovery' && (
                <>
                  <label className="stack">
                    Círculo máximo recuperado
                    <select value={recoveryMaxLevel} disabled={disabled} onChange={event => { setRecoveryMaxLevel(Number(event.target.value)); }}>
                      {[1, 2, 3].map(level => <option key={level} value={level}>{level}º círculo</option>)}
                    </select>
                  </label>
                  <p className="hint">Recupera um espaço gasto de quem usa, o maior até o círculo escolhido.</p>
                </>
              )}

              {itemKind === 'restoration' && (
                <div className="stack">
                  <p className="hint">Remova condições de um alvo. Escolha pelo menos uma opção; a configuração fica fixa.</p>
                  <div className="homebrew-restoration-grid">
                    {HomebrewRestoreConditionSchema.options.map(condition => (
                      <label key={condition}>
                        <input
                          type="checkbox"
                          checked={restoreConditions.includes(condition)}
                          disabled={disabled}
                          onChange={event => {
                            setRestoreConditions(previous =>
                              event.target.checked ? [...previous, condition] : previous.filter(value => value !== condition),
                            );
                          }}
                        />
                        <span>{condition}</span>
                      </label>
                    ))}
                  </div>
                  <label className="row content-transfer-check">
                    <input
                      type="checkbox"
                      checked={restoreExhaustion}
                      disabled={disabled}
                      onChange={event => { setRestoreExhaustion(event.target.checked); }}
                    />
                    <span>Remover toda Exaustão</span>
                  </label>
                </div>
              )}

              {hint && <p className="hint">{hint}</p>}
            </>
          ) : (
            <label className="stack">
              Começar de
              <select value={from} disabled={disabled} onChange={event => { setFrom(event.target.value); }}>
                <option value="">Em branco</option>
                {templates.length > 0 && (
                  <optgroup label="Copiar do SRD">
                    {templates.map(template => <option key={template.id} value={template.id}>{template.name}</option>)}
                  </optgroup>
                )}
              </select>
            </label>
          )}

          <div className="row content-transfer-actions">
            <button type="submit" disabled={disabled || !name.trim() || restorationInvalid}>
              <Icon name="plus" /> {busy ? 'Criando…' : 'Criar rascunho'}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}

export function HomebrewWindow({
  view,
  open,
  onClose,
  onOpenImport,
}: {
  view: TableView;
  open: boolean;
  onClose: () => void;
  onOpenImport: () => void;
}) {
  const [section, setSection] = useState<HomebrewSection>('catalog');
  const [creatorKind, setCreatorKind] = useState<ContentKind>('item');
  const [statusFilter, setStatusFilter] = useState<'all' | 'draft' | 'published'>('all');
  const [kindFilter, setKindFilter] = useState<ContentKind | 'all'>('all');
  const [search, setSearch] = useState('');
  const [recentCreated, setRecentCreated] = useState<{ kind: ContentKind; definitionId: string; name: string } | null>(null);

  // ContentSheet state (non-item entries + published item rule editor)
  const [openContentId, setOpenContentId] = useState<string | null>(null);
  // TidyItemSheet state (item drafts + published item view/text revision)
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [editPublishedItem, setEditPublishedItem] = useState(false);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [menu, setMenu] = useState<ContextMenuState | null>(null);
  const pending = useRef(false);

  const refs = useContentRefs(
    view.state.content,
    view.info.role === 'gm',
    (view.state.compendiumPackages ?? []).map(pkg => pkg.revision).join(','),
  );

  const allRecords = useMemo(() => Object.values(view.state.content ?? {}), [view.state.content]);
  const allDrafts = useMemo(() => allRecords.filter(record => record.status === 'draft'), [allRecords]);
  const allPublished = useMemo(() => allRecords.filter(record => record.status === 'published'), [allRecords]);

  const countsByKind = useMemo(() => {
    const counts = new Map<ContentKind, number>();
    for (const record of allRecords) {
      counts.set(record.kind, (counts.get(record.kind) ?? 0) + 1);
    }
    return counts;
  }, [allRecords]);

  const filteredGroups = useMemo(() => {
    const needle = search.trim().toLocaleLowerCase('pt-BR');
    return KIND_ORDER
      .filter(meta => kindFilter === 'all' || meta.kind === kindFilter)
      .map(meta => {
        const entries = allRecords
          .filter(record => record.kind === meta.kind)
          .filter(record => statusFilter === 'all' || record.status === statusFilter)
          .filter(record => !needle || record.definition.name.toLocaleLowerCase('pt-BR').includes(needle))
          .sort((a, b) => {
            if (a.status !== b.status) return a.status === 'draft' ? -1 : 1;
            return a.definition.name.localeCompare(b.definition.name, 'pt-BR');
          });
        return { meta, entries };
      })
      .filter(group => group.entries.length > 0);
  }, [allRecords, kindFilter, search, statusFilter]);

  if (view.info.role !== 'gm') return null;

  const draftsItems = itemDrafts(view.state);
  const publishedItemsMap = publishedItems(view.state);
  const itemDraftRecord = selectedItemId ? draftsItems[selectedItemId] : undefined;
  const itemSheetRecord = itemDraftRecord ?? (selectedItemId ? publishedItemsMap[selectedItemId] : undefined);
  const openContentRecord = openContentId ? view.state.content?.[openContentId] : undefined;
  const openContentEditor = openContentRecord ? contentEditorOf(openContentRecord.kind) : undefined;
  const isItemRulesEdit = openContentRecord?.kind === 'item';
  const showContentSheet = Boolean(openContentRecord && openContentEditor && (openContentRecord.kind !== 'item' || isItemRulesEdit));
  const hasOpenSheet = Boolean(itemSheetRecord || showContentSheet);

  const sheetBusy = busy || hasOpenSheet;
  const atItemDraftLimit = Object.keys(draftsItems).length >= MAX_ITEM_DEFINITION_DRAFTS;
  const atItemPublishLimit = Object.keys(publishedItemsMap).length >= MAX_PUBLISHED_ITEM_DEFINITIONS;

  const createdRecord = recentCreated
    ? allRecords.find(record => record.kind === recentCreated.kind && record.definition.id === recentCreated.definitionId)
    : undefined;

  const effectCount = Object.keys(view.state.mapEffects?.effects ?? {}).length;
  const soundCount = Object.keys(view.state.mapEffects?.sounds ?? {}).length;

  async function runIntent(intent: Intent, done?: () => void) {
    if (pending.current || busy) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      const outcome = await sendIntentResult(intent);
      if (!outcome.ok) setError(outcome.message);
      else done?.();
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  async function saveItemSheet(request: TidyItemDefinitionSaveRequest): Promise<TidyItemDefinitionSaveResult> {
    if (!itemSheetRecord || (!itemDraftRecord && !editPublishedItem) || pending.current) {
      return { ok: false, message: 'Definição indisponível.' };
    }
    const translated = itemDraftRecord
      ? definitionSaveIntent(itemDraftRecord, request)
      : publishedDefinitionSaveIntent(itemSheetRecord, request);
    if (!translated.ok) return translated;
    pending.current = true;
    try {
      return await sendIntentResult(translated.intent);
    } finally {
      pending.current = false;
    }
  }

  function openCreatorFor(kind: ContentKind) {
    setCreatorKind(kind);
    setSection('create');
  }

  function openRecordEditor(record: ContentRecord) {
    if (record.kind === 'item' && !(record.status === 'draft' && (lootTypeOf(record.definition) || record.definition.kind === 'gear' && consumableTypeOf(record.definition) || record.definition.kind === 'magic_item' && record.definition.consumableType))) {
      setEditPublishedItem(false);
      setSelectedItemId(record.id);
    } else {
      setOpenContentId(record.id);
    }
  }

  const hasActiveFilters = statusFilter !== 'all' || kindFilter !== 'all' || search.trim().length > 0;
  const scopeLabel = `${allDrafts.length} ${allDrafts.length === 1 ? 'rascunho' : 'rascunhos'} · ${allPublished.length} ${allPublished.length === 1 ? 'publicado' : 'publicados'}`;

  return (
    <>
      {createPortal(
        <SettingsWindow
          title="Homebrew"
          icon="feather-pointed"
          navigationLabel="Seções do homebrew"
          className="compendium-window"
          open={open && !hasOpenSheet}
          onClose={onClose}
          section={section}
          onSection={setSection}
          sections={SECTIONS}
          icons={SECTION_ICONS}
          groups={NAV_GROUPS}
          scope={scopeLabel}
          headerActions={
            <>
              {section !== 'create' && (
                <button type="button" onClick={() => { setSection('create'); }}>
                  <Icon name="plus" /> Novo homebrew
                </button>
              )}
              <button type="button" className="secondary" onClick={onOpenImport}>
                <Icon name="download" /> Importar…
              </button>
            </>
          }
        >
          {error && <p role="alert" className="error">{error}</p>}

          {recentCreated && (
            <div className="homebrew-created-banner" role="status">
              <span>
                <strong>Rascunho criado:</strong> {recentCreated.name}
              </span>
              <div className="homebrew-created-actions">
                {createdRecord && (
                  <button
                    type="button"
                    className="small"
                    onClick={() => {
                      openRecordEditor(createdRecord);
                      setRecentCreated(null);
                    }}
                  >
                    Abrir editor
                  </button>
                )}
                {section !== 'catalog' && (
                  <button
                    type="button"
                    className="secondary small"
                    onClick={() => { setSection('catalog'); }}
                  >
                    Ver no catálogo
                  </button>
                )}
                <button
                  type="button"
                  className="compendium-card-close"
                  aria-label="Dispensar aviso"
                  onClick={() => { setRecentCreated(null); }}
                >
                  <Icon name="xmark" />
                </button>
              </div>
            </div>
          )}

          {section === 'catalog' && (
            allRecords.length === 0 ? (
              <div className="compendium-empty-card">
                <strong>Nenhum homebrew nesta campanha</strong>
                <p>Crie itens, magias, criaturas, classes e regras próprias. Tudo nasce como rascunho privado até você publicar para os jogadores.</p>
                <div className="compendium-quick-grid">
                  {QUICK_STARTERS.map(starter => (
                    <button
                      key={starter.kind}
                      type="button"
                      className="secondary"
                      onClick={() => { openCreatorFor(starter.kind); }}
                    >
                      <Icon name={starter.icon} /> {starter.label}
                    </button>
                  ))}
                </div>
                <button type="button" className="link" onClick={onOpenImport}>
                  Ou importe um pacote do Compendium Studio ou arquivo JSON →
                </button>
              </div>
            ) : (
              <div className="stack">
                <div className="homebrew-catalog-bar">
                  <div className="compendium-subtabs" role="group" aria-label="Filtrar por estado">
                    <button type="button" aria-pressed={statusFilter === 'all'} onClick={() => { setStatusFilter('all'); }}>
                      Todos ({allRecords.length})
                    </button>
                    <button type="button" aria-pressed={statusFilter === 'draft'} onClick={() => { setStatusFilter('draft'); }}>
                      Rascunhos ({allDrafts.length})
                    </button>
                    <button type="button" aria-pressed={statusFilter === 'published'} onClick={() => { setStatusFilter('published'); }}>
                      Publicados ({allPublished.length})
                    </button>
                  </div>

                  <label className="compendium-search-field">
                    <span className="sr-only">Buscar no homebrew</span>
                    <div className="compendium-search-box">
                      <Icon name="search" className="compendium-search-icon" />
                      <input
                        type="search"
                        placeholder="Filtrar por nome…"
                        value={search}
                        onChange={event => { setSearch(event.target.value); }}
                      />
                      {search && (
                        <button
                          type="button"
                          className="compendium-search-clear"
                          aria-label="Limpar busca de homebrew"
                          onClick={() => { setSearch(''); }}
                        >
                          <Icon name="xmark" />
                        </button>
                      )}
                    </div>
                  </label>

                  <select
                    aria-label="Filtrar por tipo"
                    value={kindFilter}
                    onChange={event => { setKindFilter(event.target.value as ContentKind | 'all'); }}
                  >
                    <option value="all">Todos os tipos ({allRecords.length})</option>
                    {KIND_ORDER.map(meta => {
                      const count = countsByKind.get(meta.kind) ?? 0;
                      if (count === 0) return null;
                      return (
                        <option key={meta.kind} value={meta.kind}>
                          {meta.plural} ({count})
                        </option>
                      );
                    })}
                  </select>
                </div>

                {filteredGroups.length === 0 ? (
                  <div className="compendium-empty-card">
                    <strong>Nenhuma entrada encontrada</strong>
                    <p>Nenhuma entrada homebrew corresponde aos filtros atuais.</p>
                    {hasActiveFilters && (
                      <button
                        type="button"
                        className="secondary small"
                        onClick={() => {
                          setStatusFilter('all');
                          setKindFilter('all');
                          setSearch('');
                        }}
                      >
                        Limpar filtros
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="stack" style={{ gap: '1.25rem' }}>
                    {filteredGroups.map(({ meta, entries }) => (
                      <section key={meta.kind} className="homebrew-group" aria-label={meta.plural}>
                        <div className="homebrew-group-header">
                          <h4>
                            <Icon name={meta.icon} />
                            {meta.plural}
                            <span className="compendium-count-pill">{entries.length}</span>
                          </h4>
                          <button
                            type="button"
                            className="secondary small"
                            aria-label={`Criar ${meta.singular.toLowerCase()}`}
                            onClick={() => { openCreatorFor(meta.kind); }}
                          >
                            <Icon name="plus" /> Novo
                          </button>
                        </div>

                        <ul className="homebrew-grid">
                          {entries.map(record => {
                            const isDraft = record.status === 'draft';
                            const isItem = record.kind === 'item';
                            const itemPublishValid = isItem && isDraft
                              ? PublishedItemDefinitionSchema.safeParse(record.definition).success
                              : true;

                            return (
                              <li
                                key={record.id}
                                className="homebrew-item-card"
                                data-status={record.status}
                                title="Clique duas vezes ou use o botão direito para abrir a ficha."
                                onDoubleClick={() => { openRecordEditor(record); }}
                                onContextMenu={event => {
                                  event.preventDefault();
                                  const items: ContextMenuItem[] = [];
                                  if (isItem) {
                                    if (isDraft) {
                                      items.push(
                                        { id: 'detail', label: 'Detalhes (editar ficha)', icon: 'book-open', disabled: sheetBusy, onSelect: () => { openRecordEditor(record); } },
                                        { id: 'rules', label: 'Editar regras', icon: 'gear', disabled: sheetBusy, onSelect: () => { setOpenContentId(record.id); } },
                                        {
                                          id: 'publish', label: 'Publicar', icon: 'upload', disabled: sheetBusy || !itemPublishValid || atItemPublishLimit,
                                          onSelect: () => {
                                            confirmThen(
                                              { title: 'Publicar esta revisão?', detail: 'O item entra no compêndio da campanha e fica visível para os jogadores.', action: 'Publicar' },
                                              () => void runIntent({ kind: 'item_definition.publish', data: { draftId: record.id, expectedRevision: record.revision } }),
                                            );
                                          },
                                        },
                                        {
                                          id: 'remove', label: 'Excluir rascunho', icon: 'trash-can', danger: true, disabled: sheetBusy,
                                          onSelect: () => {
                                            confirmThen(
                                              { title: 'Excluir este rascunho?', action: 'Excluir', danger: true },
                                              () => void runIntent({ kind: 'item_definition.remove', data: { draftId: record.id, expectedRevision: record.revision } }),
                                            );
                                          },
                                        },
                                      );
                                    } else {
                                      items.push(
                                        { id: 'detail', label: 'Detalhes (ver ficha)', icon: 'book-open', disabled: sheetBusy, onSelect: () => { setEditPublishedItem(false); setSelectedItemId(record.id); } },
                                        { id: 'text', label: 'Revisar texto', icon: 'feather-pointed', disabled: sheetBusy, onSelect: () => { setEditPublishedItem(true); setSelectedItemId(record.id); } },
                                        { id: 'rules', label: 'Editar regras', icon: 'gear', disabled: sheetBusy, onSelect: () => { setOpenContentId(record.id); } },
                                        {
                                          id: 'fork', label: 'Copiar para rascunho', icon: 'copy', disabled: sheetBusy || atItemDraftLimit,
                                          onSelect: () => {
                                            confirmThen(
                                              { title: 'Copiar para um rascunho?', detail: 'A cópia é privada e ganha novo identificador. O item original e as cópias nos inventários não mudam.', action: 'Copiar' },
                                              () => void runIntent({ kind: 'item_definition.fork', data: { publishedId: record.id, expectedRevision: record.revision } }),
                                            );
                                          },
                                        },
                                      );
                                    }
                                  } else if (isDraft) {
                                    items.push(
                                      { id: 'detail', label: 'Detalhes (editar ficha)', icon: 'book-open', disabled: sheetBusy, onSelect: () => { setOpenContentId(record.id); } },
                                      {
                                        id: 'publish', label: 'Publicar', icon: 'upload', disabled: sheetBusy,
                                        onSelect: () => {
                                          confirmThen(
                                            { title: 'Publicar esta entrada?', detail: 'Ela entra no compêndio da campanha e fica visível para os jogadores.', action: 'Publicar' },
                                            () => void runIntent({ kind: 'content.publish', data: { id: record.id, expectedRevision: record.revision } }),
                                          );
                                        },
                                      },
                                      {
                                        id: 'remove', label: 'Excluir rascunho', icon: 'trash-can', danger: true, disabled: sheetBusy,
                                        onSelect: () => {
                                          confirmThen(
                                            { title: 'Excluir este rascunho?', action: 'Excluir', danger: true },
                                            () => void runIntent({ kind: 'content.remove', data: { id: record.id, expectedRevision: record.revision } }),
                                          );
                                        },
                                      },
                                    );
                                  } else {
                                    items.push(
                                      { id: 'detail', label: 'Detalhes (abrir ficha)', icon: 'book-open', disabled: sheetBusy, onSelect: () => { setOpenContentId(record.id); } },
                                    );
                                  }
                                  setMenu({ x: event.clientX, y: event.clientY, label: `Ações: ${record.definition.name}`, items });
                                }}
                              >
                                <div className="homebrew-item-head">
                                  <span className={`compendium-card-token${record.kind === 'creature' ? ' round' : ''}`} aria-hidden="true">
                                    <Icon name={meta.icon} />
                                  </span>
                                  <div className="homebrew-item-title">
                                    <strong>{record.definition.name}</strong>
                                    <div className="homebrew-item-meta">
                                      <span className={`status-pill ${isDraft ? 'draft' : 'published'}`}>
                                        {isDraft ? 'Rascunho' : 'Publicado'}
                                      </span>
                                      <span>revisão {record.revision}</span>
                                      {isItem && isDraft && !itemPublishValid && (
                                        <span className="status-pill warning">Publicação indisponível</span>
                                      )}
                                    </div>
                                  </div>
                                </div>

                                <div className="homebrew-item-actions">
                                  {isItem ? (
                                    isDraft ? (
                                      <>
                                        <button
                                          type="button"
                                          className="secondary small"
                                          disabled={sheetBusy}
                                          aria-label={`Editar ficha: ${record.definition.name}`}
                                          onClick={() => { openRecordEditor(record); }}
                                        >
                                          Editar ficha
                                        </button>
                                        <button type="button" className="secondary small" disabled={sheetBusy}
                                          aria-label={`Editar regras: ${record.definition.name}`} onClick={() => { setOpenContentId(record.id); }}>
                                          Editar regras
                                        </button>
                                        <button
                                          type="button"
                                          className="small"
                                          disabled={sheetBusy || !itemPublishValid || atItemPublishLimit}
                                          aria-label={`Publicar: ${record.definition.name}`}
                                          onClick={() => {
                                            confirmThen(
                                              {
                                                title: 'Publicar esta revisão?',
                                                detail: 'O item entra no compêndio da campanha e fica visível para os jogadores.',
                                                action: 'Publicar',
                                              },
                                              () => void runIntent({
                                                kind: 'item_definition.publish',
                                                data: { draftId: record.id, expectedRevision: record.revision },
                                              }),
                                            );
                                          }}
                                        >
                                          Publicar
                                        </button>
                                        <button
                                          type="button"
                                          className="secondary small danger"
                                          disabled={sheetBusy}
                                          aria-label={`Excluir: ${record.definition.name}`}
                                          onClick={() => {
                                            confirmThen(
                                              { title: 'Excluir este rascunho?', action: 'Excluir', danger: true },
                                              () => void runIntent({
                                                kind: 'item_definition.remove',
                                                data: { draftId: record.id, expectedRevision: record.revision },
                                              }),
                                            );
                                          }}
                                        >
                                          Excluir
                                        </button>
                                      </>
                                    ) : (
                                      <>
                                        <button
                                          type="button"
                                          className="secondary small"
                                          disabled={sheetBusy}
                                          aria-label={`Ver ficha: ${record.definition.name}`}
                                          onClick={() => {
                                            setEditPublishedItem(false);
                                            setSelectedItemId(record.id);
                                          }}
                                        >
                                          Ver ficha
                                        </button>
                                        <button
                                          type="button"
                                          className="secondary small"
                                          disabled={sheetBusy}
                                          aria-label={`Revisar texto: ${record.definition.name}`}
                                          onClick={() => {
                                            setEditPublishedItem(true);
                                            setSelectedItemId(record.id);
                                          }}
                                        >
                                          Revisar texto
                                        </button>
                                        <button
                                          type="button"
                                          className="secondary small"
                                          disabled={sheetBusy}
                                          aria-label={`Editar regras: ${record.definition.name}`}
                                          onClick={() => { setOpenContentId(record.id); }}
                                        >
                                          Editar regras
                                        </button>
                                        <button
                                          type="button"
                                          className="secondary small"
                                          disabled={sheetBusy || atItemDraftLimit}
                                          aria-label={`Copiar para rascunho: ${record.definition.name}`}
                                          onClick={() => {
                                            confirmThen(
                                              {
                                                title: 'Copiar para um rascunho?',
                                                detail: 'A cópia é privada e ganha novo identificador. O item original e as cópias nos inventários não mudam.',
                                                action: 'Copiar',
                                              },
                                              () => void runIntent({
                                                kind: 'item_definition.fork',
                                                data: { publishedId: record.id, expectedRevision: record.revision },
                                              }),
                                            );
                                          }}
                                        >
                                          Copiar
                                        </button>
                                      </>
                                    )
                                  ) : isDraft ? (
                                    <>
                                      <button
                                        type="button"
                                        className="secondary small"
                                        disabled={sheetBusy}
                                        aria-label={`Editar: ${record.definition.name}`}
                                        onClick={() => { setOpenContentId(record.id); }}
                                      >
                                        Editar
                                      </button>
                                      <button
                                        type="button"
                                        className="small"
                                        disabled={sheetBusy}
                                        aria-label={`Publicar: ${record.definition.name}`}
                                        onClick={() => {
                                          confirmThen(
                                            {
                                              title: 'Publicar esta entrada?',
                                              detail: 'Ela entra no compêndio da campanha e fica visível para os jogadores.',
                                              action: 'Publicar',
                                            },
                                            () => void runIntent({
                                              kind: 'content.publish',
                                              data: { id: record.id, expectedRevision: record.revision },
                                            }),
                                          );
                                        }}
                                      >
                                        Publicar
                                      </button>
                                      <button
                                        type="button"
                                        className="secondary small danger"
                                        disabled={sheetBusy}
                                        aria-label={`Excluir: ${record.definition.name}`}
                                        onClick={() => {
                                          confirmThen(
                                            { title: 'Excluir este rascunho?', action: 'Excluir', danger: true },
                                            () => void runIntent({
                                              kind: 'content.remove',
                                              data: { id: record.id, expectedRevision: record.revision },
                                            }),
                                          );
                                        }}
                                      >
                                        Excluir
                                      </button>
                                    </>
                                  ) : (
                                    <button
                                      type="button"
                                      className="secondary small"
                                      disabled={sheetBusy}
                                      aria-label={`Abrir: ${record.definition.name}`}
                                      onClick={() => { setOpenContentId(record.id); }}
                                    >
                                      Abrir
                                    </button>
                                  )}
                                </div>
                              </li>
                            );
                          })}
                        </ul>
                      </section>
                    ))}
                  </div>
                )}
              </div>
            )
          )}

          {section === 'create' && (
            <HomebrewCreator
              kind={creatorKind}
              onChangeKind={setCreatorKind}
              atItemDraftLimit={atItemDraftLimit}
              blocked={sheetBusy}
              onCreated={created => {
                setRecentCreated(created);
                if (statusFilter === 'published') setStatusFilter('all');
                if (kindFilter !== 'all' && kindFilter !== created.kind) setKindFilter('all');
              }}
            />
          )}

          {section === 'batch' && (
            <BatchContentPublish key={'batch-publish:' + view.state.campaign.id} records={allRecords} />
          )}

          {section === 'effects' && (
            <div className="compendium-card homebrew-effects-card">
              <div className="compendium-card-header">
                <h4><Icon name="sparkles" /> Efeitos visuais e sonoros</h4>
              </div>
              <p className="hint" style={{ margin: 0 }}>
                Crie animações de golpes, projéteis e áreas, importe sons curtos e vincule a magias ou armas da campanha sem alterar o SRD.
              </p>
              <div className="import-summary-chips">
                <span className="status-pill neutral">{effectCount} {effectCount === 1 ? 'efeito salvo' : 'efeitos salvos'}</span>
                <span className="status-pill neutral">{soundCount} {soundCount === 1 ? 'som importado' : 'sons importados'}</span>
              </div>
              <div>
                <EffectStudioButton view={view} />
              </div>
            </div>
          )}
        </SettingsWindow>,
        document.body,
      )}

      {itemSheetRecord && createPortal(
        <TidySettingsScope scope={{ campaignId: view.state.campaign.id, playerId: view.info.playerId }}>
          <TidyItemSheet
            key={itemSheetRecord.id}
            item={toTidyDefinition(itemSheetRecord)}
            canEdit={itemDraftRecord !== undefined || editPublishedItem}
            {...(itemDraftRecord || editPublishedItem ? { definitionCommit: { revision: itemSheetRecord.revision, save: saveItemSheet } } : {})}
            instancePanel={itemDraftRecord
              ? <p className="hint">{ITEM_INSTANCE_HINT_DRAFT}</p>
              : <p className="hint">{editPublishedItem ? 'Revise apenas nome e descrição. Alterações mecânicas exigem uma cópia como rascunho.' : 'Definição publicada; somente leitura.'}</p>}
            onClose={() => {
              if (!pending.current) {
                setSelectedItemId(null);
                setEditPublishedItem(false);
              }
            }}
          />
        </TidySettingsScope>,
        document.body,
      )}

      {showContentSheet && openContentRecord && openContentEditor && createPortal(
        <TidySettingsScope scope={{ campaignId: view.state.campaign.id, playerId: view.info.playerId }}>
          <ContentSheet
            key={openContentRecord.id}
            view={view}
            record={openContentRecord}
            editor={isItemRulesEdit ? ITEM_EDITOR : openContentEditor}
            refs={refs}
            onClose={() => { setOpenContentId(null); }}
          />
        </TidySettingsScope>,
        document.body,
      )}

      <EntryContextMenu state={menu} onClose={() => { setMenu(null); }} />
    </>
  );
}
