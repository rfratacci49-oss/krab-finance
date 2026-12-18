/**
 * Design tokens partagés Web / Mobile (ADR 0007). Source unique des couleurs sémantiques.
 * Le web les consomme via theme.css (variables CSS), le mobile via cet objet.
 */
export const palette = {
  light: {
    background: "#fafafa",
    surface: "#ffffff",
    surfaceMuted: "#f4f4f5",
    border: "#e4e4e7",
    text: "#18181b",
    textMuted: "#63636b",
    primary: "#4f46e5",
    primaryText: "#ffffff",
    income: "#15803d",
    expense: "#b91c1c",
    transfer: "#0369a1",
    warning: "#92400e",
    danger: "#dc2626",
    /** Texte sur fond `danger` (contraste AA). */
    dangerText: "#ffffff",
  },
  dark: {
    background: "#09090b",
    surface: "#131316",
    surfaceMuted: "#1c1c21",
    border: "#27272a",
    text: "#fafafa",
    textMuted: "#a1a1aa",
    primary: "#818cf8",
    primaryText: "#0b0b12",
    income: "#4ade80",
    expense: "#f87171",
    transfer: "#38bdf8",
    warning: "#fbbf24",
    danger: "#f87171",
    dangerText: "#0b0b12",
  },
} as const;

export type ThemeName = keyof typeof palette;
export type ColorToken = keyof (typeof palette)["light"];

export const radius = { sm: 6, md: 10, lg: 14, xl: 20 } as const;
export const spacing = { 1: 4, 2: 8, 3: 12, 4: 16, 5: 20, 6: 24, 8: 32, 10: 40 } as const;
export const fontSize = { xs: 12, sm: 14, base: 16, lg: 18, xl: 22, "2xl": 28, "3xl": 36 } as const;
/** Cible tactile minimale (WCAG 2.2) */
export const minTouchTarget = 44;
