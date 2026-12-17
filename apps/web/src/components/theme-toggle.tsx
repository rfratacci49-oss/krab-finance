"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { useEffect, useState } from "react";

const options = [
  { value: "light", label: "Thème clair", Icon: Sun },
  { value: "dark", label: "Thème sombre", Icon: Moon },
  { value: "system", label: "Thème du système", Icon: Monitor },
] as const;

export function ThemeToggle() {
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  return (
    <div
      role="radiogroup"
      aria-label="Thème"
      className="flex rounded-lg border border-border p-0.5"
    >
      {options.map(({ value, label, Icon }) => (
        <button
          key={value}
          role="radio"
          aria-checked={mounted && theme === value}
          aria-label={label}
          title={label}
          onClick={() => setTheme(value)}
          className="rounded-md p-1.5 text-fg-muted hover:text-fg aria-checked:bg-surface-muted aria-checked:text-fg"
        >
          <Icon className="size-4" aria-hidden />
        </button>
      ))}
    </div>
  );
}
