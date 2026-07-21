/**
 * TypeScript does not natively understand CSS file imports.
 * This declaration tells the compiler that any .css import is a valid module,
 * suppressing "Cannot find module" errors on side-effect CSS imports in .ts/.tsx files.
 * (e.g. `import "./globals.css"` in src/app/[locale]/layout.tsx)
 */

declare module "*.css";
