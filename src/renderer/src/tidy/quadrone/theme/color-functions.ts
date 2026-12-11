import chroma from 'chroma-js';

export const TEXT_COLOR_LIGHT = '#ffffff'; // --t5e-color-palette-grey-100
export const TEXT_COLOR_DARK = '#000000'; // --t5e-color-palette-grey-0
export const THEME_CLASS_LIGHT = 'theme-light';
export const THEME_CLASS_DARK = 'theme-dark';

export type ThemeVariant = typeof THEME_CLASS_LIGHT | typeof THEME_CLASS_DARK;

// Palette tokens synced with src/css/variables.css for APCA contrast adjustment
export const BASE_THEME_FOREGROUNDS = {
  foreground: 'rgb(255, 255, 255)', // grey-100
  foregroundDiminished: 'rgb(178, 178, 178)', // grey-70
  foregroundDisabled: 'rgb(122, 122, 122)', // grey-48
  foregroundDarker: 'rgb(255, 255, 255)', // grey-100
  foregroundDarkerDiminished: 'rgb(178, 178, 178)', // grey-70
  foregroundDarkerDisabled: 'rgb(122, 122, 122)', // grey-48
} as const;

export const BASE_CARD_COLOR: Record<ThemeVariant, string> = {
  [THEME_CLASS_LIGHT]: 'rgb(248, 244, 241)',
  [THEME_CLASS_DARK]: 'rgb(40, 42, 48)',
};

export function deriveDarkerAccent(accent: string): string {
  try {
    const [l, c, h] = chroma(accent).oklch();
    return chroma
      .oklch(l * 0.85, c * 1.2, Number.isNaN(h) ? 0 : h)
      .css('rgb');
  } catch {
    return accent;
  }
}

export type ContrastResult = {
  backgroundColor: string;
  wasBackgroundColorAdjusted: boolean;
  themeClass: ThemeVariant;
  foregroundColor: string;
  wasForegroundColorAdjusted: boolean;
  contrastLc: number;
  passesContrast: boolean;
};

const APCA_BODY_HIGH_CONTRAST = 90;
const APCA_BODY_TEXT = 75;
const APCA_CONTENT_TEXT = 60;
const APCA_HEADLINE = 45;
const APCA_MINIMUM = 30;

export type ContrastLevel = 'body-high-contrast' | 'body' | 'large' | 'headline' | 'minimum';

export type ContrastOptions = {
  level?: ContrastLevel;
  adjustBackgroundColor?: boolean;
  adjustForegroundColor?: boolean;
};

function getMinContrastLc(level: ContrastLevel): number {
  switch (level) {
    case 'body-high-contrast':
      return APCA_BODY_HIGH_CONTRAST;
    case 'headline':
      return APCA_HEADLINE;
    case 'large':
      return APCA_CONTENT_TEXT;
    case 'minimum':
      return APCA_MINIMUM;
    case 'body':
    default:
      return APCA_BODY_TEXT;
  }
}

function getContrastAPCA(foregroundColor: string, backgroundColor: string): number {
  try {
    const lc = chroma.contrastAPCA(foregroundColor, backgroundColor);
    return Math.abs(lc);
  } catch {
    return 0;
  }
}

function getBestForegroundColor(
  backgroundColor: string,
  foregroundColorDark: string = TEXT_COLOR_DARK,
  foregroundColorLight: string = TEXT_COLOR_LIGHT,
): {
  foregroundColor: string;
  themeClass: ThemeVariant;
  contrastLc: number;
} {
  const contrastWithLight = getContrastAPCA(foregroundColorLight, backgroundColor);
  const contrastWithDark = getContrastAPCA(foregroundColorDark, backgroundColor);

  if (contrastWithLight >= contrastWithDark) {
    return {
      foregroundColor: foregroundColorLight,
      themeClass: THEME_CLASS_DARK,
      contrastLc: contrastWithLight,
    };
  }

  return {
    foregroundColor: foregroundColorDark,
    themeClass: THEME_CLASS_LIGHT,
    contrastLc: contrastWithDark,
  };
}

function adjustColorForContrast(
  colorToAdjust: string,
  referenceColor: string,
  minContrastLc: number,
  adjustingForeground = false,
): string {
  try {
    const chromaColor = chroma(colorToAdjust);
    const [l, c, h] = chromaColor.lch();

    const measure = (testColor: chroma.Color) =>
      adjustingForeground
        ? getContrastAPCA(testColor.hex(), referenceColor)
        : getContrastAPCA(referenceColor, testColor.hex());

    const searchInDirection = (goLighter: boolean): { color: chroma.Color; lc: number } => {
      let minL = goLighter ? l : 0;
      let maxL = goLighter ? 100 : l;
      let bestColor = chromaColor;
      let bestLc = measure(chromaColor);

      for (let i = 0; i < 20; i++) {
        const midL = (minL + maxL) / 2;
        const testColor = Number.isNaN(h)
          ? chroma.lch(midL, c, 0)
          : chroma.lch(midL, c, h);
        const contrastLc = measure(testColor);

        if (contrastLc > bestLc) {
          bestColor = testColor;
          bestLc = contrastLc;
        }

        if (Math.abs(contrastLc - minContrastLc) < 1) {
          break;
        }

        if (contrastLc < minContrastLc) {
          if (goLighter) minL = midL;
          else maxL = midL;
        } else {
          if (goLighter) maxL = midL;
          else minL = midL;
        }
      }

      return { color: bestColor, lc: bestLc };
    };

    const lighter = searchInDirection(true);
    const darker = searchInDirection(false);
    const lighterMeets = lighter.lc >= minContrastLc;
    const darkerMeets = darker.lc >= minContrastLc;

    let adjustedColor: chroma.Color;
    if (lighterMeets && darkerMeets) {
      adjustedColor =
        Math.abs(lighter.color.lch()[0] - l) <= Math.abs(darker.color.lch()[0] - l)
          ? lighter.color
          : darker.color;
    } else if (lighterMeets) {
      adjustedColor = lighter.color;
    } else if (darkerMeets) {
      adjustedColor = darker.color;
    } else {
      adjustedColor = lighter.lc >= darker.lc ? lighter.color : darker.color;
    }

    const finalContrast = measure(adjustedColor);
    if (finalContrast < minContrastLc) {
      const reducedChroma = Math.max(0, c * 0.5);
      const [adjustedL] = adjustedColor.lch();
      adjustedColor = Number.isNaN(h)
        ? chroma.lch(adjustedL, reducedChroma, 0)
        : chroma.lch(adjustedL, reducedChroma, h);
    }

    return adjustedColor.css('rgb');
  } catch {
    try {
      return chroma(colorToAdjust).css('rgb');
    } catch {
      return colorToAdjust;
    }
  }
}

export function getColorWithContrast(
  backgroundColor: string,
  foregroundColor: string = TEXT_COLOR_DARK,
  options: ContrastOptions = {},
): ContrastResult {
  const { level = 'body', adjustBackgroundColor = true, adjustForegroundColor = false } = options;

  if (!chroma.valid(backgroundColor)) {
    return {
      backgroundColor,
      foregroundColor,
      wasBackgroundColorAdjusted: false,
      wasForegroundColorAdjusted: false,
      contrastLc: 0,
      themeClass: THEME_CLASS_LIGHT,
      passesContrast: false,
    };
  }

  const minContrastLc = getMinContrastLc(level);
  const {
    foregroundColor: bestForegroundColor,
    themeClass,
    contrastLc,
  } = getBestForegroundColor(backgroundColor, foregroundColor);
  const passesContrast = contrastLc >= minContrastLc;

  if (passesContrast || (!adjustBackgroundColor && !adjustForegroundColor)) {
    return {
      backgroundColor: chroma(backgroundColor).css('rgb'),
      foregroundColor: chroma(bestForegroundColor).css('rgb'),
      wasBackgroundColorAdjusted: false,
      wasForegroundColorAdjusted: false,
      contrastLc,
      themeClass,
      passesContrast,
    };
  }

  let adjustedBackgroundColor = backgroundColor;
  let adjustedForegroundColor = bestForegroundColor;
  if (adjustBackgroundColor) {
    adjustedBackgroundColor = adjustColorForContrast(
      backgroundColor,
      bestForegroundColor,
      minContrastLc,
      false,
    );
  }
  if (adjustForegroundColor) {
    adjustedForegroundColor = adjustColorForContrast(
      bestForegroundColor,
      backgroundColor,
      minContrastLc,
      true,
    );
  }
  const adjustedContrastLc = getContrastAPCA(adjustedForegroundColor, adjustedBackgroundColor);

  return {
    backgroundColor: adjustedBackgroundColor,
    foregroundColor: adjustedForegroundColor,
    wasBackgroundColorAdjusted: adjustBackgroundColor,
    wasForegroundColorAdjusted: adjustForegroundColor,
    contrastLc: adjustedContrastLc,
    themeClass,
    passesContrast: adjustedContrastLc >= minContrastLc,
  };
}

export function getForegroundAtContrast(
  backgroundColor: string,
  foregroundColor: string,
  targetLevel: ContrastLevel,
  preserveChroma?: boolean,
): string {
  const targetLc = getMinContrastLc(targetLevel);

  try {
    if (!chroma.valid(backgroundColor) || !chroma.valid(foregroundColor)) {
      return foregroundColor;
    }
    const currentContrast = getContrastAPCA(foregroundColor, backgroundColor);
    if (currentContrast >= targetLc) {
      return chroma(foregroundColor).css('rgb');
    }

    let adjusted = adjustColorForContrast(foregroundColor, backgroundColor, targetLc, true);

    if (preserveChroma) {
      const [, originalChroma, originalHue] = chroma(foregroundColor).oklch();
      const [adjustedL] = chroma(adjusted).oklch();
      adjusted = chroma
        .oklch(adjustedL, originalChroma, Number.isNaN(originalHue) ? 0 : originalHue)
        .css('rgb');
    }

    return adjusted;
  } catch {
    return foregroundColor;
  }
}

export function checkContrastBoth(
  backgroundColor: string,
  darkTextColor: string = TEXT_COLOR_DARK,
  lightTextColor: string = TEXT_COLOR_LIGHT,
  options: Pick<ContrastOptions, 'level'> = {},
): {
  passesWithLightText: boolean;
  passesWithDarkText: boolean;
  contrastWithLight: number;
  contrastWithDark: number;
  minRequired: number;
} {
  const { level = 'body' } = options;
  const minContrastLc = getMinContrastLc(level);

  if (!chroma.valid(backgroundColor)) {
    return {
      passesWithLightText: false,
      passesWithDarkText: false,
      contrastWithLight: 0,
      contrastWithDark: 0,
      minRequired: minContrastLc,
    };
  }

  const contrastWithLight = getContrastAPCA(lightTextColor, backgroundColor);
  const contrastWithDark = getContrastAPCA(darkTextColor, backgroundColor);

  return {
    passesWithLightText: contrastWithLight >= minContrastLc,
    passesWithDarkText: contrastWithDark >= minContrastLc,
    contrastWithLight,
    contrastWithDark,
    minRequired: minContrastLc,
  };
}
