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
  {
    ignores: [
      "node_modules/**",
      ".next/**",
      ".next-site/**", // the GitHub Pages build
      "extension/panel/**", // the Chrome extension's built side panel (scripts/build-extension.mjs)
      "mac/ui/dist/**", // DeskAuto for Mac's built windows (mac/ui/build.mjs)
      "mac/target/**", // Rust build output
      "out/**",
      "build/**",
      "next-env.d.ts",
    ],
  },
  // DeskAuto for Mac's windows run in the app's web view, not Next.js: plain <img> is right there
  { files: ["mac/ui/**"], rules: { "@next/next/no-img-element": "off" } },
];

export default eslintConfig;
