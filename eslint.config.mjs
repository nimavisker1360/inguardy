import { dirname } from "path";
import { fileURLToPath } from "url";
import { FlatCompat } from "@eslint/eslintrc";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const compat = new FlatCompat({
  baseDirectory: __dirname,
});

const eslintConfig = [
  ...compat.extends("next/core-web-vitals", "next/typescript"),
  // These Node entry points run as CommonJS. Keep dynamic and unlisted imports forbidden.
  {
    files: ["scripts/*.cjs", "scripts/seed-phase-1-demo.js", "scripts/seed-plans.js"],
    languageOptions: { sourceType: "commonjs" },
    rules: {
      "@typescript-eslint/no-require-imports": ["error", {
        allow: [
          "^node:(assert/strict|crypto|fs(/promises)?|path|timers/promises|module|child_process|os)$",
          "^(@prisma/client|playwright-core|sharp|next|http)$",
          "^\\.\\./src/server/payments/whop-sandbox/(store|simulate|api)\\.ts$",
        ],
      }],
    },
  },
  {
    rules: {
      "react/no-unescaped-entities": "off",
      "@typescript-eslint/no-unused-vars": "warn",
      "@typescript-eslint/no-explicit-any": "warn",
      "@next/next/no-img-element": "warn",
      "react-hooks/exhaustive-deps": "warn",
    },
  },
];

export default eslintConfig;
