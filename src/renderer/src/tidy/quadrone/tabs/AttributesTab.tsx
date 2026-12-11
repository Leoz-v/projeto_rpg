import { useTabPanelAttributes } from '../components/TidyPersistentTab';
import { useTidyContextMenu } from '../context-menu/FloatingContextMenu';
import { buildFavoriteContextMenu } from '../context-menu/builders';
import { PinCard } from '../components/QuadronePrimitives';
import { useSheetPins } from '../features/sections-and-columns';
import { SavingThrowsCard } from '../components/SavingThrowsCard';
import { GoldHeaderUnderline } from '../components/GoldHeaderUnderline';
import { CharacterSkillsCards, CharacterTraitPills } from '../TidySidebar';
import type { TidyCharacterContext } from '../types';

/** CharacterAttributesTab.svelte / SavingThrowsCard.svelte, upstream f4e01c7daae07fd1c2fd3b0f3bcf578914a75835. */
export function AttributesTab({ ctx, onConfigureTraits }: { ctx: TidyCharacterContext; onConfigureTraits?: () => void }) {
  const panel = useTabPanelAttributes('attributes');
  const { character, theme } = ctx;
  const { openMenu } = useTidyContextMenu();
  const { pins, togglePin } = useSheetPins(character.id);


  return (
    <div {...panel}>
      <div className="tab-content">
        {/* Host-only pins remain available; not part of the native Attributes grid. */}
                  {pins.length > 0 && (
            <section className="tidy-table" data-tidy-section-key="pins">
              <header className="tidy-table-header-row theme-dark">
                <div className="tidy-table-header-cell header-label-cell primary">
                  <h3>
                    <i className="fas fa-thumbtack" /> Fixados na Ficha
                  </h3>
                  <span className="table-header-count">{pins.length}</span>
                </div>
              </header>
              <div
                className="item-table-body"
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(min(12rem, 100%), 1fr))',
                  gap: '0.45rem',
                  padding: '0.5rem',
                }}
              >
                {pins.map((pin) => (
                  <PinCard
                    key={pin.id}
                    title={pin.label}
                    subtitle={pin.subtitle}
                    badge={pin.badge}
                    onUnpin={() => {
                      togglePin(pin);
                    }}
                    onContextMenu={(e) => {
                      openMenu(
                        e,
                        buildFavoriteContextMenu({
                          onRemoveFavorite: () => {
                            togglePin(pin);
                          },
                        }),
                        theme,
                      );
                    }}
                  />
                ))}
              </div>
            </section>
          )}
        <div className="columns">
          <div className="attributes-column">
            <CharacterSkillsCards ctx={ctx} showFiligree />
          </div>
          <div className="attributes-column">
            <SavingThrowsCard ctx={ctx} />
            <section className="character-traits">
              <div className="flexrow space-between character-traits-header">
                <div className="character-traits-title">
                  <h3 className="font-title-small">Traços do Personagem</h3>
                  <GoldHeaderUnderline />
                </div>
                {ctx.canEdit && ctx.unlocked && onConfigureTraits && <button type="button" className="button button-secondary"
                  aria-haspopup="dialog" onClick={onConfigureTraits}>
                  <i className="fa-solid fa-star" aria-hidden="true" /> Traços especiais
                </button>}
              </div>
              <CharacterTraitPills ctx={ctx} includeIdentity />
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
