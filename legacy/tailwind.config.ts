import type { Config } from "tailwindcss";
export default {
  content: ["./src/**/*.{ts,tsx}"],
  theme: { extend: { colors: {
    bg: "#0b0d12", panel: "#12151d", line: "#222838", accent: "#7c5cff", accent2: "#22d3ee",
    ok: "#34d399", warn: "#fbbf24", bad: "#f87171", muted: "#8b93a7" } } },
  plugins: [],
} satisfies Config;
