# @libraryofages/shell

The config-driven app shell for the CTE verticals (one-app G5). One shell, many verticals: a vertical is
`vertical.json` + `theme.json` + art, never code. The contract is `docs/contracts.md` → "Shell and VerticalConfig".

```tsx
import { ShellApp, verticalFromFiles } from '@libraryofages/shell';

const config = verticalFromFiles(vertical, theme); // throws VerticalConfigError listing every problem
<ShellApp config={config} host={{ platform, appVersion, kv, session, engineFactory, history, insets }} />
```

- Tabs and home sections come from `config.shell`; a section whose feature is off is refused at validation.
- The title page lists editions and their downloads; the reader, player, MiniPlayer, downloads and auth are wired once.
- Offers render from the server's offer block as sent; nothing is sold unless the vertical lists store products and the host
  passes a purchase step.
- Daily and courses sections show the server's own answer until the content API serves them (G6a, G7).

Adding a vertical: create `apps/cte/verticals/<key>/` (the shell's `verticals.test.ts` validates every folder) and the
server's `config/<key>.php` with an `app` block naming its business (openshelf `VerticalRegistry`). Build or run with
`APP_VERTICAL=<key>`; `EXPO_PUBLIC_CTE_API_BASE` overrides the content API base for dev.
