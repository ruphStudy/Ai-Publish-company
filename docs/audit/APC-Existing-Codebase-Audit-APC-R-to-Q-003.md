
# APC Existing Codebase Audit Against APC-R-001 → APC-Q-003

**Codebase reviewed:** `Ai-Publish-company copy(4).zip`  
**Audit type:** Implementation coverage and gap analysis  
**Status labels:** `DONE`, `NEEDS MODIFICATION`, `NEEDS IMPLEMENTATION`

## Important audit note

The existing application is already a large, modular NestJS + React publishing platform. It is not a bootstrap-stage project. It already contains authentication, domain entities, MongoDB repositories, background jobs, AI providers, book planning, chapter generation, review, export, publishing integrations, analytics, dashboards, and resilience modules.

The correct path is therefore an **upgrade and alignment plan**, not rebuilding APC from the beginning.

---

# Section 1 — DONE

## 1. Project bootstrap and monorepo foundation — DONE
Evidence:
- Root workspace, Turbo, pnpm workspace, TypeScript, ESLint, Prettier
- `package.json`
- `pnpm-workspace.yaml`
- `turbo.json`
- `apps/api`
- `apps/web`
- `packages`

## 2. Backend application foundation — DONE
Evidence:
- NestJS modular API
- Global configuration, logging, security, performance, AI and platform modules
- `apps/api/src/app.module.ts`

## 3. Frontend application foundation — DONE
Evidence:
- React/Vite application
- Auth, projects, workflow, dashboards, settings and operational UI features
- `apps/web/src`

## 4. Core domain models and MongoDB persistence — DONE
Evidence:
- Entities and repositories exist across book, project, generation, metadata, export, publishing, analytics and workflow modules
- Mongoose integration through `DatabaseModule`

## 5. Authentication and user management — DONE
Evidence:
- JWT auth
- Registration/login/refresh
- Roles and guards
- Admin user management
- `apps/api/src/modules/auth`

## 6. Provider-agnostic AI foundation — DONE
Evidence:
- AI provider interface and factory
- OpenAI implementation
- Mock provider
- `apps/api/src/core/ai`

## 7. Book project lifecycle — DONE
Evidence:
- Book project entities, APIs, repositories and validation
- Generation request lifecycle and stage tracking
- `apps/api/src/modules/book-project`

## 8. Background jobs, retries, cancellation and recovery — DONE
Evidence:
- Job registry, worker, scheduler, dispatcher
- Cancellation, checkpoint and retry support
- Dead-letter/retry-pending generation states
- `apps/api/src/modules/background-jobs`
- `apps/api/src/modules/resilience`

## 9. Market intelligence foundation — DONE
Evidence:
- Amazon and Google Trends provider structure
- Data normalization
- Classification
- Opportunity scoring
- Trend history and monitoring
- `apps/api/src/modules/market-intelligence`

## 10. Book strategy, blueprint, outline and chapter planning — DONE
Evidence:
- Research
- Knowledge synthesis
- Book strategy
- Blueprint
- Outline
- Chapter planning
- Structured JSON schemas
- `book-planning-prompt.builder.ts`
- `book-planning-orchestrator.service.ts`

## 11. Reader and audience context in planning — DONE
Evidence:
- Target audience
- Reader problems and goals
- Reader knowledge level
- Reader transformation
- Reader persona
- Audience alignment
- `book-planning-prompt.builder.ts`
- `book-blueprint.engine.ts`

## 12. Chapter-by-chapter generation — DONE
Evidence:
- Stable chapter keys
- Previous-chapter summary and transition context
- Per-chapter retries
- Continuity metadata
- `book-writing-orchestrator.service.ts`
- `book-chapter-generation.service.ts`

## 13. Chapter self-review — DONE
Evidence:
- Reviews duplication, grammar, readability, tone, objectives and structure
- Pass/recoverable/fail status
- Targeted chapter retry
- `book-chapter-generation.service.ts`
- `book-writing-prompt.builder.ts`

## 14. Whole-book finalization workflow — DONE
Evidence:
- Manuscript assembly
- Consistency review
- Duplication review
- Factual confidence review
- Front matter
- Back matter
- Language/style pass
- Final quality evaluation
- `book-finalization-orchestrator.service.ts`

## 15. Glossary and back-matter generation — DONE
Evidence:
- Glossary candidates
- Glossary persistence
- Back-matter artifact generation
- `book-finalization.repository.ts`
- `book-finalization-orchestrator.service.ts`

## 16. Fact and consistency module foundation — DONE
Evidence:
- Claim extraction
- Consistency checks
- Review entities, repositories and services
- `apps/api/src/modules/fact-consistency`

## 17. Plagiarism detection module foundation — DONE
Evidence:
- Dedicated module, engine, strategies and persistence
- `apps/api/src/modules/plagiarism-detection`

## 18. Content improvement module — DONE
Evidence:
- Dedicated content improvement workflow
- `apps/api/src/modules/content-improvement`

## 19. Metadata, cover prompt and table of contents — DONE
Evidence:
- Book metadata engine
- Cover prompt module
- TOC module
- `apps/api/src/modules/book-metadata`
- `apps/api/src/modules/cover-prompt`
- `apps/api/src/modules/table-of-contents`

## 20. Export format foundation — DONE
Evidence:
- PDF
- Print PDF
- EPUB
- DOCX
- ZIP
- `apps/api/src/modules/export/export.providers.ts`

## 21. Publishing provider architecture — DONE
Evidence:
- Amazon KDP
- Draft2Digital
- Google Play Books
- Multi-platform workflow
- Status synchronization and publishing history

## 22. Analytics and feedback infrastructure foundation — DONE
Evidence:
- Book analytics
- Sales ingestion
- Royalty ingestion
- Opportunity analytics
- AI insights
- Dashboards

## 23. Operational concerns — DONE
Evidence:
- Logging
- Correlation IDs
- Rate limiting
- Security headers
- Audit logs
- Performance interception
- Cache, queue and storage abstractions

---

# Section 2 — NEEDS MODIFICATION

## 1. Prompt Orchestrator must become a true centralized prompt registry — NEEDS MODIFICATION
Current state:
- Prompt builders exist separately in multiple modules.
- Prompt versions are mostly environment strings such as `v1`.

Required change:
- Central prompt registry
- Prompt IDs, versions, purpose, model compatibility and changelog
- Shared reusable rules
- Prompt promotion and rollback
- Prompt performance records

## 2. Chapter prompt must fully enforce APC-Q-002 chapter structure — NEEDS MODIFICATION
Current schema includes:
- Introduction
- Sections
- Examples
- Case studies
- Action steps
- Summary
- Transition

Missing or not strictly enforced:
- Learning objectives in final chapter output
- Why the topic matters
- Best practices
- Common mistakes
- Key takeaways
- Exercises/reflection as a distinct field
- Explicit what/why/how/where/when coverage
- Preview of next chapter as a controlled standard

## 3. Teaching sequence must be encoded, not only implied — NEEDS MODIFICATION
Required sequence:
- Concept
- Why it matters
- How it works
- Practical example
- Common mistakes
- Best practice
- Summary

Current planning supports several pieces, but chapter generation does not strictly validate this sequence.

## 4. Quality framework must match the locked APC-Q-001 scoring model — NEEDS MODIFICATION
Current state:
- Quality review uses language, content and structure strategies.
- Finalization contains multiple quality metrics.

Required change:
- One canonical 100-point scoring model
- Exact dimension weights
- Chapter thresholds
- Book thresholds
- Blocking vs warning rules
- Publish/repair/reject decision
- Score versioning and evidence

## 5. Quality evaluation must produce actionable issue locations — NEEDS MODIFICATION
Current output often contains chapter/section references, but all quality engines should consistently return:
- Chapter key
- Section key
- Paragraph or content range
- Rule violated
- Severity
- Suggested correction
- Auto-fix eligibility

## 6. Regeneration must become targeted at section/paragraph level — NEEDS MODIFICATION
Current state:
- Failed chapter self-review causes chapter regeneration.
- Finalization supports corrections.

Required change:
- Section-only regeneration
- Paragraph-only repair
- Issue-specific prompt
- Preserve unaffected content
- Compare before/after quality score

## 7. Research engine requires stronger real-source acquisition and verification — NEEDS MODIFICATION
Current state:
- Research references and source types are modeled.
- Market providers exist.
- AI can generate reference candidates.

Required change:
- Actual authoritative source retrieval
- Source snapshots
- Claim-to-source mapping
- Verification timestamps
- Source reliability scoring
- Contradiction resolution
- Unsupported claim blocking

## 8. Citation management must be connected to manuscript text — NEEDS MODIFICATION
Current state:
- Research references exist.
- Fact consistency can detect citation-like patterns.

Required change:
- Persistent claim IDs
- Inline citation markers
- Bibliography generation
- Citation style configuration
- Broken/missing citation validation
- Source-to-chapter traceability

## 9. Reader persona evaluation must become an independent review stage — NEEDS MODIFICATION
Current state:
- Reader persona is used in planning.
- Audience alignment is scored.

Required change:
- Beginner/intermediate/expert simulated readers
- Confusion points
- Boredom/repetition signals
- Practical usefulness
- Motivation to continue
- Persona-specific acceptance results

## 10. Reader experience evaluation must be strengthened — NEEDS MODIFICATION
Required measurable dimensions:
- Engagement
- Pacing
- Curiosity
- Cognitive load
- Progression
- Clarity
- Chapter-to-chapter momentum
- Satisfaction likelihood

## 11. Competitive benchmark support must be added to market intelligence — NEEDS MODIFICATION
Current state:
- Market and opportunity intelligence exists.

Required change:
- Comparable-book ingestion
- Table-of-contents comparison
- Review-theme analysis
- Content-gap analysis
- Differentiation score
- Benchmark quality comparison without copying protected text

## 12. Editorial engine must operate at manuscript depth — NEEDS MODIFICATION
Current state:
- Self-review and final language/style pass exist.

Required change:
- Developmental edit
- Structural edit
- Line edit
- Copy edit
- Proofread
- Separate findings and acceptance gates for each pass

## 13. Terminology control must be enforced during generation — NEEDS MODIFICATION
Current state:
- Terminology and glossary data exist.

Required change:
- Approved term registry
- Forbidden variants
- First-use definition rule
- Cross-chapter terminology validation
- Automatic terminology correction

## 14. Example and case-study quality validation must be stronger — NEEDS MODIFICATION
Required checks:
- Relevance
- Realism
- Correctness
- Diversity
- No duplication
- Appropriate audience level
- Clear explanation after example
- Fictional/synthetic example labeling where applicable

## 15. Visual-content planning needs structured artifacts — NEEDS MODIFICATION
Current state:
- Outline can request examples and warnings.
- Export supports text content.

Required change:
- Diagram specifications
- Table specifications
- Figure/callout entities
- Captions
- Placement rules
- Asset references
- Rendering pipeline integration

## 16. Accessibility must be added to content and export validation — NEEDS MODIFICATION
Missing or incomplete:
- Alt text
- Semantic heading validation
- Accessible tables
- Color/contrast metadata
- Link text quality
- Reading order
- EPUB accessibility metadata
- Accessibility report and blocking gate

## 17. PDF export is too basic for professional publication — NEEDS MODIFICATION
Current implementation:
- Simple title, TOC and plain chapter text
- Markdown symbols removed
- Fixed margin

Required change:
- Professional typography
- Page size and trim configuration
- Headers/footers
- Page numbers
- Styles
- Proper TOC pagination
- Widows/orphans
- Hyphenation
- Images/tables/callouts
- Front/back matter
- Print bleed and margin validation
- Font embedding/licensing validation

## 18. Print PDF is not truly print-specific — NEEDS MODIFICATION
Current state:
- It reuses normal PDF and renames the file.

Required change:
- Trim size
- Bleed
- Gutter
- Mirrored margins
- Spine calculations where needed
- Print-safe images
- KDP print validation

## 19. EPUB export needs professional EPUB3 compliance — NEEDS MODIFICATION
Required:
- Semantic XHTML
- Navigation document
- Landmarks
- Accessibility metadata
- Alt text
- CSS and typography
- Internal links
- Cover handling
- EPUBCheck validation

## 20. DOCX export is too plain — NEEDS MODIFICATION
Required:
- Named styles
- Proper page breaks
- Header/footer
- TOC fields
- Lists, tables, code blocks and callouts
- Front/back matter
- Image and caption support

## 21. Cover pipeline is incomplete — NEEDS MODIFICATION
Current state:
- Cover prompt exists.
- `CoverMergeEngine.merge()` returns unchanged manuscript.

Required:
- Cover asset creation/import
- Front cover validation
- Print wrap generation
- Spine/back cover
- Resolution and aspect checks
- Metadata and rights tracking
- Merge into export packages

## 22. Asset packaging is a placeholder — NEEDS MODIFICATION
Current state:
- `AssetPackagingEngine.package()` does nothing.

Required:
- Gather covers, images, fonts, diagrams and source files
- Checksums
- Manifest
- Rights/license metadata
- Missing-asset validation

## 23. Publication compliance should be standards-driven — NEEDS MODIFICATION
Current modules exist, but need alignment with:
- KDP metadata and file rules
- EPUB validation
- Accessibility standards
- ISBN/imprint rules
- Category-specific disclaimers
- Platform-specific package checks

## 24. Prompt cost and quality analytics must be connected — NEEDS MODIFICATION
Current:
- Token usage and cost calculator exist.
- Analytics infrastructure exists.

Required:
- Cost by prompt ID/version/model
- Quality score by prompt version
- Retry rate
- Regeneration rate
- Cost per accepted chapter
- Cost per publication-ready book
- Automated model-routing evidence

## 25. Feedback loop must update prompts and quality rules — NEEDS MODIFICATION
Current:
- Sales, analytics and AI insights modules exist.

Required:
- Reader feedback ingestion
- Review-topic extraction
- Completion and abandonment signals where available
- Link feedback to book version, chapter and prompt version
- Controlled prompt experiment and promotion process

## 26. Existing duplicate/parallel generation modules need consolidation — NEEDS MODIFICATION
The codebase contains overlapping responsibilities:
- `book-project`
- `outline`
- `chapter-generator`
- `ai-writing`
- `quality-review`
- `content-improvement`

Required:
- Decide canonical production pipeline
- Mark legacy paths
- Remove or isolate duplicate flows
- Prevent inconsistent prompts and scoring

## 27. End-to-end traceability must be completed — NEEDS MODIFICATION
Required chain:
- Source
- Knowledge item
- Strategy
- Blueprint
- Outline node
- Chapter plan
- Generated section
- Review finding
- Revision
- Quality score
- Export artifact
- Publication package
- Sales/reader feedback

## 28. Test coverage must be expanded around book quality — NEEDS MODIFICATION
Existing tests cover several services and validators, but required:
- Golden-book fixtures
- Prompt contract tests
- Quality threshold tests
- Deterministic mock generation
- Export visual/structural validation
- End-to-end book generation
- Regression comparison across prompt versions

---

# Section 3 — NEEDS IMPLEMENTATION

## 1. Central Prompt Registry and Prompt Experiment System — NEEDS IMPLEMENTATION
A dedicated system for:
- Prompt metadata
- Version history
- Test cases
- Evaluation runs
- Promotion/rollback
- A/B comparison

## 2. Reader Experience Engine — NEEDS IMPLEMENTATION
Independent scoring for:
- Engagement
- Pacing
- Curiosity
- Cognitive load
- Progression
- Satisfaction
- Continue-reading likelihood

## 3. Reader Persona Simulation Engine — NEEDS IMPLEMENTATION
Multiple simulated reader profiles with separate findings and scores.

## 4. Competitive Benchmark Engine — NEEDS IMPLEMENTATION
Compares APC's planned/generated book against market expectations and identified content gaps.

## 5. Full Citation and Evidence Engine — NEEDS IMPLEMENTATION
Claim-level source mapping, inline citations, bibliography and verification gates.

## 6. Accessibility Engine — NEEDS IMPLEMENTATION
Content, assets, EPUB and PDF accessibility checks with an acceptance report.

## 7. Structured Visual Content Engine — NEEDS IMPLEMENTATION
Diagram/table/callout specifications, generation/import, captions, alt text and rendering.

## 8. Professional Typesetting Engine — NEEDS IMPLEMENTATION
A real publication layout layer for print PDF, digital PDF, EPUB and DOCX.

## 9. Gold Standard Benchmark Suite — NEEDS IMPLEMENTATION
Curated test books/chapters used to compare:
- Prompt versions
- Models
- Editorial rules
- Quality scoring
- Export quality

## 10. Prompt-to-Outcome Learning Loop — NEEDS IMPLEMENTATION
Connect prompt/model/version decisions to:
- Quality
- Cost
- Reader feedback
- Sales
- Regeneration
- Publication success

---

# Consolidated Status List

| # | Implementation Point | Status |
|---:|---|---|
| 1 | Project bootstrap and monorepo | DONE |
| 2 | Backend NestJS foundation | DONE |
| 3 | React frontend foundation | DONE |
| 4 | Domain models and repositories | DONE |
| 5 | Authentication and user management | DONE |
| 6 | Provider-agnostic AI layer | DONE |
| 7 | Book project lifecycle | DONE |
| 8 | Queue, retries, cancellation and recovery | DONE |
| 9 | Market intelligence foundation | DONE |
| 10 | Research/planning stage orchestration | DONE |
| 11 | Book strategy and blueprint | DONE |
| 12 | Outline generation | DONE |
| 13 | Chapter planning | DONE |
| 14 | Chapter generation | DONE |
| 15 | Chapter continuity | DONE |
| 16 | Chapter self-review | DONE |
| 17 | Whole-book finalization | DONE |
| 18 | Consistency and duplication review | DONE |
| 19 | Factual confidence foundation | DONE |
| 20 | Glossary/back matter | DONE |
| 21 | Plagiarism module foundation | DONE |
| 22 | Metadata, cover prompt and TOC | DONE |
| 23 | Export format foundation | DONE |
| 24 | Publishing provider foundation | DONE |
| 25 | Analytics and operational dashboards | DONE |
| 26 | Central prompt registry | NEEDS IMPLEMENTATION |
| 27 | Prompt lifecycle/version governance | NEEDS MODIFICATION |
| 28 | APC-Q-002 chapter contract | NEEDS MODIFICATION |
| 29 | Teaching-sequence enforcement | NEEDS MODIFICATION |
| 30 | Canonical APC-Q-001 100-point scoring | NEEDS MODIFICATION |
| 31 | Actionable quality finding locations | NEEDS MODIFICATION |
| 32 | Section/paragraph targeted regeneration | NEEDS MODIFICATION |
| 33 | Authoritative research acquisition | NEEDS MODIFICATION |
| 34 | Citation and evidence engine | NEEDS IMPLEMENTATION |
| 35 | Reader persona simulation | NEEDS IMPLEMENTATION |
| 36 | Reader experience engine | NEEDS IMPLEMENTATION |
| 37 | Competitive benchmark engine | NEEDS IMPLEMENTATION |
| 38 | Multi-pass professional editorial engine | NEEDS MODIFICATION |
| 39 | Terminology enforcement | NEEDS MODIFICATION |
| 40 | Example/case-study validation | NEEDS MODIFICATION |
| 41 | Structured visual content engine | NEEDS IMPLEMENTATION |
| 42 | Accessibility engine | NEEDS IMPLEMENTATION |
| 43 | Professional PDF typesetting | NEEDS MODIFICATION |
| 44 | True print-PDF generation | NEEDS MODIFICATION |
| 45 | EPUB3 compliance and validation | NEEDS MODIFICATION |
| 46 | Professional DOCX output | NEEDS MODIFICATION |
| 47 | Complete cover production pipeline | NEEDS MODIFICATION |
| 48 | Asset packaging implementation | NEEDS MODIFICATION |
| 49 | Standards-driven publication compliance | NEEDS MODIFICATION |
| 50 | Prompt cost-to-quality analytics | NEEDS MODIFICATION |
| 51 | Reader/sales feedback learning loop | NEEDS MODIFICATION |
| 52 | Duplicate pipeline consolidation | NEEDS MODIFICATION |
| 53 | End-to-end artifact traceability | NEEDS MODIFICATION |
| 54 | Gold-standard regression suite | NEEDS IMPLEMENTATION |
| 55 | End-to-end quality and export tests | NEEDS MODIFICATION |

---

# Final Audit Conclusion

The codebase already covers the majority of the **platform and workflow architecture**. It should not be restarted.

However, it does **not yet fully implement the complete publishing-quality system defined by APC-R through APC-Q-003**.

The largest remaining gap is not basic application development. It is the layer that turns an existing AI book generator into a reliably professional publishing system:

1. Canonical quality scoring
2. Prompt governance
3. Strong evidence and citations
4. Reader-experience evaluation
5. Competitive benchmarking
6. Accessibility
7. Professional typesetting and export
8. Targeted regeneration
9. Feedback-driven learning
10. Consolidation of overlapping generation paths

Recommended next action: convert the `NEEDS MODIFICATION` and `NEEDS IMPLEMENTATION` items into upgrade sprints, while preserving all `DONE` modules.
