---
type: standard
kind: capability
version: 1.0.0
applies_to: [web, mobile]
description: Steps to copy the i18n helpers into an app, build its catalog, and move stray dictionaries into it.
---

# i18n setup

Steps for the [i18n standard](../i18n.md).

1. Copy the [core helpers](examples/core.ts) and only the adapters the target needs: [web provider](examples/index.tsx), [TanStack SSR](examples/server.ts), [optional Clerk sync](examples/clerk-sync.tsx) (`@clerk/react`, Core 3), or [native provider](examples/native.tsx). Copy them together into an app-owned runtime directory, preserving relative imports. An app with a tested implementation keeps it and compares example fixes deliberately.
2. Start with inline dictionaries; when they grow, split them into area modules in the catalog directory and compose them into the root tree. Do not freeze a dictionary with `as const` if its literal values are the target-language type:

   ```ts
   type MealName = 'breakfast' | 'lunch'; // the schema's union
   const en = {
     actions: { save: 'Save' },
     logged: 'Added {food} to {meal}',
     results: { one: '1 result', other: '{count} results' },
     meals: { breakfast: 'Breakfast', lunch: 'Lunch' } satisfies Record<MealName, string>,
   };
   const nl = { /* … */ } satisfies typeof en;
   const locales = ['en', 'nl'] as const;
   ```

3. Call `createI18n` once at module scope. It binds the module-level provider, hooks, and helpers to the app's types; pass its `config` to the provider (and the optional `LanguageSync`). Read messages at render:

   ```tsx
   export const { config: i18nConfig, LocaleProvider, useI18n, readClientLocale } = createI18n({
     locales, fallback: 'en', messages: { en, nl },
   });
   <LocaleProvider config={i18nConfig} initialLocale={locale}>{children}</LocaleProvider>;
   const { messages: copy } = useI18n();
   fmt(copy.logged, { food, meal });
   plural(locale, count, copy.results);
   ```

   To migrate a factory-based copy that `noComponentHookFactories` rejects, rather than suppress the rule, recopy the examples, pass `config` to each `LocaleProvider`, and replace `createLanguageSync(…)` with `<LanguageSync config={config} />`.

4. Web: resolve the SSR locale with the server adapter, in the order the [standard](../i18n.md) sets; browser navigation uses the client resolver. Put the provider around app content, preserving the framework's document and scripts placement. With Clerk sync, inspect the copied adapter's contract.
5. Native: import only the native and core examples and supply device locales and storage adapters.
6. Move any dictionary outside the catalog into the area module that owns it, convert functions to placeholders and plural forms, delete the source file, and point component test mocks at the real dictionary. Fix inline locale branches the same way.
