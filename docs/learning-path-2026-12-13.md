# Inguardy Learning Path • 13 December 2026

## Diagnosis

The published catalog was intact. Both courses required active access. The shared placement bank was a draft and both course policies were REQUIRED. A temporary service flag allowed a direct start at Foundations before first publication.

The Academy route selected one eligible course, falling back to the first when the URL had no matching ID. The shared-course branch in `getManagedCourse` returned CONFIGURING with an empty lessons array before a starting assignment existed. The only module renderer was inside the LEARNING branch. Even after enrollment, the video query looked up only OPEN lessons and the cover route required playback access. The shared placement action resolved the beginning of the entire path independently of the selected course, which explained the 1.1 button on the technical view.

The page and managed API are dynamic. Managed requests bypass the browser cache and API responses use private, no-store headers. Changing a cache setting would have left the empty result and the rendering condition intact.

## Changes for students

- All Courses combines the two eligible course records in path order. Filters use their slugs, accept old IDs and keep an explicit Persian language selection in the URL. The published course, module and lesson hierarchy determines visibility. Stored lesson positions determine order. Module groups and durations are calculated from these records, including later additions to the same series.
- The pre-enrollment catalog does not create an enrollment. Locked rows expose display fields and a session-authenticated cover endpoint. That endpoint checks the current published hierarchy, course eligibility and active READY version, then validates the cover name. It does not provide a media directory, video ID, playlist, transcript, quiz answers or streaming token. Captions, protected player, playback reports, HLS assets and quiz submission keep their own server checks.
- The header counts only completed work as completed. Progress percentages use required lessons as the denominator. Exemptions remove required work without passing the lesson. Direct entry, placement assignment and advancement between courses remain explicit actions. A passing quiz opens the next eligible published lesson. Any required final remains in force.
- The page shows the current lesson and verified remaining time. Home and Dashboard use the same calculation for start, continue, pending quiz and completion. Placement questions, score ranges and category minimums remain under Placement Tests. Publishing an assessment remains a separate administrator decision.
- Current module and lesson description fields were blank. The interface uses course descriptions or the first and last lesson titles for module summaries and the configured quiz requirement for lesson summaries. Authored descriptions take precedence. No copy was written into educational records.

## Scope

The release uses the live source baseline. Only the following application and test files are included.

- `src/server/academy/path.ts`
- `src/server/academy/managed.ts`
- `src/server/academy/placement-learner.ts`
- `src/lib/academy/learner.ts`
- `src/lib/academy/placement.ts`
- `src/components/academy/ManagedCourse.tsx`
- `src/components/academy/Placement.tsx`
- `src/components/academy/ContinueLearning.tsx`
- `src/app/dashboard/page.tsx`
- `src/app/dashboard/home/page.tsx`
- `src/app/dashboard/academy/page.tsx`
- `scripts/placement-bank-test.ts`
- `src/lib/language-context.tsx`
- `src/lib/academy/overview.ts`
- `src/server/academy/overview.ts`
- `src/components/academy/LearningPath.tsx`
- `src/components/academy/LearningWidget.tsx`
- `src/server/academy/overview.test.ts`

## Verification and release record


| Check | Result |
| --- | --- |
| TypeScript | `npm run typecheck` passed in the workspace and in the isolated Linux release directory. |
| Lint | `npm run lint` exited successfully in both environments. Warnings remain in unrelated files. |
| Workspace tests | `npm test` passed 117 of 117. `npm run test:academy` passed 34 of 34. |
| Production baseline tests | The deployed branch has a smaller general suite. All 76 general and 34 Academy tests passed. These results overlap with the workspace tests. |
| Integration | The publication, per-course placement and shared bank suites passed in a separate PostgreSQL database. The HTTP and worker suite passed for protected HLS, replacement, quiz boundaries, exams, access expiry, progress preservation and resets. |
| Assessment audit | The production draft has 20 selected questions. All 21 raw scores matched the configured ranges. With 2/4 risk answers the 18-point case fell back to 1.1. With 3/4 the 19-point case reached 5.1. All five destinations resolved to published READY versions. |
| Media audit | The existing validator checked all 30 active lesson videos including covers, captions, quiz settings, playlist timing, segment presence and encrypted audio/video samples from all 120 renditions. Total duration was 13,048 seconds. |
| Browser scenarios with synthetic content | In a disposable database with regular accounts, verified viewing records were supplied for the quiz tests. A 3/5 submission kept the next lesson locked and showed the pending quiz widget. A 4/5 retry opened the next lesson. The browser session then submitted the remaining quizzes over the authenticated API. It verified 1.10 → 2.0 and transitions from 2.4, 3.7 and 4.4 to their next modules, ending at the completed widget. |
| Synthetic placement | A separate, synthetic 20-question test was used only in preview. A completed result persisted on refresh. Accepting 5.1 left 26 earlier rows exempt with no completions and only the assigned lesson open. The live draft was never used for an attempt. |

## Production rollout

The first build generated 68 static pages. It was activated with a versioned Next directory after schema, source, service, migration history and database backups, archive checks and an idle video worker check. The release changed the two course policies from REQUIRED to OPTIONAL, advanced the respective course revisions from 14 to 15 and 28 to 29 and disabled the temporary launch override. No schema migration, placement publication, course import, quiz rewrite or student reset was performed. Other course fields, the placement bank, learning records and private media were checked independently.

The first production browser run also revealed a race on brand-new accounts. Checking an account for the first time can create a trial. The page read course access just before that operation returned. This could show an empty catalog for a single visit even though the dashboard already showed the new trial. The follow-up orders subscription initialization before the eligibility read on Academy and on the shared widget. It does not change trial policy or grant access to expired subscribers.

## Limitations

Chrome with Playwright device profiles was used for mobile and tablet layouts. This exercises Chromium at the target sizes, including touch input and Persian direction. It does not certify native Safari, physical Android hardware or every video frame. Placement and the full quiz progression were exercised with isolated test data so that the production assessment and genuine progress were untouched.


## Final live verification

The two-file follow-up for first visits was activated at 11:32:51 Istanbul time on 13 December 2026. The production build `.next-path-20261213-r2` generated 68 of 68 static pages. Academy remains dynamically rendered. Both services were active, and the public Academy, Dashboard and Home JavaScript hashes matched the verified Linux build. All 18 installed source and test files matched the release manifests.

| Live check using isolated regular accounts | Observed result |
| --- | --- |
| New subscriber and newly activated trial | 30 lessons on the first visit. No enrollment from browsing. |
| All Courses, Foundations, Technical Analysis | 30, 10 and 20 lessons respectively. Module counts were 10, 5, 7, 4 and 4. The technical list started at 2.0. All 30 covers decoded and all five sections expanded. |
| Refresh, back, forward and filter selection | Correct course and lesson counts persisted. Only one filter had the selected style. |
| Technical locks and subscription | Locked lesson detail, captions, playback and quiz requests returned 403. An expired subscriber saw the renewal requirement, with course and cover requests denied. Anonymous course, cover, playlist, key and segment requests returned 401. |
| Direct start and return | Only 1.1 opened. Its quiz remained unavailable. After pause, the next authenticated HLS session resumed at the verified position of 7,050 ms. Home and Dashboard both displayed the returning state. |
| Mobile and RTL | Pixel 7, iPhone 13 and iPad viewport checks passed on Chromium for horizontal overflow, locked dialogs and Persian layout. |
| Data integrity | Both services active. Checksums for 13,547 private files matched. The pre-release content, enrollment, progress, playback, attempt, assessment, publishing and migration records matched the final checksums, with the two approved policy and revision fields excluded from the course comparison. All temporary production accounts were removed. The production bank remains one unpublished draft with zero attempts. |

The renewal banner visible in some captures reflects the temporary QA accounts' short access window. No real student's account was used.

### Production screenshots

- [All Courses](../audit-screenshots/learning-path-20261213/01-curriculum.png)
- [Expanded technical modules](../audit-screenshots/learning-path-20261213/02-technical-expanded.png)
- [Locked lesson dialog](../audit-screenshots/learning-path-20261213/03-prerequisites.png)
- [Mobile technical module](../audit-screenshots/learning-path-20261213/04-technical-mobile.png)
- [Persian interface](../audit-screenshots/learning-path-20261213/05-persian.png)
- [Continue Learning](../audit-screenshots/learning-path-20261213/06-continue.png)
- [Home widget](../audit-screenshots/learning-path-20261213/07-home-widget.png)
- [Expired subscription](../audit-screenshots/learning-path-20261213/08-subscription.png)

