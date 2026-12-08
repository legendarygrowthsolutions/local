# User preferences: plan

Status: plan, not built. Written 2026-12-07.

The goal: every page feels like it was put together for you. Your sports and genres first, at the times you
actually go out, in your price range, near where you are. This should work the same way for every category we
add, without a one-off column or special case each time.

## 1. What exists today

| Piece | Where | What it does now |
|---|---|---|
| `users.interests` (JSON array of category slugs) | `src/contracts/user.ts`, onboarding `ProfileSetup` | Picked once at sign-up from the first 8 subcategories. |
| `getHome` reading `interests[0]` | `src/services/discover.ts` | One "Because you like X" rail. The other interests are ignored. |
| `users.cityId` and the city cookie | `RememberCity`, `lib/geo` | Remembers the last city so `/` can redirect. |
| `users.notifications` | `{ whatsapp, email, offers }` | Channel switches only. Nothing about what to be told. |
| `userSaved`, `userFollowing`, bookings, `listing_views` | various | Behaviour we already record but never feed back into ranking. |
| Filters | Explorer URL params (`when`, `price`, `min`/`max`, `area`, `time`, `covered`, `gear`, `offpeak`) | Per visit only. Forgotten on the next page. |

Gaps: no price range, timings, areas, party size or skill; nothing for signed-out visitors; behaviour is never
used; and each new kind of preference would need a schema change.

## 2. Model: one typed registry, not a column per preference

A **preference registry** in code (`src/lib/preferences/registry.ts`, client-safe), one entry per key:

```ts
definePref({
  key: "price.max",            // stable id
  type: "money",               // money | moneyRange | enum | enumSet | categorySet | areaSet | timeBands | number | bool
  scope: "global",             // global | perCategory (e.g. party size for sports, language for events)
  label: "Spend up to",
  default: null,
  ask: "onboarding" | "contextual" | "settings",  // where we ask for it
  infer: inferMaxPrice,        // optional: derive from behaviour
  apply: { search: (v, q) => ({ ...q, max: v }), rank: (v, card) => (card.priceFrom ?? 0) <= v ? 1 : -1 },
});
```

Day-one keys:

| Key | Type | Scope | Used for |
|---|---|---|---|
| `interests` | categorySet | global | Rails, ranking, notifications (replaces `users.interests`) |
| `cities` | citySet + home city | global | Default city, "also in Pune" when travelling |
| `areas` | areaSet | per city | Sort nearer first, default area filter (soft) |
| `price` | moneyRange | per top category | Default price filter, ranking |
| `times` | timeBands (`PLAY_BANDS`) × weekday/weekend | global | Sports time shortcuts preselected, "after work" event rails |
| `party` | number | per sport | Per-player split ("₹125 each for doubles" becomes "for your 6") |
| `skill` | enum | per sport | Beginner card shown or hidden, beginner-friendly sessions first |
| `gear` | bool | per sport | Default "paddles on rent" filter |
| `languages` | enumSet | events | Comedy and theatre in Hindi, Marathi or English |
| `notify` | enumSet | global | New in my interests, price drops, my usual slot is free |

Adding a preference is one registry entry and nothing else.

## 3. Storage

One new table (migration `0012_preferences`), the same shape in SQLite, libSQL, Postgres and MySQL:

```
user_preferences(
  user_id     text      -- users.id, or an anonymous id (see §4)
  key         text      -- registry key
  scope       text      -- '' for global, else 'sports/pickleball', 'city:c_nagpur', …
  value       json      -- validated against the registry's zod schema on write
  source      text      -- 'explicit' | 'inferred'
  confidence  real      -- 1 for explicit; 0–1 for inferred
  updated_at  text
  primary key (user_id, key, scope)
)
```

- Use a JSON column and keep values small. Never query inside the JSON; read all of a user's rows (dozens at most) and resolve in code.
- `users.interests` migrates into rows with `key = 'interests'` and `source = 'explicit'`. Keep the column for one release, written on both sides, then drop it.
- Repository: `repo.preferences.forUser(id)`, `upsert(rows)`, `clear(id, key?)`. Add round-trip tests across all four dialects, like `repository.test.ts`.

## 4. Signed-out visitors and merging

- Signed-out visitors get a random anonymous id in an httpOnly cookie (`lp_anon`, 1 year). Their preferences are stored against it in the same table, so the city picker, filters and "remember this" work before sign-in.
- On sign-in, rows under the anonymous id merge into the user's. An explicit value beats an inferred one; between two explicit values, the newer wins. Then the anonymous rows are deleted.
- No cookie consent is needed for the id itself (strictly functional). The legal page lists it.

## 5. Explicit vs inferred

- **Explicit**: onboarding, a "Your preferences" page in `/me`, and in-context prompts. An example of an in-context prompt: after a user applies the same price filter twice, ask "Always show under ₹500?" as a toast with one tap to accept.
- **Inferred**: a nightly job (or on each booking) derives values from bookings, saves, follows and views, for example:
  - `times`: the bands they booked in over the last 90 days.
  - `price`: the 80th percentile of what they paid, per top category.
  - `areas`: the areas of venues they booked or saved.
  - `party`: the median group size per sport.

  Stored with `source = 'inferred'` and a confidence. Inferred values only rank and preselect softly; they never hide results.
- **Transparency**: the preferences page shows inferred values as "We think you like…", each with edit and remove. Removing one stores an explicit "no" so it isn't inferred again.

## 6. Where preferences are used

One resolver, `getPreferences(viewer) → ResolvedPrefs`, cached per request. Consumers only read it:

| Consumer | Change |
|---|---|
| `getHome` | One rail per interest (not just `[0]`), ordered by confidence; "At your usual time" rail from `times`; "Near you" from `areas`. |
| `searchListings` | A `rank` boost from prefs (interest match, area, price fit, time fit) added to the relevance sort. No hard filters unless explicit and the user turned "always" on. |
| Explorer | Preselects the time band and gear filters from prefs, shown as removable chips ("Your usual: after work ✕") so it is never a hidden filter. |
| Venue page / booking | Per-player split uses `party`; booking date strip opens on their usual day and band. |
| Sports themes | Beginner card hidden for `skill ≥ intermediate`. |
| Notifications | "New pickleball courts near Dharampeth", "Your Thursday 7 PM is free at Smash Point", only for keys in `notify` and channels in `notifications`. |

## 7. Privacy and control

- `/me/preferences`: see everything, edit, "Forget all", and a switch to turn off inference entirely.
- Data export and account deletion include `user_preferences`.
- No sensitive inferences (age, gender, religion from event types). The registry has an `allowInfer` flag, off by default.

## 8. Rollout

1. Migration, registry, repository and resolver. Move `interests` across; keep behaviour identical. Ship.
2. Explicit editing: `/me/preferences` page and onboarding uses the registry (add price, times, areas).
3. Consumers: home rails from all interests, search ranking boost, Explorer preselects. Measure CTR and booking rate against a holdout.
4. Anonymous id and merge.
5. Inference job and the in-context prompts.
6. Notifications from preferences.

Each step stands alone and can be turned off with a flag.

## 9. Open questions

- Should explicit price limits ever hide results, or only rank them lower?
- Per-city or global time preferences for people who split time between cities?
- How long to keep inferred values without fresh behaviour (decay after 120 days?).
