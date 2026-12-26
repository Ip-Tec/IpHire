'use client';

import React, { useEffect, useSyncExternalStore } from 'react';
import { Sun, Moon } from 'lucide-react';

// The 'dark' class on <html> is the single record of the current theme
const hasDarkClass = () => document.documentElement.classList.contains('dark');

function onThemeChange(notify: () => void) {
  const observer = new MutationObserver(notify);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  return () => observer.disconnect();
}

export const ThemeToggle: React.FC = () => {
  const isDark = useSyncExternalStore(onThemeChange, hasDarkClass, () => false);

  useEffect(() => {
    if (localStorage.getItem('theme') === 'dark') document.documentElement.classList.add('dark');
  }, []);

  const toggleTheme = () => {
    document.documentElement.classList.toggle('dark', !isDark);
    localStorage.setItem('theme', isDark ? 'light' : 'dark');
  };

  return (
    <button
      onClick={toggleTheme}
      className="flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-card text-foreground transition-all hover:bg-accent hover:text-accent-foreground cursor-pointer focus:outline-none"
      aria-label="Toggle Theme"
    >
      {isDark ? (
        <Sun className="h-4.5 w-4.5 text-deepsea-400" />
      ) : (
        <Moon className="h-4.5 w-4.5 text-deepsea-700" />
      )}
    </button>
  );
};
