import js from "@eslint/js";
import tseslint from "typescript-eslint";
import globals from "globals";

export default tseslint.config(
  {
    ignores: [
      "**/node_modules/**",
      "**/dist/**",
      "**/.tsc/**",
      "_site/**",
      "docs/**",
      "examples/**",
      "apps/**",
      "reviews/**",
      "workflows/**",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
    rules: {
      // tsc 的 noUnusedLocals 已覆盖未使用变量
      "@typescript-eslint/no-unused-vars": "off",
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/no-non-null-assertion": "off",
      "no-console": "warn",
    },
  },
  {
    files: ["tests/**", "scripts/**", "**/*.config.*"],
    rules: { "no-console": "off" },
  },
);
