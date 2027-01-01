import { confirmThen } from '../store/confirm';
import { formatWeight, useMeasurements } from '../store/measurements';
import { InventoryLoad } from './InventoryLoad';
import { EncumbranceRuleControl } from './EncumbranceRuleControl';
import { ContainerManager } from './ContainerManager';
import { writeContainerDrag } from './container-drag';
import { type ReactNode, type SyntheticEvent, useEffect, useState } from 'react';
import type { DerivedSheet, InventoryLine } from 'rules-engine';
import { CONSUMABLE_TYPE_LABEL } from '../../../shared/consumable-presentation';
import { LOOT_TYPE_LABEL } from '../../../shared/loot-presentation';
import type { ItemSummary } from '../../../shared/ipc';
import { MAX_SERVICE_UNITS, type SessionCharacter, type SessionState } from '../../../shared/protocol';
import { sendIntent } from '../store/table';
import { ItemChargesControl } from './ItemCharges';
import { ItemUseForm } from './ItemUse';
import { costLabel, itemSearchHint, servicePriceLabel, serviceUnitLabel } from './Services';
import { SummonForm } from './Summons';
import { TrinketButton } from './Trinkets';
import { CraftingSection } from './Crafting';

/**
 * Inventário na ficha. A lista e o que está ativo vêm do motor (`sheet.inventory`);
 * cada mudança é um `Intent` ao Host. Regras que dependem da ficha (uma
 * armadura por vez, limite e restrição de sintonização) aparecem nas
 * pendências da ficha, sem bloquear.
 */

const COINS = [
  { key: 'pp', label: 'PL' },
  { key: 'gp', label: 'PO' },
  { key: 'ep', label: 'PE' },
  { key: 'sp', label: 'PP' },
  { key: 'cp', label: 'PC' },
] as const;

const RARITY: Record<string, string> = {
  common: 'comum',
  uncommon: 'incomum',
  rare: 'raro',
  very_rare: 'muito raro',
  legendary: 'lendário',
  artifact: 'artefato',
};

const KIND: Record<ItemSummary['kind'], string> = { weapon: 'arma', armor: 'armadura', tool: 'ferramenta', gear: 'equipamento', magic_item: 'item mágico' };

/** Itens que fazem sentido vestir ou empunhar. */
const canEquip = (line: InventoryLine): boolean => line.kind === 'weapon' || line.kind === 'armor' || line.kind === 'magic_item' || line.activities?.some(a => a.activation === 'equipped') === true;

function useItemSearch(query: string): ItemSummary[] {
  const [found, setFound] = useState<{ query: string; results: ItemSummary[] }>({ query: '', results: [] });
  const active = query.trim().length >= 2;
  useEffect(() => {
    if (!active) return;
    let current = true;
    const timer = setTimeout(() => {
      void window.vtt.searchItems(query).then((r) => {
        if (current) setFound({ query, results: r.ok ? r.value : [] });
      });
    }, 150);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [query, active]);
  return active && found.query === query ? found.results : [];
}

function Coins({ character, canEdit, onError }: { character: SessionCharacter; canEdit: boolean; onError: (m: string | null) => void }) {
  const saved = character.inventory.currency;
  const [draft, setDraft] = useState(saved);
  const [seen, setSeen] = useState(saved);
  // Moedas mudaram no Host (outra tela, o mestre): o rascunho acompanha.
  if (seen !== saved) {
    setSeen(saved);
    setDraft(saved);
  }
  const dirty = COINS.some(({ key }) => draft[key] !== saved[key]);
  const save = (e: SyntheticEvent): void => {
    e.preventDefault();
    void sendIntent({ kind: 'inventory.currency', data: { characterId: character.id, currency: draft } }).then(onError);
  };
  return (
    <form className="coins" onSubmit={save}>
      {COINS.map(({ key, label }) => (
        <label key={key}>
          {label}
          <input
            type="number"
            min={0}
            value={draft[key]}
            disabled={!canEdit}
            onChange={(e) => {
              const value = Math.max(0, Math.floor(Number(e.target.value) || 0));
              setDraft({ ...draft, [key]: value });
            }}
          />
        </label>
      ))}
      {canEdit && dirty && <button type="submit">Salvar moedas</button>}
    </form>
  );
}

function AddItem({ character, onError, isGm }: { character: SessionCharacter; onError: (m: string | null) => void; isGm: boolean }) {
  useMeasurements();
  const [query, setQuery] = useState('');
  const [item, setItem] = useState<ItemSummary | null>(null);
  const [variantId, setVariantId] = useState('');
  const [baseId, setBaseId] = useState('');
  const [spellId, setSpellId] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [conceal, setConceal] = useState(false);
  const [alias, setAlias] = useState('Item não identificado');
  const [alternateDescription, setAlternateDescription] = useState('');
  const results = useItemSearch(item ? '' : query);
  // Pergaminho: as magias do círculo da variante; a primeira vale até escolher outra.
  const spells = item?.variants.find((v) => v.id === variantId)?.spells ?? [];
  const scrollSpell = spells.find((s) => s.id === spellId) ?? spells[0];

  const choose = (found: ItemSummary): void => {
    setItem(found);
    setVariantId(found.variants[0]?.id ?? '');
    setBaseId(found.bases[0]?.id ?? '');
    setQuantity(1);
    setConceal(false); setAlias('Item não identificado'); setAlternateDescription('');
  };

  const add = (e: SyntheticEvent): void => {
    e.preventDefault();
    if (!item || (isGm && conceal && !item.service && !alias.trim())) return;
    // Serviço (nota 0130): paga em vez de guardar.
    if (item.service) {
      void sendIntent({ kind: 'inventory.pay', data: { characterId: character.id, itemId: item.id, quantity: Math.min(MAX_SERVICE_UNITS, quantity) } }).then((refused) => {
        onError(refused);
        if (!refused) {
          setItem(null);
          setQuery('');
        }
      });
      return;
    }
    void sendIntent({
      kind: 'inventory.add',
      data: {
        characterId: character.id,
        itemId: item.id,
        ...(item.variants.length > 0 ? { variantId } : {}),
        ...(scrollSpell ? { spellId: scrollSpell.id } : {}),
        ...(item.bases.length > 1 ? { baseItemId: baseId } : {}),
        ...(quantity > 1 ? { quantity } : {}),
        ...(isGm && conceal ? { identification: { identified: false, name: alias.trim(), description: alternateDescription } } : {}),
      },
    }).then((refused) => {
      onError(refused);
      if (!refused) {
        setItem(null);
        setQuery('');
      }
    });
  };

  return (
    <form className="add-item stack" onSubmit={add}>
      {item ? (
        <div className="chosen">
          <span>
            {item.name} <span className="hint">({[item.lootType ? LOOT_TYPE_LABEL[item.lootType] : item.consumableType ? CONSUMABLE_TYPE_LABEL[item.consumableType] : KIND[item.kind], ...(item.rarity ?? []).map((r) => RARITY[r] ?? r)].join(', ')})</span>
          </span>
          <button
            type="button"
            className="link"
            onClick={() => {
              setItem(null);
            }}
          >
            Trocar
          </button>
        </div>
      ) : (
        <label>
          Adicionar item do compêndio
          <input
            type="search"
            value={query}
            placeholder="ex.: longsword, potion, rope"
            onChange={(e) => {
              setQuery(e.target.value);
            }}
          />
        </label>
      )}
      {results.length > 0 && (
        <ul className="results">
          {results.map((r) => (
            <li key={r.id}>
              <button
                type="button"
                className="link"
                onClick={() => {
                  choose(r);
                }}
              >
                {r.name}
              </button>{' '}
              <span className="hint">
                {itemSearchHint(r, KIND[r.kind])}
                {r.attunement ? ', sintonização' : ''}
              </span>
            </li>
          ))}
        </ul>
      )}
      {item && isGm && !item.service && <div className="stack">
        <label className="check"><input type="checkbox" checked={conceal} onChange={event => { setConceal(event.target.checked); }} /> Adicionar como não identificado</label>
        {conceal && <><label>Nome não identificado<input required maxLength={100} value={alias} onChange={event => { setAlias(event.target.value); }} /></label>
          <label>Descrição não identificada<textarea rows={3} maxLength={4000} value={alternateDescription} onChange={event => { setAlternateDescription(event.target.value); }} /></label></>}
      </div>}
      {item && (
        <div className="row">
          {item.variants.length > 0 && (
            <label>
              Variante
              <select
                value={variantId}
                onChange={(e) => {
                  setVariantId(e.target.value);
                }}
              >
                {item.variants.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {scrollSpell && (
            <label>
              Magia
              <select
                value={scrollSpell.id}
                onChange={(e) => {
                  setSpellId(e.target.value);
                }}
              >
                {spells.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {item.bases.length > 1 && (
            <label>
              Item base
              <select
                value={baseId}
                onChange={(e) => {
                  setBaseId(e.target.value);
                }}
              >
                {item.bases.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="quantity">
            {item.service ? serviceUnitLabel(item.service.per) : 'Qtd.'}
            <input
              type="number"
              min={1}
              max={item.service ? MAX_SERVICE_UNITS : 9999}
              value={quantity}
              onChange={(e) => {
                setQuantity(Math.min(item.service ? MAX_SERVICE_UNITS : 9999, Math.max(1, Math.floor(Number(e.target.value) || 1))));
              }}
            />
          </label>
          {item.service && item.cost && <span className="hint">Total: {costLabel({ amount: item.cost.amount * quantity, coin: item.cost.coin })}</span>}
          <button type="submit">{item.service ? 'Pagar' : 'Adicionar'}</button>
        </div>
      )}
      {item?.service && item.cost && <p className="hint">{servicePriceLabel(item.cost, item.service.per)}. As moedas saem da bolsa, com troco; o serviço não vai para o inventário.</p>}
      {item?.mount && (
        <p className="hint">
          Montaria: o bloco é {item.mount.monsterName} no compêndio de monstros (o mestre cria o token pelo painel). Carga {formatWeight(item.mount.carryingCapacity)}; puxando um veículo, até cinco vezes isso.
        </p>
      )}
      {item?.attunementBy && <p className="hint">Sintonização {item.attunementBy}.</p>}
    </form>
  );
}

export function Inventory({ character, sheet, state, canEdit, scope, isGm = false, renderItemSheet, inheritCharacterTheme = false, artwork }: {
  character: SessionCharacter;
  sheet: DerivedSheet;
  state: SessionState;
  canEdit: boolean;
  scope: { campaignId: string; playerId: string };
  isGm?: boolean;
  artwork?: Readonly<Record<string, string>>;
  renderItemSheet?: (line: InventoryLine, onClose: () => void) => ReactNode;
  inheritCharacterTheme?: boolean;
}) {
  useMeasurements();
  const [inspectingId, setInspectingId] = useState<string | null>(null);
  const inspectedItem = sheet.inventory.find((line) => line.instanceId === inspectingId);
  const [usingId, setUsingId] = useState<string | null>(null);
  const [summoningId, setSummoningId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const id = character.id;
  const update = (line: InventoryLine, change: { equipped?: boolean; attuned?: boolean; quantity?: number; pact?: boolean }): void => {
    void sendIntent({ kind: 'inventory.update', data: { characterId: id, instanceId: line.instanceId, ...change } }).then(setError);
  };
  const remove = (line: InventoryLine, quantity?: number): void => {
    void sendIntent({ kind: 'inventory.remove', data: { characterId: id, instanceId: line.instanceId, ...(quantity !== undefined ? { quantity } : {}) } }).then(setError);
  };

  return (
    <section className="inventory" aria-label="Inventário">
      <div className="row inventory-heading">
        <h3>Inventário</h3>
        <span className={`hint${sheet.attunement.used > sheet.attunement.limit ? ' error' : ''}`}>
          Sintonizados: {sheet.attunement.used} de {sheet.attunement.limit}
        </span>
      </div>
      <InventoryLoad load={sheet.inventoryLoad} />
      {isGm && <EncumbranceRuleControl character={character} />}
      <Coins character={character} canEdit={canEdit} onError={setError} />
      <ContainerManager key={character.id} inheritCharacterTheme={inheritCharacterTheme} character={character} sheet={sheet} state={state} canEdit={canEdit} scope={scope} isGm={isGm} />
      {sheet.inventory.length === 0 ? (
        <p className="hint">Nenhum item.</p>
      ) : (
        <ul className="items">
          {sheet.inventory.map((line) => (
            <li key={line.instanceId} className={line.active ? 'active' : ''} draggable={canEdit && !state.combat && !character.form && !line.equipped && !line.attuned && sheet.pactWeapon?.instanceId !== line.instanceId} onDragStart={(event) => {
              if (!canEdit || state.combat || character.form || line.equipped || line.attuned || sheet.pactWeapon?.instanceId === line.instanceId) { event.preventDefault(); return; }
              writeContainerDrag(event.dataTransfer, { characterId: character.id, instanceId: line.instanceId, sourceId: null, quantity: line.quantity, kind: 'item' });
            }}>
              <span className="item-name">{artwork?.[line.instanceId] && <img className="compendium-entry-art" src={artwork[line.instanceId]} alt="" draggable={false} />}
                {renderItemSheet ? (
                  <button type="button" className="link" title="Abrir ficha do item" onClick={() => { setInspectingId(line.instanceId); }}>{line.name}</button>
                ) : line.name}
                {line.scroll?.spell != null && `: ${line.scroll.spell}`}
                {line.scroll?.problem !== undefined && <span className="tag">{line.scroll.problem}</span>}
                {line.scroll?.checkDc !== undefined && <span className="hint"> teste CD {line.scroll.checkDc}</span>}
                {line.quantity > 1 && <span className="hint"> × {line.quantity}</span>}
                <span className="hint" title="Peso da pilha"> · {line.totalWeight === undefined ? 'peso não informado' : formatWeight(line.totalWeight, undefined, 3)}</span>
                {(line.equipped || line.attuned) && !line.active && <span className="tag">sem efeito</span>}
              </span>
              {canEdit ? (
                <span className="item-actions">
                  {canEquip(line) && (
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={line.equipped}
                        onChange={(e) => {
                          update(line, { equipped: e.target.checked });
                        }}
                      />
                      equipado
                    </label>
                  )}
                  {line.requiresAttunement && (
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={line.attuned}
                        onChange={(e) => {
                          update(line, { attuned: e.target.checked });
                        }}
                      />
                      sintonizado
                    </label>
                  )}
                  {sheet.pactWeapon && line.kind === 'weapon' && (
                    <label className="check" title="Pacto da Lâmina: proficiência, o atributo do pacto e o tipo de dano à escolha (só arma corpo a corpo)">
                      <input
                        type="checkbox"
                        checked={sheet.pactWeapon.instanceId === line.instanceId}
                        onChange={(e) => {
                          update(line, { pact: e.target.checked });
                        }}
                      />
                      arma do pacto
                    </label>
                  )}
                  {line.scroll?.spell != null && (
                    <button
                      type="button"
                      className="link"
                      onClick={() => {
                        void sendIntent({ kind: 'item.read', data: { characterId: id, instanceId: line.instanceId } }).then(setError);
                      }}
                    >
                      ler
                    </button>
                  )}
                  {line.use && (
                    <button
                      type="button"
                      className="link"
                      onClick={() => {
                        setUsingId(usingId === line.instanceId ? null : line.instanceId);
                      }}
                    >
                      usar
                    </button>
                  )}
                  {line.summon && (
                    <button
                      type="button"
                      className="link"
                      onClick={() => {
                        setSummoningId(summoningId === line.instanceId ? null : line.instanceId);
                      }}
                    >
                      invocar
                    </button>
                  )}
                  {line.quantity > 1 && (
                    <button
                      type="button"
                      className="link"
                      onClick={() => {
                        remove(line, 1);
                      }}
                    >
                      −1
                    </button>
                  )}
                  <button
                    type="button"
                    className="link danger"
                    onClick={() => {
                      confirmThen({ title: `Remover ${line.name}${line.quantity > 1 ? ` (${line.quantity})` : ''}?`, action: 'Remover', danger: true }, () => { remove(line); });
                    }}
                  >
                    remover
                  </button>
                </span>
              ) : (
                <span className="hint">{[line.equipped ? 'equipado' : '', line.attuned ? 'sintonizado' : ''].filter(Boolean).join(', ')}</span>
              )}
              {canEdit && (line.charges || line.spells) && <ItemChargesControl character={character} line={line} charges={line.charges} />}
              {canEdit && line.summon && summoningId === line.instanceId && (
                <SummonForm
                  offer={line.summon}
                  label={line.name}
                  from={{ characterId: character.id, instanceId: line.instanceId }}
                  mapId={state.activeMapId}
                  onDone={() => {
                    setSummoningId(null);
                  }}
                />
              )}
              {canEdit && line.use && usingId === line.instanceId && (
                <ItemUseForm
                  character={character}
                  line={line}
                  use={line.use}
                  state={state}
                  onDone={() => {
                    setUsingId(null);
                  }}
                />
              )}
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {isGm && canEdit && <AddItem character={character} onError={setError} isGm={isGm} />}
      {canEdit && (
        <div className="row">
          <TrinketButton characterId={id} onError={setError} />
        </div>
      )}
      <CraftingSection character={character} sheet={sheet} state={state} canEdit={canEdit} onError={setError} />
      {inspectedItem && renderItemSheet?.(inspectedItem, () => { setInspectingId(null); })}
    </section>
  );
}
