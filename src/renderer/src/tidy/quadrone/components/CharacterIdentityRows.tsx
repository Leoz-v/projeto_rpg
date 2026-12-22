import { TooltipButton } from '../tooltips/TooltipButton';
import { Fragment, type ReactNode } from 'react';
import type { TidyCharacterContext } from '../types';
import type { ProgressionSourceKind } from '../host-api';
import { nameOf } from '../labels';
import { GameIcon } from './GameIcon';
import { LevelUpDropdown } from './LevelUpDropdown';

/** The host's chosen progression documents are catalog definitions, not
 * editable Foundry embedded items. Reuse the progression editor for changes. */
export function CharacterIdentityRows({ ctx }: { ctx: TidyCharacterContext }) {
  const { sheet, sheetView, character } = ctx;
  const canBuild = ctx.canEdit && ctx.unlocked && !!ctx.selectTab && !!ctx.slots.buildPanel;
  const editing = canBuild && ctx.unlocked;
  const sourceFor = (kind: ProgressionSourceKind, id: string) =>
    sheetView.progressionSources?.find(source => source.kind === kind && source.id === id);
  const labelFor = (kind: ProgressionSourceKind, id: string) => sourceFor(kind, id)?.name ?? nameOf(id, sheetView.names);
  const inspect = (kind: ProgressionSourceKind, id: string) => {
    const source = sourceFor(kind, id);
    if (canBuild && source && ctx.openProgression) {
      ctx.openProgression({ kind, id });
      return;
    }
    const description = source?.description ?? sheetView.details?.[id];
    const progression = source?.advancements.map(row => [`Nível ${row.level} · ${row.title}`, row.summary].filter(Boolean).join(': ')).join('\n');
    ctx.setDetail({
      title: labelFor(kind, id),
      text: [description, progression].filter(Boolean).join('\n\n') || 'Descrição não disponibilizada pelo Host.',
    });
  };
  const build = () => { if (canBuild) ctx.selectTab?.('features'); };
  const edit = (kind: ProgressionSourceKind, id: string) => {
    if (!editing) return;
    if (sourceFor(kind, id) && ctx.openProgression) ctx.openProgression({ kind, id });
    else build();
  };
  const controls = (kind: ProgressionSourceKind, id: string) => editing ? <div className="list-controls">
    <TooltipButton type="button" className="button button-borderless button-icon-only" data-action="editDocument"
      aria-label={`Configurar ${labelFor(kind, id)}`} title="Abrir progressão"
      onClick={() => edit(kind, id)}><i className="fa-solid fa-edit" aria-hidden="true" /></TooltipButton>
  </div> : null;
  const add = (kind: ProgressionSourceKind, title: string, primary = true) => canBuild
    ? <button type="button" className={`button ${primary ? 'button-primary' : 'button-secondary'}`}
        data-action="findItem" data-item-type={kind} onClick={build}>
        <i className="fa-solid fa-book-atlas" aria-hidden="true" /> {title}
      </button>
    : <span className="color-text-lighter">Não definido</span>;
  const link = (kind: ProgressionSourceKind, id: string, children?: ReactNode, nested = false) =>
    <a role="button" tabIndex={0} data-keyboard-focus="" className={`list-values ${kind === 'class' ? 'trait-class ' : ''}trait-item`}
      data-action="showDocument" aria-label={`Ver ${labelFor(kind, id)}`}
      onClick={() => inspect(kind, id)} onKeyDown={event => {
        if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); inspect(kind, id); }
      }}>
      {nested && <i className="sub-entry-icon fa-solid fa-arrow-turn-down-right color-text-lighter" aria-hidden="true" />}
      <span className="item-image-link">{sourceFor(kind, id)?.image
        ? <img className="item-image flex0" src={sourceFor(kind, id)?.image} alt="" draggable={false} />
        : <GameIcon name={kind === 'subclass' ? 'class' : kind} className="item-image flex0" />}</span>
      <span className="trait-name font-label-medium">{labelFor(kind, id)}</span>
      {children}
    </a>;
  const originalClass = character.steps?.find(step => step.kind === 'class_level')?.classId;
  return <>
    {sheet.classes.length === 0 && <div className="list-entry">
      <div className="list-label"><h4 className="font-weight-label">Classe</h4></div>
      <div className="list-content">{add('class', 'Adicionar classe')}</div>
    </div>}
    {sheet.classes.map((entry, index) => <Fragment key={entry.classId}>
      <div className="list-entry" role="listitem" data-item-id={entry.classId}>
        <div className="list-label">{index === 0 && <h4 className="font-weight-label">Classe</h4>}</div>
        <div className="list-content"><div className="class-item"><div className="flexrow">
          {link('class', entry.classId, <>
            {!ctx.unlocked && <><span className="divider-dot" /><span className="trait-class-level color-text-lighter font-label-medium">Nível</span>
              <span className="font-data-medium color-text-default">{entry.level}</span></>}
            {originalClass === entry.classId && <i className="flex0 fa-solid fa-chess-queen color-text-gold-emphasis icon-class-original"
              title="Classe inicial" aria-label="Classe inicial" />}
          </>)}
          {controls('class', entry.classId)}
          {!ctx.unlocked && <LevelUpDropdown ctx={ctx} entry={entry} />}
        </div>
        {ctx.unlocked && <LevelUpDropdown ctx={ctx} entry={entry} />}
      </div></div>
      </div>
      {entry.subclassId && <div className="list-entry list-sub-entry" role="listitem" data-item-id={entry.subclassId}>
        <div className="list-label" /><div className="list-content">
          {link('subclass', entry.subclassId, undefined, true)}{controls('subclass', entry.subclassId)}
        </div>
      </div>}
    </Fragment>)}
    {editing && sheet.classes.length > 0 && sheet.level < 20 && <div className="list-entry">
      <div className="list-label" /><div className="list-content">{add('class', 'Adicionar classe', false)}</div>
    </div>}
    {(['species', 'background'] as const).map(kind => {
      const id = kind === 'species' ? sheet.speciesId : sheet.backgroundId;
      const label = kind === 'species' ? 'Espécie' : 'Antecedente';
      return <div className="list-entry" role="listitem" key={kind} data-item-id={id}>
        <div className="list-label"><h4 className="font-weight-label">{label}</h4></div>
        <div className="list-content">{id ? <>{link(kind, id)}{controls(kind, id)}</>
          : add(kind, kind === 'species' ? 'Adicionar espécie' : 'Adicionar antecedente')}</div>
      </div>;
    })}
  </>;
}
