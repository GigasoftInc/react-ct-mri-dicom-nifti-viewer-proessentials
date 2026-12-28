import { createContext, useContext } from 'react';

/** The colors of the charts. */
export const THEMES = {
  Dark: { background: '#000000', text: '#dce2e8', area: '#5c7a96', slices: ['#ffc040', '#50b0ff', '#40e070'] },
  Light: { background: '#ffffff', text: '#1c2630', area: '#86a9cb', slices: ['#b57200', '#1a6fd0', '#12884a'] },
} as const;

export type Theme = typeof THEMES[keyof typeof THEMES];

const ThemeContext = createContext<Theme>(THEMES.Dark);

export const ThemeProvider = ThemeContext.Provider;

export function useTheme() {
  return useContext(ThemeContext);
}
