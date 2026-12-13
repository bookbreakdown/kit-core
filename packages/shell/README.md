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

## `consumer.navigator` (continuous Bible navigation)

Optional block in a vertical's `vertical.json` under `consumer`. **Absent, or `enabled: false`: the app keeps today's menu,
Home and player exactly** (Seventh from Adam and Library of Ages have none). Present and enabled: the tree navigator
(one ☰ table of contents), continuous play and the reader-player screen, fed by the content tree
(`GET /api/v1/content/toc`, `docs/contracts.md` → "Content tree"); until the API answers `/toc` for the app, nothing
changes. Spec: `docs/specs/continuous-bible-navigation.md`. Parsed by `parseNavigatorConfig` in `src/consumer.ts`; every
problem is listed, unknown keys are refused.

| Key | Shape | Meaning |
|---|---|---|
| `enabled` | boolean, required | Off = today's behaviour. |
| `title` | string, optional | The menu's top-level heading ("The 81 books"); default the tree root's title. |
| `switches` | list, required (`[]` for none) | Menu switches, in order. Each: `id` (short id), `label`, optional `description` (one line under the label), `skipsFlag` (tree flag it skips when on), optional `includesFlag` (tree flag only in sequence while on), `default` (boolean). |
| `continuousPlay` | boolean, required | Next, Previous and autoplay run across books over the tree. |
| `readerPlayer` | boolean, required | Reader and player as one screen with an audio dock. |
| `homeSections` | list, required | Home rows in order, each once, from: `continue`, `today`, `onlyIn`, `featuredExtended`, `listen`, `courses`, `browse`, `dailyDevotional`, `dailyLearning`, `summaParts`, `archives`. |
| `home` | object, optional | Home copy: `title`, `summary`, `onlyInTitle`, and `extended` (`title`, `summary`, `action`, `resume`, all required when present; the featured extended-canon card shows only with it). Absent fields fall back to `nativeHome` copy or plain defaults. |

Ethiopian Bible (`apps/cte/verticals/ethiopiancanon/vertical.json`):

```json
"navigator": {
  "enabled": true,
  "title": "The 81 books",
  "switches": [
    { "id": "summaries", "label": "Skip summaries", "description": "Play and read the books only", "skipsFlag": "summary", "default": false },
    { "id": "extended", "label": "Extended canon only", "description": "Just the texts most Bibles leave out", "skipsFlag": "shared66", "includesFlag": "extendedOnly", "default": false }
  ],
  "continuousPlay": true,
  "readerPlayer": true,
  "homeSections": ["continue", "today", "onlyIn", "featuredExtended", "listen", "courses", "browse"],
  "home": { "title": "…", "summary": "…", "onlyInTitle": "Only in the Ethiopian Bible",
            "extended": { "title": "Beyond the 66", "summary": "…", "action": "Start listening", "resume": "Resume listening" } }
}
```

Aquinas uses no switches (`"switches": []`, title "The Summa") and the sections `dailyDevotional`, `dailyLearning`,
`continue`, `courses`, `summaParts`, `archives`.
