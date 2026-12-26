import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["node_modules/", ".next/", "drizzle/"] },
  js.configs.recommended,
  ...tseslint.configs.strict,
  {
    files: ["src/**/*.ts"],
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
