# APC-A-007 --- Workflow & Pipeline Architecture

**Version:** 1.0 **Status:** Architecture Locked

## Objective

Define the orchestration layer that coordinates every APC engine from
book request to publisher-ready package using reliable, event-driven
workflows.

------------------------------------------------------------------------

# 1. Responsibilities

-   Orchestrate end-to-end workflow
-   Manage job lifecycle
-   Coordinate engine execution
-   Handle retries and recovery
-   Maintain audit trail
-   Publish workflow events
-   Monitor pipeline health

Locked Decision: APC-A007-001

------------------------------------------------------------------------

# 2. End-to-End Pipeline

Book Request ↓ Prompt Orchestrator ↓ Knowledge & Research ↓ AI
Generation ↓ Editorial Review ↓ Quality Review ↓ Export & Packaging ↓
Publication Pipeline ↓ Publisher Adapter ↓ Completed

------------------------------------------------------------------------

# 3. Workflow States

-   CREATED
-   PLANNING
-   GENERATING
-   EDITORIAL_REVIEW
-   QUALITY_REVIEW
-   EXPORTING
-   PACKAGING
-   READY_FOR_PUBLICATION
-   PUBLISHED
-   FAILED
-   CANCELLED

Locked Decision: APC-A007-002

------------------------------------------------------------------------

# 4. Core Modules

-   WorkflowCoordinator
-   PipelineExecutor
-   StateManager
-   EventBus
-   RetryManager
-   RecoveryManager
-   AuditLogger
-   MonitoringService
-   NotificationService

------------------------------------------------------------------------

# 5. Execution Strategy

Sequential: - Planning - Editorial - Quality - Publishing

Parallel: - Chapter generation - Example generation - Diagram
generation - Export artifact generation

------------------------------------------------------------------------

# 6. Event Model

Events: - WorkflowStarted - StageCompleted - StageFailed -
RetryTriggered - QualityPassed - ExportCompleted - PublicationCompleted

------------------------------------------------------------------------

# 7. Domain Models

-   WorkflowJob
-   WorkflowState
-   PipelineStage
-   WorkflowEvent
-   RetryPolicy
-   AuditRecord
-   PipelineMetrics

------------------------------------------------------------------------

# 8. Folder Structure

src/ workflow/ coordinator/ pipeline/ state/ events/ retry/ recovery/
monitoring/ services/ interfaces/ models/

------------------------------------------------------------------------

# 9. API Contracts

POST /workflow/start

GET /workflow/{jobId}

POST /workflow/{jobId}/retry

POST /workflow/{jobId}/cancel

------------------------------------------------------------------------

# 10. Configuration

-   Pipeline profile
-   Retry policy
-   Parallel execution limits
-   Timeout rules
-   Event persistence
-   Monitoring intervals

------------------------------------------------------------------------

# 11. Error Handling

-   Stage rollback
-   Resume from checkpoint
-   Retry failed stage
-   Dead-letter queue
-   Audit logging

------------------------------------------------------------------------

# 12. Testing Strategy

-   Workflow integration tests
-   State transition tests
-   Retry tests
-   Recovery tests
-   End-to-end pipeline tests

------------------------------------------------------------------------

# 13. Sprint Mapping

A7.1 WorkflowCoordinator

A7.2 StateManager & EventBus

A7.3 Retry & Recovery

A7.4 Monitoring

A7.5 Integration Testing

------------------------------------------------------------------------

# 14. Traceability

Implements: - APC-R-001 → APC-R-007 - APC-G-001 → APC-G-005 - APC-A-001
→ APC-A-006 - APC Editorial Engine Architecture

------------------------------------------------------------------------

## Next Architecture Document

APC-A-008 --- Domain Model & Database Architecture
