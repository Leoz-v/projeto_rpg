import { themeScopeAttribute, type PersistenceScope } from '../persistence-scope';
import {
  BASE_CARD_COLOR,
  BASE_THEME_FOREGROUNDS,
  THEME_CLASS_DARK,
  THEME_CLASS_LIGHT,
  deriveDarkerAccent,
  getColorWithContrast,
  getForegroundAtContrast,
} from './color-functions';
import type {
  ThemeDocumentTarget,
  ThemeQuadroneStyleDeclaration,
  ThemeQuadroneStyleRule,
  ThemeSettings,
  ThemeSettingsConfigurationOptions,
} from './types';

export const TIDY_CSS_VARIABLES = {
  themeColor: '--t5e-theme-color-default',
  themeColorHighlight: '--t5e-theme-color-highlight',
  themeHeaderColor: '--t5e-theme-color-header',
  themeForeground: '--t5e-theme-color-foreground',
  themeForegroundDiminished: '--t5e-theme-color-foreground-diminished',
  themeForegroundDisabled: '--t5e-theme-color-foreground-disabled',
  themeForegroundDarker: '--t5e-theme-color-foreground-darker',
  themeForegroundDarkerDiminished: '--t5e-theme-color-foreground-darker-diminished',
  themeForegroundDarkerDisabled: '--t5e-theme-color-foreground-darker-disabled',
  textGold: '--t5e-color-text-gold',
  textGoldEmphasis: '--t5e-color-text-gold-emphasis',
} as const;

function isBlank(value: string | undefined | null): boolean {
  return value === undefined || value === null || value.trim() === '';
}

function getUrlValue(resourcePath: string): string {
  const escaped = resourcePath.replaceAll('"', '\\"');
  return `url("${escaped}")`;
}

export class ThemeStylesProvider {
  static readonly worldSettingIdentifierKey = '--tidy5e-sheet-world-setting';

  static sheetSettingIdentifierKey(doc: ThemeDocumentTarget, idOverride?: string): string {
    const id = idOverride ?? doc.id;
    return `--tidy5e-sheet-sheet-setting-${id.replaceAll(/[^a-zA-Z0-9_-]/g, '-')}`;
  }

  static themeSettingIdentifierValue(settingName: string): string {
    return `tidy5e-sheet-theme-setting-${settingName}`;
  }

  static create(
    settings: ThemeSettings,
    options: ThemeSettingsConfigurationOptions = {},
  ): ThemeQuadroneStyleDeclaration[] {
    const { doc, idOverride } = options;
    const selectorPrefix = this.getSelectorPrefix(doc, idOverride, options.scope ?? doc?.scope);

    return [
      ...this.getAccentColorDeclarations(selectorPrefix, settings, doc, idOverride),
      ...this.getActorHeaderBackgroundDeclarations(selectorPrefix, settings, doc, idOverride),
      ...this.getHeaderBackgroundColorDeclarations(selectorPrefix, settings, doc, idOverride),
      ...this.getHeaderColorDeclarations(selectorPrefix, settings, doc, idOverride),
      ...this.getItemSidebarBackgroundDeclarations(selectorPrefix, settings, doc, idOverride),
      ...this.getRarityColorsDeclarations(selectorPrefix, settings, doc, idOverride),
      ...this.getSpellPreparationMethodDeclarations(selectorPrefix, settings, doc, idOverride),
    ];
  }

  static getAccentColorDeclarations(
    selectorPrefix: string,
    settings: ThemeSettings,
    doc: ThemeDocumentTarget | undefined,
    idOverride?: string,
  ): ThemeQuadroneStyleDeclaration[] {
    if (isBlank(settings.accentColor)) return [];

    const accentColorResult = getColorWithContrast(settings.accentColor);
    const identifierRule = this.getDeclarationKeyRule('accentColor', doc, idOverride);

    const accentBackground = settings.accentColor;
    const accentVariant =
      accentColorResult.themeClass === THEME_CLASS_DARK ? THEME_CLASS_DARK : THEME_CLASS_LIGHT;
    const accentBackgroundDarker = deriveDarkerAccent(accentBackground);
    const cardColor = BASE_CARD_COLOR[accentVariant];

    const ruleset: ThemeQuadroneStyleRule[] = [
      identifierRule,
      {
        property: TIDY_CSS_VARIABLES.themeColor,
        value: accentBackground,
      },
      {
        property: TIDY_CSS_VARIABLES.themeColorHighlight,
        value: getForegroundAtContrast(cardColor, settings.accentColor, 'minimum', true),
      },
      {
        property: TIDY_CSS_VARIABLES.themeForeground,
        value: getForegroundAtContrast(accentBackground, BASE_THEME_FOREGROUNDS.foreground, 'body'),
      },
      {
        property: TIDY_CSS_VARIABLES.themeForegroundDiminished,
        value: getForegroundAtContrast(
          accentBackground,
          BASE_THEME_FOREGROUNDS.foregroundDiminished,
          'headline',
        ),
      },
      {
        property: TIDY_CSS_VARIABLES.themeForegroundDisabled,
        value: getForegroundAtContrast(
          accentBackground,
          BASE_THEME_FOREGROUNDS.foregroundDisabled,
          'minimum',
        ),
      },
      {
        property: TIDY_CSS_VARIABLES.themeForegroundDarker,
        value: getForegroundAtContrast(
          accentBackgroundDarker,
          BASE_THEME_FOREGROUNDS.foregroundDarker,
          'body',
        ),
      },
      {
        property: TIDY_CSS_VARIABLES.themeForegroundDarkerDiminished,
        value: getForegroundAtContrast(
          accentBackgroundDarker,
          BASE_THEME_FOREGROUNDS.foregroundDarkerDiminished,
          'headline',
        ),
      },
      {
        property: TIDY_CSS_VARIABLES.themeForegroundDarkerDisabled,
        value: getForegroundAtContrast(
          accentBackgroundDarker,
          BASE_THEME_FOREGROUNDS.foregroundDarkerDisabled,
          'minimum',
        ),
      },
    ];

    return [
      {
        identifier: `${identifierRule.property}: "${identifierRule.value}"`,
        selector: selectorPrefix,
        ruleset,
      },
    ];
  }

  static getHeaderBackgroundColorDeclarations(
    selectorPrefix: string,
    settings: ThemeSettings,
    doc: ThemeDocumentTarget | undefined,
    idOverride?: string,
  ): ThemeQuadroneStyleDeclaration[] {
    if (isBlank(settings.headerBackgroundColor)) return [];
    const identifierRule = this.getDeclarationKeyRule('headerBackgroundColor', doc, idOverride);
    return [
      {
        identifier: `${identifierRule.property}: "${identifierRule.value}"`,
        selector: selectorPrefix,
        ruleset: [
          identifierRule,
          { property: TIDY_CSS_VARIABLES.themeHeaderColor, value: settings.headerBackgroundColor },
        ],
      },
    ];
  }

  static getActorHeaderBackgroundDeclarations(
    selectorPrefix: string,
    settings: ThemeSettings,
    doc: ThemeDocumentTarget | undefined,
    idOverride?: string,
  ): ThemeQuadroneStyleDeclaration[] {
    if (!settings.useHeaderBackground || isBlank(settings.actorHeaderBackground)) return [];
    const identifierRule = this.getDeclarationKeyRule('actorHeaderBackground', doc, idOverride);
    return [
      {
        identifier: `${identifierRule.property}: "${identifierRule.value}"`,
        selector: selectorPrefix,
        ruleset: [
          identifierRule,
          { property: '--t5e-sheet-header-bg', value: getUrlValue(settings.actorHeaderBackground) },
        ],
      },
    ];
  }

  static getItemSidebarBackgroundDeclarations(
    selectorPrefix: string,
    settings: ThemeSettings,
    doc: ThemeDocumentTarget | undefined,
    idOverride?: string,
  ): ThemeQuadroneStyleDeclaration[] {
    if (isBlank(settings.itemSidebarBackground)) return [];
    const identifierRule = this.getDeclarationKeyRule('itemSidebarBackground', doc, idOverride);
    return [
      {
        identifier: `${identifierRule.property}: "${identifierRule.value}"`,
        selector: selectorPrefix,
        ruleset: [
          identifierRule,
          { property: '--t5e-sidebar-bg', value: getUrlValue(settings.itemSidebarBackground) },
        ],
      },
    ];
  }

  static getHeaderColorDeclarations(
    selectorPrefix: string,
    settings: ThemeSettings,
    doc: ThemeDocumentTarget | undefined,
    idOverride?: string,
  ): ThemeQuadroneStyleDeclaration[] {
    if (isBlank(settings.headerColor)) return [];
    const identifierRule = this.getDeclarationKeyRule('headerColor', doc, idOverride);
    return [
      {
        identifier: `${identifierRule.property}: "${identifierRule.value}"`,
        selector: selectorPrefix,
        ruleset: [
          identifierRule,
          { property: TIDY_CSS_VARIABLES.themeHeaderColor, value: settings.headerColor },
        ],
      },
    ];
  }

  static getRarityColorsDeclarations(
    selectorPrefix: string,
    settings: ThemeSettings,
    doc: ThemeDocumentTarget | undefined,
    idOverride?: string,
  ): ThemeQuadroneStyleDeclaration[] {
    return Object.entries(settings.rarityColors ?? {})
      .filter(([, value]) => !isBlank(value))
      .map(([key, value]) => {
        const identifierRule = this.getDeclarationKeyRule(`rarityColors-${key}`, doc, idOverride);
        return {
          identifier: `${identifierRule.property}: "${identifierRule.value}"`,
          selector: selectorPrefix,
          ruleset: [
            identifierRule,
            { property: `--t5e-color-rarity-${key.toLowerCase()}`, value },
          ],
        };
      });
  }

  static getSpellPreparationMethodDeclarations(
    selectorPrefix: string,
    settings: ThemeSettings,
    doc: ThemeDocumentTarget | undefined,
    idOverride?: string,
  ): ThemeQuadroneStyleDeclaration[] {
    return Object.entries(settings.spellPreparationMethodColors ?? {})
      .filter(([, value]) => !isBlank(value))
      .map(([key, value]) => {
        const identifierRule = this.getDeclarationKeyRule(
          `spellPreparationMethodColors-${key}`,
          doc,
          idOverride,
        );
        return {
          identifier: `${identifierRule.property}: "${identifierRule.value}"`,
          selector: selectorPrefix,
          ruleset: [
            identifierRule,
            { property: `--t5e-color-spellcasting-${key.toLowerCase()}`, value },
          ],
        };
      });
  }

  static getDeclarationKeyRule(
    settingName: string,
    doc?: ThemeDocumentTarget,
    idOverride?: string,
  ): ThemeQuadroneStyleRule {
    return {
      property: doc
        ? this.sheetSettingIdentifierKey(doc, idOverride)
        : this.worldSettingIdentifierKey,
      value: this.themeSettingIdentifierValue(settingName),
    };
  }

  private static getSelectorPrefix(doc?: ThemeDocumentTarget, idOverride?: string, scope?: PersistenceScope): string {
    const escape = (value: string) => Array.from(value).map((char) =>
      /^[a-zA-Z0-9_-]$/.test(char) ? char : '\\' + char.codePointAt(0)!.toString(16) + ' ').join('');
    const scoped = scope
      ? '[data-tidy-theme-scope="' + themeScopeAttribute(scope) + '"]'
      : ':not([data-tidy-theme-scope])';
    if (idOverride) return '[id="' + escape(idOverride) + '"][id]' + scoped;
    if (doc?.sheetElementId) return '[id="' + escape(doc.sheetElementId) + '"][id]' + scoped;
    if (doc) return '.tidy5e-sheet[data-tidy-sheet-id="' + escape(doc.id) + '"]' + scoped;
    return '.tidy5e-sheet.application:where(' + scoped + ')';
  }
}
