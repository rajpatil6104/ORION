import { createContext, useContext, useEffect, useState } from 'react';

// Theme: dark-first. Persisted in localStorage as `orion-theme` ('dark' |
// 'light'); defaults to dark. Applied as data-theme on <html> so the CSS
// variables in index.css switch the whole app (Bootstrap included).
const ThemeContext = createContext(null);

function initialTheme() {
  try {
    const saved = localStorage.getItem('orion-theme');
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // storage unavailable — fall back to dark
  }
  return 'dark';
}

export function ThemeProvider({ children }) {
  const [theme, setTheme] = useState(initialTheme);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      localStorage.setItem('orion-theme', theme);
    } catch {
      // ignore
    }
  }, [theme]);

  function toggleTheme() {
    setTheme((t) => (t === 'dark' ? 'light' : 'dark'));
  }

  return (
    <ThemeContext.Provider value={{ theme, setTheme, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}
