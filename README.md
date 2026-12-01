# Helm

One place that shows only what is waiting for you. Web, iPhone and Convex, in Dutch and English.

```bash
pnpm install
pnpm env:apply local --only file   # needs the Infisical /helm folder
pnpm dev                           # http://localhost:3000 (the OAuth apps' dev origin)
pnpm verify                        # Biome, structure, project checks, types, tests
```

Agents start at [AGENTS.md](AGENTS.md). The design is [designs/helm_final.md](designs/helm_final.md).
