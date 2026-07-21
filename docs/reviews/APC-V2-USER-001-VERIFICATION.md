# APC-V2-USER-001 Verification

## Components reused

- Existing `CategoryModule`, `CategoryController`, `CategoryService`, `CategoryRepository`.
- Existing `categories` MongoDB collection.
- Existing `parentId` hierarchy model.
- Existing soft-delete and active/inactive category status behavior.
- Existing JWT and role guards.
- Existing shared `OpenAiClientService`.
- Existing Settings system and `setting_values` persistence.
- Existing Background Jobs registry, dispatcher, scheduler, worker and execution records.
- Existing admin category UI surface, repurposed as Category Discovery oversight.
- Existing project creation category selector, changed to consume `/categories/hierarchy`.

## Real provider and model used

- Runtime provider required: configured `OPENAI_API_KEY` through shared `OpenAiClientService`.
- Runtime model: `OPENAI_MODEL` when configured and not mock; otherwise `gpt-5`.
- Mock/runtime provider behavior: blocked.
- Development fallback behavior: removed.
- Local runtime provider status checked:

```text
if [ -n "$OPENAI_API_KEY" ]; then echo configured; else echo missing; fi
missing
```

## Initial persisted counts

- Automated unit verification used mocked real-provider response and verified persistence calls:
  - Root categories: 50
  - Subcategories: 50
  - Sub-subcategories: 50
  - Total upserts: 150
- Local authenticated runtime persistence with a real provider was not executed because `OPENAI_API_KEY` is missing in this environment.

## Verified hierarchy sample

- Automated DB-only hierarchy retrieval test verified:
  - Root: `Root`
  - Child: `Child`
  - AI provider invocation count during read: 0
- Local real-provider persisted root → subcategory → sub-subcategory chain was not verified because no real provider key is configured.

## Scheduler registration and execution result

- Registered job key:
  - `categories.discovery.refresh`
- Registered handler:
  - `CategoryDiscoveryJobHandler`
- Registered schedule ID:
  - `category-discovery-refresh`
- Schedule type:
  - `INTERVAL`
- Overlap policy:
  - `SINGLE_ACTIVE_EXECUTION`
- Automated test verified persisted interval is used to calculate schedule interval.
- Automated test verified due scheduling calls existing `triggerDueSchedules`.
- Local background job execution against real provider was not executed because no real provider key is configured.

## Persisted interval verification

- Setting key added:
  - `categories.discovery_refresh_interval_days`
- Default:
  - `30`
- Allowed range:
  - `15–90`
- Runtime source of truth:
  - Settings system via `SettingsService.effectiveValue`
- Environment variable role:
  - Initial default only through registry default value.
- Automated test verified a persisted value of `45` days changes schedule interval to `45 * 86,400,000 ms`.

## Incremental update result

- Implemented behavior:
  - Upsert by normalized slug.
  - Preserve existing category IDs on repeated refresh.
  - Preserve parent-child relationships.
  - Update rank, trend score, demand score, competition score, opportunity score, confidence, provider, model and verification metadata.
  - Preserve unchanged records.
  - Increment absence count for missing discovery records.
  - Mark inactive after configured repeated absence.
  - Never delete historical categories during refresh.
- Automated tests verified initial persistence and duplicate normalization.
- Local real-provider incremental refresh was not executed because no real provider key is configured.

## User DB-only retrieval verification

- Endpoint:
  - `GET /categories/hierarchy`
- Behavior:
  - Reads active categories from DB only.
  - Supports `market` and `language`.
  - Does not trigger discovery.
  - Does not invoke AI provider.
- Automated test result:
  - `ai.generate` was not called during hierarchy retrieval.

## Permissions verification

- User read endpoint:
  - `GET /categories/hierarchy`
  - DB-only read behavior.
- Admin-only endpoints:
  - `GET /categories/admin/discovery`
  - `POST /categories/admin/discovery/refresh`
  - `POST /categories/admin/discovery/run-if-due`
- Existing auth test suite passed.
- Sidebar category discovery navigation now requires `categories:write`.
- Add Category quick action was removed.
- Normal users still select root, subcategory, or sub-subcategory through project category selection.

## Test commands and exact results

```text
pnpm --filter @ai-publishing/api test -- category

> @ai-publishing/api@0.1.0 test /Users/ankitsaraf/Project Code/AI-publish_copany/Ai-Publish-company/apps/api
> jest --passWithNoTests "category"

PASS src/modules/category/category-discovery.service.spec.ts
  CategoryDiscoveryService
    ✓ invokes the real configured AI provider and persists hierarchy (6 ms)
    ✓ fails clearly when provider is missing or mock configured
    ✓ rejects invalid provider output
    ✓ normalizes duplicate root categories (1 ms)
    ✓ uses persisted interval for schedule registration and due scheduling (1 ms)
    ✓ prevents overlapping refresh executions (6 ms)
    ✓ retrieves user hierarchy from DB without invoking AI

Test Suites: 1 passed, 1 total
Tests: 7 passed, 7 total
Snapshots: 0 total
Time: 0.904 s
Ran all test suites matching /category/i.
```

```text
pnpm --filter @ai-publishing/api test -- settings background-job auth category

> @ai-publishing/api@0.1.0 test /Users/ankitsaraf/Project Code/AI-publish_copany/Ai-Publish-company/apps/api
> jest --passWithNoTests "settings" "background-job" "auth" "category"

PASS src/modules/auth/auth.stabilization.spec.ts
PASS src/modules/category/category-discovery.service.spec.ts

Test Suites: 2 passed, 2 total
Tests: 8 passed, 8 total
Snapshots: 0 total
Time: 0.798 s, estimated 1 s
Ran all test suites matching /settings|background-job|auth|category/i.
```

## Build result

```text
pnpm build

> ai-publishing-company@0.1.0 build /Users/ankitsaraf/Project Code/AI-publish_copany/Ai-Publish-company
> turbo build

Tasks:    5 successful, 5 total
Cached:   4 cached, 5 total
```

## Runtime verification result

- Local MongoDB was previously verified running in Docker.
- Real authenticated end-to-end provider-backed discovery was not executed because this environment has no configured `OPENAI_API_KEY`.
- Missing provider behavior is intentionally blocking and was verified by automated test.
- No fake development categories or mock provider fallback remain.

## Remaining blockers

- Configure a real `OPENAI_API_KEY` before running live category discovery.
- Execute authenticated runtime flow after provider configuration:
  - admin trigger refresh
  - worker execution success
  - persisted DB count verification
  - root → subcategory → sub-subcategory sample verification
  - normal user hierarchy retrieval verification
  - schedule due-time verification after changing persisted interval
- Audit/history event emission for category-level score changes remains limited to existing repository persistence; no dedicated category discovery audit event was added.
