import type { Config } from "tailwindcss";

const token = (name: string) => `hsl(var(--${name}))`;
const pair = (name: string) => ({ DEFAULT: token(name), foreground: token(`${name}-foreground`) });

const config: Config = {
  darkMode: ["class"],
  content: ["./components/**/*.{ts,tsx}", "./app/**/*.{ts,tsx}", "./lib/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ["var(--font-geist-sans)", "system-ui", "sans-serif"],
        mono: ["var(--font-geist-mono)", "ui-monospace", "monospace"],
      },
      borderRadius: {
        lg: "var(--radius)",
        md: "calc(var(--radius) - 3px)",
        sm: "4px",
      },
      colors: {
        background: token("background"),
        foreground: token("foreground"),
        card: pair("card"),
        popover: pair("popover"),
        primary: pair("primary"),
        secondary: pair("secondary"),
        muted: pair("muted"),
        accent: pair("accent"),
        destructive: pair("destructive"),
        success: token("success"),
        warning: token("warning"),
        critical: token("critical"),
        border: token("border"),
        input: token("input"),
        ring: token("ring"),
        rail: { DEFAULT: token("rail"), line: token("rail-line"), muted: token("rail-muted") },
      },
    },
  },
  plugins: [require("tailwindcss-animate")],
};

export default config;
