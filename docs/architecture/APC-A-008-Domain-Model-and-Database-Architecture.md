# APC-A-008 --- Domain Model & Database Architecture

**Version:** 1.0\
**Status:** Architecture Locked

## Objective

Define the canonical domain model, persistence architecture,
repositories, and database design used by every APC engine.

------------------------------------------------------------------------

# 1. Architecture Principles

-   Single source of truth
-   Engine-independent domain models
-   Provider-agnostic persistence
-   Auditability
-   Versioning
-   Soft delete support
-   Repository pattern
-   Domain-driven design

**Locked Decision:** APC-A008-001

------------------------------------------------------------------------

# 2. Core Domain Aggregates

-   Book
-   Chapter
-   Section
-   PromptExecution
-   GenerationJob
-   EditorialJob
-   QualityJob
-   ExportJob
-   PublicationJob
-   WorkflowJob
-   KnowledgeDocument
-   User

------------------------------------------------------------------------

# 3. Entity Relationships

``` text
Book
 ├── Chapters
 │     └── Sections
 │
 ├── GenerationJob
 │      └── EditorialJob
 │              └── QualityJob
 │                      └── ExportJob
 │                              └── PublicationJob
 │
 └── WorkflowJob
```

------------------------------------------------------------------------

# 4. Database Collections

-   books
-   chapters
-   sections
-   prompt_templates
-   prompt_executions
-   generation_jobs
-   editorial_jobs
-   quality_jobs
-   export_jobs
-   publication_jobs
-   workflow_jobs
-   knowledge_documents
-   users
-   audit_logs

------------------------------------------------------------------------

# 5. Common Base Fields

-   id (UUID)
-   createdAt
-   updatedAt
-   createdBy
-   version
-   status
-   metadata
-   deletedAt
-   deletedBy

------------------------------------------------------------------------

# 6. Repository Contracts

-   BookRepository
-   ChapterRepository
-   SectionRepository
-   PromptRepository
-   KnowledgeRepository
-   WorkflowRepository
-   ExportRepository
-   PublicationRepository

------------------------------------------------------------------------

# 7. DTO Layer

-   CreateBookDto
-   UpdateBookDto
-   ChapterDto
-   SectionDto
-   WorkflowDto
-   ExportDto
-   PublicationDto

------------------------------------------------------------------------

# 8. Persistence Strategy

-   Repository Pattern
-   Mapper Layer
-   Domain Models
-   DTO Separation
-   Optimistic Versioning

------------------------------------------------------------------------

# 9. Index Strategy

Indexes:

-   bookId
-   workflowId
-   status
-   version
-   createdAt
-   updatedAt
-   Full-text search

------------------------------------------------------------------------

# 10. Validation Rules

-   Immutable IDs
-   Status transition validation
-   Referential integrity
-   Required aggregate ownership
-   Version conflict detection

------------------------------------------------------------------------

# 11. Folder Structure

``` text
src/
  domain/
    models/
    value-objects/
    enums/
    repositories/
  persistence/
    mongo/
    mappers/
  dto/
```

------------------------------------------------------------------------

# 12. Testing Strategy

-   Domain model tests
-   Repository tests
-   Mapping tests
-   Persistence integration
-   Migration tests

------------------------------------------------------------------------

# 13. Sprint Mapping

A8.1 Domain Models

A8.2 Database Schema

A8.3 Repository Layer

A8.4 DTOs & Mappers

A8.5 Integration Testing

------------------------------------------------------------------------

# 14. Traceability

Implements:

-   APC-R-001 → APC-R-007
-   APC-G-001 → APC-G-005
-   APC-A-001 → APC-A-007
-   APC Editorial Engine Architecture

------------------------------------------------------------------------

## Next Architecture Document

**APC-A-009 --- API & Integration Architecture**
