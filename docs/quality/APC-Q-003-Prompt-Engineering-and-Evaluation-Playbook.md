# APC-Q-003 --- Prompt Engineering & Evaluation Playbook

**Version:** 1.0\
**Status:** Prompt Standard (Locked)

## Purpose

Define the standards for designing, evaluating, versioning, and
continuously improving prompts used throughout APC. Every AI interaction
must follow this playbook to ensure consistent, high-quality book
generation.

------------------------------------------------------------------------

# 1. Prompt Engineering Principles

-   Reader-first output
-   Clear role definition
-   Explicit objectives
-   Structured instructions
-   Deterministic formatting
-   Quality before speed
-   Minimize hallucinations
-   Encourage self-review

------------------------------------------------------------------------

# 2. Prompt Categories

-   Market Research
-   Topic Discovery
-   Book Planning
-   Outline Generation
-   Chapter Planning
-   Chapter Writing
-   Editorial Review
-   Fact Verification
-   Reader Persona Review
-   Quality Evaluation
-   Regeneration
-   Export Preparation

------------------------------------------------------------------------

# 3. Standard Prompt Template

Every prompt should define:

-   Role
-   Goal
-   Context
-   Constraints
-   Expected Output
-   Evaluation Criteria
-   Output Format

------------------------------------------------------------------------

# 4. Prompt Lifecycle

Research → Design → Test → Evaluate → Improve → Version → Deploy →
Monitor

------------------------------------------------------------------------

# 5. Context Injection Standards

Include only the information required for the current task:

-   Book metadata
-   Target audience
-   Writing style
-   Chapter context
-   Previous chapter summary
-   Terminology glossary
-   Quality rules

Avoid unnecessary context to reduce cost and improve focus.

------------------------------------------------------------------------

# 6. Prompt Versioning

Each prompt should have:

-   Prompt ID
-   Version
-   Author
-   Date
-   Purpose
-   Supported Models
-   Change Log

------------------------------------------------------------------------

# 7. Evaluation Framework

Evaluate prompts using:

-   Output quality
-   Instruction adherence
-   Consistency
-   Hallucination rate
-   Readability
-   Token efficiency
-   Cost per execution
-   Regeneration frequency

------------------------------------------------------------------------

# 8. Regeneration Strategy

Regenerate when:

-   Quality threshold is not met
-   Facts cannot be verified
-   Repetition exceeds limits
-   Reader engagement is weak
-   Formatting is incorrect

Prefer targeted regeneration over regenerating the entire chapter.

------------------------------------------------------------------------

# 9. Prompt Optimization Guidelines

-   Remove ambiguity
-   Reduce unnecessary tokens
-   Keep instructions modular
-   Reuse validated templates
-   Optimize context size
-   Track prompt performance

------------------------------------------------------------------------

# 10. Multi-Agent Prompt Workflow

Writer → Reviewer → Editor → Fact Checker → Reader Persona → Quality
Evaluator → Final Approval

Each stage has its own specialized prompt.

------------------------------------------------------------------------

# 11. Prompt Repository Standards

Organize prompts by category:

prompts/ - research/ - planning/ - writing/ - editorial/ - quality/ -
export/ - shared/

Each prompt is reusable, version-controlled, and documented.

------------------------------------------------------------------------

# 12. KPIs

Track:

-   Average quality score
-   Prompt success rate
-   Retry rate
-   Cost per book
-   Tokens per chapter
-   Average execution time
-   Reader satisfaction

------------------------------------------------------------------------

# 13. Continuous Learning

Improve prompts using:

-   Reader feedback
-   Editorial observations
-   Benchmark comparisons
-   Failed generations
-   Successful publications

------------------------------------------------------------------------

# 14. Governance

A prompt may be promoted to production only if it:

-   Produces consistent results
-   Meets APC-Q-001 quality thresholds
-   Passes evaluation across multiple test cases
-   Improves or maintains reader experience

------------------------------------------------------------------------

# 15. Traceability

Works with:

-   APC-Q-001 Publishing Quality Framework
-   APC-Q-002 Gold Standard Book Specification
-   APC-R-001 → APC-R-007
-   APC-G-001 → APC-G-005
-   APC-A-001 → APC-A-010

This playbook governs all prompt engineering and evaluation activities
within APC.
