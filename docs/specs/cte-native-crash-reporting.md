# Native crash reporting for Clear Text Editions

**Status:** Implementation and evidence plan, 2026-12-09

## Overview

Ethiopian Bible and Learn Thomas Aquinas need JavaScript and native crash reports from the Android and iOS releases. The next acceptance builds carry the verified Android startup dependency fix and the shared instrumentation. Library of Ages is an audit of the current implementation and signed builds.

## Execution plan

- The launch coordinator owns Sentio #725, dashboard access, build coordination and the evidence review.
- An integration engineer owns the CTE implementation. Run focused checks during implementation and the full candidate gate before signing.
- Independent verification checks Library of Ages and records the existing alert and privacy configuration. Reserve about two hours of engineering time for integration and artifact inspection. The four platform builds, matching-symbol checks and event delivery follow the available signing and dashboard access.

## Shared implementation

Both CTE apps use the same native entry point and build tooling. Each app supplies its own Sentry project and client DSN. Android package or iOS bundle identity, platform, native version and native build number identify the installed artifact. The internal test environment is labeled explicitly. Library of Ages remains an independent consumer with its existing runtime configuration.

## Evidence gates

- [ ] **Runtime** — Initialize the native reporter at the earliest supported Android and iOS hooks and JavaScript before mounting navigation or starting app work. Leave automatic crash handlers active and disable replay, profiling and transaction sampling. Use the SDK and native build integration compatible with the installed Expo release.
  _Proof: release artifact manifest or Info.plist, startup hook inspection, and a release-mode cold launch on both Android variants._
- [ ] **Data minimization** — Suppress default personal information, screenshots and view hierarchy. Keep uploads limited to diagnostic context. Strip user identity, credentials, request bodies, query parameters, breadcrumbs that can contain personal reading activity, receipt values, and unnecessary app state. Configure project-side scrubbing as a second layer for native and JavaScript events.
  _Proof: seed synthetic marker values, inspect the actual dashboard event JSON and attachments, and record which categories are present. Use test accounts only._
- [ ] **Artifacts** — Upload Metro source maps for the exact JavaScript bundle, the Android mapping and applicable native symbols, and iOS dSYMs. Scope the upload credential to the build environment. Keep the token outside app config and the bundle.
  _Proof: build upload results matched to Sentry artifact or debug identifiers, plus a source file and line for the JavaScript test and a readable application frame for the native test from each platform._
- [ ] **Event and alert delivery** — Provoke a labeled controlled JavaScript exception and a native fatal event in each app and platform using private release-mode verification artifacts. Guard fault injection at build time. Compare native package, build number and environment against the installed artifact. Check new-fatal alert routing and one actual notification with an existing authorized recipient.
  _Proof: eight dashboard event links or event IDs, an exact build and source mapping for each, and an alert delivery receipt. Final invitation artifacts contain no fault trigger._
- [ ] **Disclosures** — Update the existing Android and iOS privacy handoffs using the verified fields and data handling. Record the Library of Ages build evidence and gaps without widening its launch work.
  _Proof: the store handoff identifies the actual platform collection and distinguishes audit findings from observed events._

## Finish criteria

- A JavaScript exception and a native fatal event arrive for each Android and iOS CTE verification build and can be traced to the installed version. *Protects reliable diagnosis.*
- Observed payloads contain useful crash context and exclude synthetic credential and reading-history markers. *Protects tester privacy.*
- A new fatal issue reaches the approved alert destination. *Protects response time.*
- Verification uses the startup-fixed candidate and the acceptance builds contain no fault trigger. *Protects the tester rollout.*
