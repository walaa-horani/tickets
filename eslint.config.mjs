import js from "@eslint/js";
import next from "@next/eslint-plugin-next";
import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["node_modules/", ".next/", "drizzle/", "next-env.d.ts"] },
  js.configs.recommended,
  ...tseslint.configs.strict,
  reactHooks.configs.flat.recommended,
  { plugins: { "@next/next": next }, rules: { ...next.configs.recommended.rules, ...next.configs["core-web-vitals"].rules } },
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/db/with-tenant.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            { name: "pg", message: "Use withTenant from src/db." },
            { name: "drizzle-orm/node-postgres", message: "Use withTenant from src/db." },
          ],
          patterns: [{ group: ["**/db/client", "./client"], message: "Use withTenant from src/db." }],
        },
      ],
    },
  },
  { files: ["src/db/client.ts"], rules: { "no-restricted-imports": "off" } },
);
