# APC-V2-USER-000 Verification

## Components reused

- Existing NestJS AuthModule, JwtAuthGuard, RolesGuard, Roles decorator, bcrypt password hashing, JWT access/refresh/session behavior.
- Existing User Mongoose entity and auth response mapping.
- Existing SettingsModule and SettingsService for persisted registration availability.
- Existing shared AppRole/AppPermission permission model.
- Existing React auth provider, API client, protected route shell, navigation registry, UI primitives, and route lazy-loading.

## Registration endpoint

- Endpoint: `POST /api/v1/auth/register`
- Public endpoint creates users with role `author`.
- Public payload role values are ignored and cannot create `admin`.
- Email is normalized before duplicate checks and persistence.
- Password is hashed through the existing auth password hashing convention.
- Response returns safe auth/user data only.
- Registration availability is checked through persisted setting `auth.public_registration_enabled`.

## Registration page

- Route: `/auth/register`
- Fields implemented:
  - Full name
  - Email
  - Password
  - Confirm password
  - Accept Terms
  - Register button
  - Login link
- Client validation implemented for required fields, email format, password length, password confirmation, and terms acceptance.
- Registration unavailable state reads `GET /api/v1/auth/registration/status`.

## Default AUTHOR role verification

Runtime result:

```text
register 201 author
```

Automated test coverage:

```text
registers normalized AUTHOR and ignores public role payload
```

## ADMIN user management verification

- Admin user management API:
  - `GET /api/v1/users`
  - `POST /api/v1/users`
  - `PATCH /api/v1/users/:id`
- Admin user management UI:
  - Route: `/users`
  - Requires `users:read`
  - Supports create, edit, activate/deactivate, reset password, and role assignment where authorized.

Runtime result:

```text
admin create user 201 author
```

## Role assignment verification

Runtime result:

```text
admin promote user 200 admin
promoted login 200 admin true
```

Automated test coverage:

```text
admin manual create AUTHOR and ADMIN
admin role assignment update
```

## AUTHOR login verification

Runtime result:

```text
author login 200 author true
author logout 204
```

## ADMIN login verification

Runtime result:

```text
admin login 200 admin
```

## Route separation verification

- AUTHOR navigation is limited by permission metadata.
- Admin-only UI routes are protected by permission checks:
  - `/users`
  - `/settings`
  - `/categories`
  - `/operations/jobs`
  - `/operations/resilience`
- Public route added:
  - `/auth/register`

## API permission verification

Runtime result:

```text
author forbidden 403 403 403 403
```

Verified AUTHOR denial for:

- `GET /api/v1/users`
- `GET /api/v1/background-jobs/executions`
- `GET /api/v1/settings`
- `GET /api/v1/categories/admin/discovery`

## Registration setting verification

- Persisted setting key: `auth.public_registration_enabled`
- Default: `true`
- Runtime status endpoint result:

```text
registration status 200 true
```

Automated test coverage:

```text
registration disabled rejection
```

## Test commands and exact results

Command:

```text
pnpm --filter @ai-publishing/api test -- auth
```

Output:

```text
> @ai-publishing/api@0.1.0 test /Users/ankitsaraf/Project Code/AI-publish_copany/Ai-Publish-company/apps/api
> jest --passWithNoTests "auth"

PASS src/modules/auth/auth.stabilization.spec.ts
(node:86392) [MONGOOSE] Warning: Duplicate schema index on {"email":1} found. This is often due to declaring an index using both "index: true" and "schema.index()". Please remove the duplicate index definition.
(Use `node --trace-warnings ...` to show where the warning was created)
PASS src/modules/auth/auth-user-management.spec.ts

Test Suites: 2 passed, 2 total
Tests:       7 passed, 7 total
Snapshots:   0 total
Time:        1.865 s, estimated 2 s
Ran all test suites matching /auth/i.
```

## Build result

Command:

```text
pnpm build
```

Output:

```text
> ai-publishing-company@0.1.0 build /Users/ankitsaraf/Project Code/AI-publish_copany/Ai-Publish-company
> turbo build

• turbo 2.10.4

   • Packages in scope: @ai-publishing/api, @ai-publishing/config, @ai-publishing/logger, @ai-publishing/shared, @ai-publishing/web
   • Running build in 5 packages
   • Remote caching disabled

@ai-publishing/logger:build: cache hit, replaying logs 0283b9a129949952
@ai-publishing/config:build: cache hit, replaying logs 307a2192800e77d8
@ai-publishing/shared:build: cache hit, replaying logs 65fb9b3072065526
@ai-publishing/logger:build: 
@ai-publishing/logger:build: > @ai-publishing/logger@0.1.0 build /Users/ankitsaraf/Project Code/AI-publish_copany/Ai-Publish-company/packages/logger
@ai-publishing/logger:build: > tsc -p tsconfig.json
@ai-publishing/logger:build: 
@ai-publishing/shared:build: 
@ai-publishing/config:build: 
@ai-publishing/config:build: > @ai-publishing/config@0.1.0 build /Users/ankitsaraf/Project Code/AI-publish_copany/Ai-Publish-company/packages/config
@ai-publishing/shared:build: > @ai-publishing/shared@0.1.0 build /Users/ankitsaraf/Project Code/AI-publish_copany/Ai-Publish-company/packages/shared
@ai-publishing/shared:build: > tsc -p tsconfig.json
@ai-publishing/shared:build: 
@ai-publishing/config:build: > tsc -p tsconfig.json
@ai-publishing/config:build: 
@ai-publishing/web:build: cache miss, executing 3a6c7c53aa69b29b
@ai-publishing/api:build: cache miss, executing 5a0043338d96b6f0
@ai-publishing/api:build: 
@ai-publishing/api:build: > @ai-publishing/api@0.1.0 build /Users/ankitsaraf/Project Code/AI-publish_copany/Ai-Publish-company/apps/api
@ai-publishing/api:build: > nest build
@ai-publishing/api:build: 
@ai-publishing/web:build: 
@ai-publishing/web:build: > @ai-publishing/web@0.1.0 build /Users/ankitsaraf/Project Code/AI-publish_copany/Ai-Publish-company/apps/web
@ai-publishing/web:build: > tsc -b && vite build
@ai-publishing/web:build: 
@ai-publishing/api:build: >  SWC  Running...
@ai-publishing/api:build: Successfully compiled: 911 files with swc (475.16ms)
@ai-publishing/web:build: vite v6.4.3 building for production...
@ai-publishing/web:build: transforming...
@ai-publishing/web:build: ✓ 2532 modules transformed.
@ai-publishing/web:build: rendering chunks...
@ai-publishing/web:build: computing gzip size...
@ai-publishing/web:build: dist/index.html                            0.64 kB │ gzip:   0.34 kB
@ai-publishing/web:build: dist/assets/index-CFS6aGO3.css            54.48 kB │ gzip:   9.93 kB
@ai-publishing/web:build: dist/assets/skeleton-D-2_VsFb.js           0.21 kB │ gzip:   0.17 kB
@ai-publishing/web:build: dist/assets/plus-BLycXwBZ.js               0.32 kB │ gzip:   0.25 kB
@ai-publishing/web:build: dist/assets/search-BZ-sN_cg.js             0.34 kB │ gzip:   0.27 kB
@ai-publishing/web:build: dist/assets/circle-check-Mjm_6_f5.js       0.34 kB │ gzip:   0.27 kB
@ai-publishing/web:build: dist/assets/rotate-ccw-P7LpOtEb.js         0.37 kB │ gzip:   0.29 kB
@ai-publishing/web:build: dist/assets/circle-alert-DuBCoJDi.js       0.42 kB │ gzip:   0.29 kB
@ai-publishing/web:build: dist/assets/refresh-cw-D-jAdhVh.js         0.49 kB │ gzip:   0.32 kB
@ai-publishing/web:build: dist/assets/save-IfOjhG-l.js               0.50 kB │ gzip:   0.33 kB
@ai-publishing/web:build: dist/assets/textarea-B5tLJcxS.js           0.55 kB │ gzip:   0.35 kB
@ai-publishing/web:build: dist/assets/progress-BDuXlUtt.js           0.63 kB │ gzip:   0.42 kB
@ai-publishing/web:build: dist/assets/filter-CDA3aTwA.js             0.67 kB │ gzip:   0.33 kB
@ai-publishing/web:build: dist/assets/zap-N3LlocZx.js                0.76 kB │ gzip:   0.40 kB
@ai-publishing/web:build: dist/assets/index-CsLW6ZIn.js              0.77 kB │ gzip:   0.42 kB
@ai-publishing/web:build: dist/assets/file-text-DgfHAWMu.js          0.88 kB │ gzip:   0.43 kB
@ai-publishing/web:build: dist/assets/card-DdWbVUlV.js               1.06 kB │ gzip:   0.41 kB
@ai-publishing/web:build: dist/assets/label-FCjezJ3v.js              1.13 kB │ gzip:   0.60 kB
@ai-publishing/web:build: dist/assets/shield-alert-Cll6XQw0.js       1.13 kB │ gzip:   0.50 kB
@ai-publishing/web:build: dist/assets/settings-2-Bw2JfvOo.js         1.23 kB │ gzip:   0.53 kB
@ai-publishing/web:build: dist/assets/category-api-CIkcj1WZ.js       1.29 kB │ gzip:   0.57 kB
@ai-publishing/web:build: dist/assets/triangle-alert--sUPstVc.js     1.31 kB │ gzip:   0.58 kB
@ai-publishing/web:build: dist/assets/table-BjUEK3ay.js              1.66 kB │ gzip:   0.59 kB
@ai-publishing/web:build: dist/assets/index-2FiLDlUR.js              1.90 kB │ gzip:   0.86 kB
@ai-publishing/web:build: dist/assets/index-BrpZxr2G.js              2.18 kB │ gzip:   0.98 kB
@ai-publishing/web:build: dist/assets/login-B2tmxFf1.js              2.20 kB │ gzip:   1.12 kB
@ai-publishing/web:build: dist/assets/dialog-DRkMjG2S.js             2.22 kB │ gzip:   0.87 kB
@ai-publishing/web:build: dist/assets/index-CxrMrlow.js              2.28 kB │ gzip:   1.02 kB
@ai-publishing/web:build: dist/assets/index-CuseWh_f.js              2.38 kB │ gzip:   1.06 kB
@ai-publishing/web:build: dist/assets/index-BQs_NHQM.js              2.75 kB │ gzip:   1.04 kB
@ai-publishing/web:build: dist/assets/index-DSmlmLBs.js              3.41 kB │ gzip:   1.37 kB
@ai-publishing/web:build: dist/assets/index-AjPrkEyg.js              3.58 kB │ gzip:   1.32 kB
@ai-publishing/web:build: dist/assets/switch-DVBbMMZW.js             3.82 kB │ gzip:   1.68 kB
@ai-publishing/web:build: dist/assets/users-Dm25KAik.js              3.90 kB │ gzip:   1.49 kB
@ai-publishing/web:build: dist/assets/register-DD8cl2gD.js           4.21 kB │ gzip:   1.82 kB
@ai-publishing/web:build: dist/assets/index-CNbYTh-S.js              4.28 kB │ gzip:   1.58 kB
@ai-publishing/web:build: dist/assets/dashboard-DbYNwP-5.js          5.63 kB │ gzip:   1.94 kB
@ai-publishing/web:build: dist/assets/index-DVQmIKdh.js              6.21 kB │ gzip:   1.97 kB
@ai-publishing/web:build: dist/assets/settings-eV90KB0i.js           7.60 kB │ gzip:   2.75 kB
@ai-publishing/web:build: dist/assets/categories-DFuaZfZa.js         8.12 kB │ gzip:   2.62 kB
@ai-publishing/web:build: dist/assets/index-Bot2I-R0.js              9.07 kB │ gzip:   2.72 kB
@ai-publishing/web:build: dist/assets/select-B2OHoUMG.js            22.50 kB │ gzip:   7.80 kB
@ai-publishing/web:build: dist/assets/projects-nsjlkt4c.js          25.99 kB │ gzip:   7.48 kB
@ai-publishing/web:build: dist/assets/query-Cr6quNCQ.js             42.04 kB │ gzip:  12.69 kB
@ai-publishing/web:build: dist/assets/vendor-DFgCVWBU.js            51.10 kB │ gzip:  18.11 kB
@ai-publishing/web:build: dist/assets/dashboard-shell-BDfqDXsA.js  177.90 kB │ gzip:  32.79 kB
@ai-publishing/web:build: dist/assets/index-Bet8qZuf.js            408.33 kB │ gzip: 131.45 kB
@ai-publishing/web:build: dist/assets/charts-Bus_j57d.js           432.16 kB │ gzip: 115.21 kB
@ai-publishing/web:build: ✓ built in 3.59s

 Tasks:    5 successful, 5 total
Cached:    3 cached, 5 total
  Time:    8.418s 
```

## Runtime verification

Command executed against local API:

```text
node --input-type=commonjs -e '...'
```

Output:

```text
register 201 author
author login 200 author true
author forbidden 403 403 403 403
author logout 204
admin login 200 admin
admin create user 201 author
admin promote user 200 admin
promoted login 200 admin true
registration status 200 true
```

## Remaining blockers

- Mongoose duplicate email index warning remains in existing User schema configuration.
- Runtime UI navigation was verified through route/permission implementation and API authorization; full browser-click verification was not executed in this run.
