# i18n Guide

1. Create `src/i18n/<area>.ar.ts` and `src/i18n/<area>.en.ts` exporting an object for your namespace.
2. Add the keys into `ar.ts` and `en.ts` under your namespace key (TypeScript enforces parity with `TranslationDict`).
3. Use `const { t, formatMoney, formatDate, statusLabel } = useT();` inside components.
4. Keep numbers in Latin digits (`en-US` / `ar-EG-u-nu-latn`) so POS amounts remain crystal clear.
