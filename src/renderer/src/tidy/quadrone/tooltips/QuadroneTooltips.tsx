import { signed } from '../labels';
import { capacityPresentation } from '../sheets/container-capacity';

/**
 * 1-to-1 React ports of all 10 specialized Quadrone tooltip components from `src/tooltips/*.svelte`.
 */

export function AttunementSummaryTooltip({
  attunedItems,
  max,
  used = attunedItems.length,
}: {
  attunedItems: readonly { id: string; name: string }[];
  max: number;
  used?: number;
}) {
  return (
    <div className="document-list-summary-tooltip">
      <h3 className="font-title-small">
        Itens Sintonizados ({used}/{max})
      </h3>
      <hr />
      {attunedItems.length === 0 ? (
        <span className="font-default-small color-text-lighter">{used > 0 ? "Nomes dos itens não disponibilizados pelo Host." : "Nenhum item sintonizado."}</span>
      ) : (
        <ul className="unlist tooltip-list">
          {attunedItems.map((item) => (
            <li key={item.id} className="image-and-name">
              <i className="fas fa-sun color-text-gold" aria-hidden="true" />
              <div className="item-name truncate">{item.name}</div>
            </li>
          ))}
        </ul>
      )}
      {attunedItems.length > 0 && used !== attunedItems.length && <div className="font-default-small color-text-lighter">A lista disponível não corresponde ao total informado pelo Host.</div>}
    </div>
  );
}

export function ContainerCapacityTooltip({
  value,
  max,
  units,
  capacityType,
  itemCount,
  unknownItems,
  coinWeight,
}: {
  value?: number;
  max: number;
  units: string;
  capacityType?: 'weight' | 'items';
  itemCount?: number;
  unknownItems?: number;
  coinWeight?: number;
}) {
  const capacity = { ...(value === undefined ? {} : { value }), max, units, type: capacityType ?? (units === 'itens' ? 'items' as const : 'weight' as const), ...(unknownItems === undefined ? {} : { unknownItems }), ...(coinWeight === undefined ? {} : { coinWeight }) };
  const display = capacityPresentation(capacity);
  return (
    <div className="container-capacity-tooltip">
      <h3 className="font-title-small">
        Capacidade do Recipiente
      </h3>
      <hr />
      {display && <div className="label flexrow"><i className={capacity.type === 'weight' ? 'fas fa-weight-hanging text-label-icon' : 'fas fa-box text-label-icon'} aria-hidden="true" /><span className="row"><span className="value font-weight-label">{display.current}</span><span className="separator">/</span><span className="max color-text-default">{display.maximum}</span></span><span className="units color-text-lightest">{display.units}</span></div>}
      {display && <div className="font-default-small color-text-lighter">{display.usageLabel}{display.severity === 'exceeded' && max !== 0 ? ' (acima da capacidade)' : ''}</div>}
      {display?.note && <div className="font-default-small color-text-lighter">{display.note}</div>}
      {coinWeight !== undefined && Number.isFinite(coinWeight) && coinWeight >= 0 && <div className="font-default-small color-text-lighter">Peso das moedas: {coinWeight.toLocaleString('pt-BR', { maximumFractionDigits: 2 })} lb</div>}
      {itemCount !== undefined && <div className="font-default-small color-text-lighter">Entradas armazenadas: {itemCount}</div>}
    </div>
  );
}

export function GroupAbilityTooltip({
  abilityLabel,
  members,
}: {
  abilityLabel: string;
  members: readonly { id: string; name: string; score?: number; mod?: number; save?: number; proficient?: boolean; image?: string | null }[];
}) {
  const highest = highestKnown(members.map(m => m.mod));
  return <div className="document-list-summary-tooltip group-tooltip">
    <h3 className="font-title-medium color-text-default">{abilityLabel}</h3>
    <hr />
    <ul className="group-ability-grid unlist">
      <li className="group-tooltip-header">
        <div /><div /><div className="text-align-right font-label-small">Mod.</div><div />
        <div className="text-align-right font-label-small">Salv.</div><div className="text-align-right font-label-small">Prof.</div>
      </li>
      {members.map(m => <li key={m.id}>
        <GroupTooltipPortrait image={m.image} />
        <div className="item-name truncate">{m.name}</div>
        <div className="text-align-right">{m.mod !== undefined && m.mod === highest && <i className="fa-solid fa-award color-text-gold-emphasis highlighted" aria-label="Maior modificador conhecido" />} {formatKnownModifier(m.mod)}</div>
        <div className="text-align-right color-text-lightest">{m.score === undefined ? '—' : '(' + m.score + ')'}</div>
        <div className="text-align-right">{formatKnownModifier(m.save)}</div>
        <GroupTooltipProficiency value={m.proficient} />
      </li>)}
    </ul>
  </div>;
}

function highestKnown(values: readonly (number | undefined)[]): number | undefined {
  const known = values.filter((v): v is number => v !== undefined && Number.isFinite(v));
  return known.length ? Math.max(...known) : undefined;
}

function formatKnownModifier(value: number | undefined): string {
  return value === undefined || !Number.isFinite(value) ? '—' : signed(value);
}

function GroupTooltipPortrait({ image }: { image?: string | null }) {
  return <div className="item-image round">{image && <img src={image} alt="" />}</div>;
}

function GroupTooltipProficiency({ value }: { value?: boolean }) {
  return <div className="proficiency-pip-container text-align-right" title={value === undefined ? 'Proficiência desconhecida' : value ? 'Proficiente' : 'Não proficiente'}>
    {value === undefined ? '—' : value ? <i className="fa-solid fa-circle fa-fw" aria-label="Proficiente" /> : <i className="fa-regular fa-circle fa-fw" aria-label="Não proficiente" />}
  </div>;
}

export function GroupMemberHpTooltip({
  members,
}: {
  members: readonly { id: string; name: string; value: number; max: number; temp?: number }[];
}) {
  return (
    <div className="document-list-summary-tooltip group-tooltip">
      <h3 className="font-title-small">
        Pontos de Vida do Grupo
      </h3>
      <hr />
      <ul className="unlist tooltip-list">
        {members.map((m) => (
          <li key={m.id} className="flexrow tooltip-list-row">
            <span className="font-default-small">{m.name}</span>
            <span className="font-data-small">
              {m.value}/{m.max}
              {m.temp ? ` (+${m.temp})` : ''}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function GroupSkillTooltip({
  skillLabel,
  members,
}: {
  skillLabel: string;
  members: readonly { id: string; name: string; total?: number; passive?: number; proficient?: boolean; image?: string | null }[];
}) {
  const highest = highestKnown(members.map(m => m.total));
  return <div className="document-list-summary-tooltip group-tooltip">
    <h3 className="font-title-medium color-text-default">{skillLabel}</h3>
    <hr />
    <ul className="unlist">
      <li className="group-skill-grid group-tooltip-header">
        <div /><div /><div className="text-align-right font-label-small">Mod.</div>
        <div className="text-align-right font-label-small">Pass.</div><div className="text-align-right font-label-small">Prof.</div>
      </li>
      {members.map(m => <li key={m.id} className="group-skill-grid">
        <GroupTooltipPortrait image={m.image} />
        <div className="item-name truncate">{m.name}</div>
        <div className="text-align-right">{m.total !== undefined && m.total === highest && <i className="fa-solid fa-award color-text-gold-emphasis highlighted" aria-label="Maior modificador conhecido" />} {formatKnownModifier(m.total)}</div>
        <div className="text-align-right color-text-lighter">{m.passive ?? '—'}</div>
        <GroupTooltipProficiency value={m.proficient} />
      </li>)}
    </ul>
  </div>;
}

export function GroupToolTooltip({ toolLabel, members }: {
  toolLabel: string;
  members: readonly { id: string; name: string; image?: string | null; level?: string; modifier?: number }[];
}) {
  const highest = highestKnown(members.map(m => m.modifier));
  return <div className="document-list-summary-tooltip group-tooltip">
    <h3 className="font-title-medium color-text-default">{toolLabel}</h3><hr />
    <ul className="unlist">
      <li className="group-tool-grid group-tooltip-header">
        <div /><div /><div className="text-align-right font-label-small">Mod.</div><div className="text-align-right font-label-small">Prof.</div>
      </li>
      {members.map(m => <li key={m.id} className="group-tool-grid">
        <GroupTooltipPortrait image={m.image} /><div className="item-name truncate">{m.name}</div>
        <div className="text-align-right">{m.modifier !== undefined && m.modifier === highest && <i className="fa-solid fa-award highlighted" aria-label="Maior modificador conhecido" />} {formatKnownModifier(m.modifier)}</div>
        <div className="text-align-right color-text-gold">{m.level ?? '—'}</div>
      </li>)}
    </ul>
  </div>;
}

export function GroupTraitTooltip({ traitLabel, members }: {
  traitLabel: string;
  members: readonly { id: string; name: string; image?: string | null; value?: string; units?: string }[];
}) {
  return <div className="document-list-summary-tooltip group-tooltip">
    <h3 className="font-title-medium color-text-default">{traitLabel}</h3><hr />
    <ul className="unlist">
      {members.map(m => <li key={m.id} className="group-trait-grid">
        <GroupTooltipPortrait image={m.image} /><div className="item-name truncate">{m.name}</div>
        {m.value !== undefined && <div className="text-align-right"><span className="value font-label-medium color-text-default">{m.value}</span>{m.units && <span className="units font-body-medium color-text-lighter">{m.units}</span>}</div>}
      </li>)}
    </ul>
  </div>;
}

export function ListItemsTooltip({
  title,
  items,
}: {
  title: string;
  items: readonly { id: string; name: string; detail?: string }[];
}) {
  return (
    <div className="document-list-summary-tooltip">
      <h3 className="font-title-small">
        {title} ({items.length})
      </h3>
      <hr />
      <ul className="unlist tooltip-list">
        {items.map((item) => (
          <li key={item.id} className="flexrow tooltip-list-row">
            <span className="font-default-small">{item.name}</span>
            {item.detail && <span className="font-default-small color-text-lighter">{item.detail}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function OccupantSummaryTooltip({
  title,
  occupants,
  capacity,
}: {
  title: string;
  occupants: readonly { id: string; name: string; role?: string }[];
  capacity?: number;
}) {
  return (
    <div className="document-list-summary-tooltip occupant-summary-tooltip">
      <h3 className="font-title-small">
        {title} ({occupants.length}
        {capacity !== undefined ? `/${capacity}` : ''})
      </h3>
      <hr />
      {occupants.length === 0 ? (
        <span className="font-default-small color-text-lighter">Nenhum ocupante.</span>
      ) : (
        <ul className="unlist tooltip-list">
          {occupants.map((occ) => (
            <li key={occ.id} className="flexrow tooltip-list-row">
              <span className="font-default-small">{occ.name}</span>
              {occ.role && <span className="font-default-small color-text-lighter">{occ.role}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function WeightDistributionTooltip({
  entries,
  units = 'lb',
  total = entries.reduce((sum, e) => sum + e.weight, 0),
  partial = false,
  notices = [],
}: {
  entries: readonly { id: string; name: string; weight: number; max?: number; icon?: string }[];
  units?: string;
  total?: number;
  partial?: boolean;
  notices?: readonly string[];
}) {
  const format = (weight: number) => weight.toLocaleString('pt-BR', { maximumFractionDigits: 3 });
  return (
    <div className="document-list-summary-tooltip weight-distribution-tooltip">
      <h3 className="font-title-small">
        Distribuição de Peso ({format(total)}{partial ? '+' : ''} {units})
      </h3>
      <hr />
      <ul className="weight-distribution unlist">
        {entries.map((entry) => (
          <li key={entry.id}>
            <span className="label">{entry.icon && <i className={entry.icon + " color-text-lighter"} aria-hidden="true" />}<span className="truncate">{entry.name}</span></span>
            <span><span className="value">{format(entry.weight)}{entry.max !== undefined ? `/${format(entry.max)}` : ""}</span> <span className="units color-text-lighter">{units}</span></span>
          </li>
        ))}
      </ul>
      {notices.map(notice => <div key={notice} className="font-default-small color-text-lighter">{notice}</div>)}
    </div>
  );
}
