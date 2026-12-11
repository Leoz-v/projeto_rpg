import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ActionSpellOrganization } from './components/ActionSpellOrganization';

describe('Actions spell organization control', () => {
  it.each(['origin', 'timing'] as const)('exposes %s as the selected grouping with native buttons', grouping => {
    const html = renderToStaticMarkup(createElement(ActionSpellOrganization, { grouping, onChange: () => {} }));
    expect(html).toContain('role="group" aria-label="Agrupar magias nas Ações"');
    expect(html).toContain(`aria-pressed="${grouping === 'timing'}">Por tempo de conjuração</button>`);
    expect(html).toContain(`aria-pressed="${grouping === 'origin'}">Por origem</button>`);
  });
});
