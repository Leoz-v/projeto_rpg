import { useState } from 'react';
import { formatVisionSummary } from '../lighting-hud-helpers';
import { CONDITION_LABEL, DAMAGE_LABEL, nameOf, SENSE_LABEL, signed } from '../sheet-labels';
import type { TidyCharacterContext, TidySidebarTabId } from './types';

interface TidySidebarProps {
  ctx: TidyCharacterContext;
  expanded: boolean;
}

function proficiencyIcon(level: 'none' | 'half' | 'proficient' | 'expertise'): {
  icon: string;
  label: string;
  cls: string;
} {
  switch (level) {
    case 'expertise':
      return { icon: 'fas fa-angles-up', label: 'Especialização', cls: 'expert' };
    case 'proficient':
      return { icon: 'fas fa-circle', label: 'Proficiente', cls: 'proficient' };
    case 'half':
      return { icon: 'fas fa-circle-half-stroke', label: 'Meia proficiência', cls: 'half' };
    default:
      return { icon: 'far fa-circle', label: 'Sem proficiência', cls: 'none' };
  }
}

function TraitPillList({
  icon,
  label,
  items,
}: {
  icon: string;
  label: string;
  items: readonly string[];
}) {
  if (items.length === 0) return null;
  return (
    <div className="list-entry">
      <div className="list-label flexrow">
        <h4 className="font-weight-label">
          <i className={icon} /> {label}
        </h4>
      </div>
      <div className="list-content">
        <div className="list-values">
          <ul className="pills">
            {items.map((item) => (
              <li key={item} className="pill pill-medium trait-pill">
                <span className="label font-label-medium">{item}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}

export function TidySidebar({ ctx, expanded }: TidySidebarProps) {
  const [sidebarTab, setSidebarTab] = useState<TidySidebarTabId>('skills');
  const [onlyProficient, setOnlyProficient] = useState(false);

  const { sheet, sheetView, canEdit, actions, setDetail } = ctx;
  const { names } = sheetView;
  const visibleSkills = onlyProficient
    ? ctx.skills.filter((s) => s.proficiency !== 'none')
    : ctx.skills;

  const visionLines = formatVisionSummary(sheet.vision);
  const { defenses, proficiencies } = sheet;

  const favoriteAttacks = sheet.attacks.filter((a) => ctx.favorites.has(`attack:${a.instanceId}`));
  const favoriteItems = sheet.inventory.filter((i) => ctx.favorites.has(`item:${i.instanceId}`));
  const favoriteFeatures = sheet.features.filter((f) => ctx.favorites.has(`feature:${f.source.id}:${f.feature.id}`));

  return (
    <div className={`sidebar flexcol${expanded ? ' expanded' : ''}`} data-tidy-sheet-part="sidebar-container">
      <div className="sidebar-header" data-tidy-sheet-part="sidebar-header">
        <div className="flexrow">
          <div className="sidebar-tab-strip button-group wrap flexrow flex1" role="tablist" aria-label="Barra lateral">
            <button
              type="button"
              role="tab"
              aria-selected={sidebarTab === 'skills'}
              className={`button button-secondary button-toggle${sidebarTab === 'skills' ? ' active' : ''}`}
              onClick={() => {
                setSidebarTab('skills');
              }}
            >
              Perícias
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={sidebarTab === 'traits'}
              className={`button button-secondary button-toggle${sidebarTab === 'traits' ? ' active' : ''}`}
              onClick={() => {
                setSidebarTab('traits');
              }}
            >
              Traços
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={sidebarTab === 'favorites'}
              className={`button button-secondary button-toggle${sidebarTab === 'favorites' ? ' active' : ''}`}
              onClick={() => {
                setSidebarTab('favorites');
              }}
            >
              <i className="fas fa-star" />
            </button>
          </div>
        </div>
      </div>

      <div className="sidebar-tab-contents flexcol" style={{ overflowY: 'auto', flex: '1 1 0%' }}>
        {sidebarTab === 'skills' && (
          <>
            <div className="skills card">
              <div className="card-header flexrow">
                <button
                  type="button"
                  className="unbutton flexrow flex1"
                  style={{ gap: '0.35rem', alignItems: 'center' }}
                  title={onlyProficient ? 'Mostrar todas as perícias' : 'Mostrar só perícias proficientes'}
                  onClick={() => {
                    setOnlyProficient((v) => !v);
                  }}
                >
                  <h3>
                    <i className="fas fa-briefcase" /> Perícias
                  </h3>
                  <i className={`fas fa-chevron-${onlyProficient ? 'right' : 'down'} font-default-small color-text-lighter`} />
                </button>
                <span className="legend font-label-small color-text-lighter">Mod / Pass.</span>
              </div>

              <ul className="skill-list unlist use-ability-list" data-tidy-sheet-part="skills-list">
                {visibleSkills.map((skill) => {
                  const prof = proficiencyIcon(skill.proficiency);
                  return (
                    <li key={skill.key} className="skill-list-item aux-config" data-key={skill.key}>
                      <span
                        className={`proficiency-icon ${prof.cls}`}
                        title={prof.label}
                        style={{
                          width: '1rem',
                          textAlign: 'center',
                          fontSize: '0.7rem',
                          color:
                            skill.proficiency === 'none'
                              ? 'var(--t5e-color-text-lightest)'
                              : 'var(--t5e-color-gold)',
                        }}
                      >
                        <i className={prof.icon} />
                      </span>
                      <span className="skill-ability font-label-medium color-text-gold-emphasis">
                        {skill.abilityAbbr}
                      </span>
                      <button
                        type="button"
                        className="button button-borderless use-ability-roll-button"
                        disabled={!canEdit}
                        title={`Rolar ${skill.label} (clique direito para ver a conta)`}
                        onClick={() => {
                          actions.rollSkill(skill.key);
                        }}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          setDetail({ title: skill.label, stat: skill.stat, signedTotal: true });
                        }}
                      >
                        {skill.label}
                      </button>
                      <button
                        type="button"
                        className="modifier unbutton"
                        title="Ver a conta"
                        onClick={() => {
                          setDetail({ title: skill.label, stat: skill.stat, signedTotal: true });
                        }}
                      >
                        <span className="color-text-lightest font-label-medium">{skill.modifier.sign}</span>
                        <span className="font-data-medium">{skill.modifier.value}</span>
                      </button>
                      <span className="passive color-text-lighter" title={`Passiva: ${skill.passive}`}>
                        {skill.passive}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>

            {proficiencies.tools.length > 0 && (
              <div className="tools card" style={{ marginTop: '0.5rem' }}>
                <div className="card-header flexrow">
                  <h3>
                    <i className="fas fa-hammer" /> Ferramentas
                  </h3>
                </div>
                <ul className="unlist use-ability-list">
                  {proficiencies.tools.map((tool) => (
                    <li key={tool.id} className="skill-list-item">
                      <span
                        style={{
                          width: '1rem',
                          textAlign: 'center',
                          fontSize: '0.7rem',
                          color: 'var(--t5e-color-gold)',
                        }}
                        title={tool.level === 'expertise' ? 'Especialização' : 'Proficiente'}
                      >
                        <i className={tool.level === 'expertise' ? 'fas fa-angles-up' : 'fas fa-circle'} />
                      </span>
                      <span className="flex1 font-default-medium">{nameOf(tool.id, names)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}

        {sidebarTab === 'traits' && (
          <div className="list traits">
            <TraitPillList icon="fas fa-eye" label="Visão" items={visionLines} />
            <TraitPillList
              icon="fas fa-binoculars"
              label="Sentidos"
              items={sheet.senses.map((s) => `${SENSE_LABEL[s.sense]} ${s.range} ft`)}
            />
            <TraitPillList
              icon="fas fa-shield-halved"
              label="Resistências"
              items={defenses.resistances.map((r) => DAMAGE_LABEL[r.damageType])}
            />
            <TraitPillList
              icon="fas fa-shield"
              label="Imunidades"
              items={[
                ...defenses.damageImmunities.map((r) => DAMAGE_LABEL[r.damageType]),
                ...defenses.conditionImmunities.map((c) => CONDITION_LABEL[c.condition]),
              ]}
            />
            <TraitPillList
              icon="fas fa-heart-crack"
              label="Vulnerabilidades"
              items={defenses.vulnerabilities.map((r) => DAMAGE_LABEL[r.damageType])}
            />
            <TraitPillList
              icon="fas fa-vest"
              label="Armaduras"
              items={proficiencies.armor.map((id) => nameOf(id, names))}
            />
            <TraitPillList
              icon="fas fa-gavel"
              label="Armas"
              items={proficiencies.weapons.map((id) => nameOf(id, names))}
            />
            <TraitPillList
              icon="fas fa-award"
              label="Maestrias"
              items={sheet.weaponMasteries.map((id) => nameOf(id, names))}
            />
            <TraitPillList
              icon="fas fa-comments"
              label="Idiomas"
              items={proficiencies.languages.map((id) => nameOf(id, names))}
            />
            <TraitPillList
              icon="fas fa-star"
              label="Talentos"
              items={sheet.feats.map((f) => f.source.name)}
            />
          </div>
        )}

        {sidebarTab === 'favorites' && (
          <div className="list favorites" style={{ padding: '0.25rem 0.5rem' }}>
            {favoriteAttacks.length === 0 && favoriteItems.length === 0 && favoriteFeatures.length === 0 ? (
              <p className="color-text-lighter font-default-small" style={{ padding: '0.5rem' }}>
                Clique na estrela em ataques, itens ou características para fixá-los aqui.
                {/* TODO(projeto_rpg): Persist favorites on Host once character flags exist in protocol. */}
              </p>
            ) : (
              <ul className="unlist" style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                {favoriteAttacks.map((a) => (
                  <li key={`fav-atk-${a.instanceId}`} className="flexrow" style={{ gap: '0.35rem' }}>
                    <button
                      type="button"
                      className="button button-secondary flex1"
                      style={{ justifyContent: 'space-between' }}
                      disabled={!ctx.roller}
                      onClick={() => {
                        ctx.roller?.attack(a);
                      }}
                    >
                      <span>
                        <i className="fas fa-sword" /> {a.name}
                      </span>
                      <strong>{signed(a.attack.total)}</strong>
                    </button>
                  </li>
                ))}
                {favoriteItems.map((item) => (
                  <li key={`fav-item-${item.instanceId}`} className="flexrow" style={{ gap: '0.35rem' }}>
                    <span className="pill pill-medium flex1">
                      <i className="fas fa-box-open" /> {item.name} ×{item.quantity}
                    </span>
                  </li>
                ))}
                {favoriteFeatures.map((f, idx) => (
                  <li key={`fav-feat-${f.source.id}-${f.feature.id}-${idx}`} className="flexrow" style={{ gap: '0.35rem' }}>
                    <button
                      type="button"
                      className="button button-secondary flex1"
                      style={{ justifyContent: 'flex-start' }}
                      onClick={() => {
                        setDetail({ title: f.feature.name, text: f.feature.description });
                      }}
                    >
                      <i className="fas fa-star" /> {f.feature.name}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
