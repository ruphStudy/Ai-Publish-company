# APC-A-001 --- Prompt Orchestrator Architecture

**Version:** 1.0\
**Status:** Architecture Locked

## Objective

Design the central orchestration engine responsible for building,
validating, optimising and routing every AI prompt used by APC.

------------------------------------------------------------------------

## Responsibilities

-   Template selection
-   Context building
-   Knowledge injection
-   Editorial rule injection
-   Audience profile injection
-   Terminology management
-   Token budgeting
-   Prompt validation
-   Model routing
-   Provider abstraction
-   Response parsing

Locked Decision: APC-A001-001

------------------------------------------------------------------------

## Prompt Flow

Book Request

↓

Prompt Template Resolver

↓

Context Builder

↓

Knowledge Injection

↓

Editorial Rule Injection

↓

Audience Profile Injection

↓

Token Budget Manager

↓

Prompt Validator

↓

Model Router

↓

AI Provider Adapter

↓

Response Parser

------------------------------------------------------------------------

## Core Modules

-   PromptTemplateManager
-   ContextBuilder
-   KnowledgeInjector
-   EditorialRuleInjector
-   AudienceProfileManager
-   TerminologyManager
-   TokenBudgetManager
-   PromptValidator
-   ModelRouter
-   AIProviderAdapter
-   ResponseParser

------------------------------------------------------------------------

## Prompt Types

-   Book Planning
-   Chapter Generation
-   Section Generation
-   Example Generation
-   Exercise Generation
-   Diagram Generation
-   Editorial Review
-   Quality Review
-   Accessibility Review
-   Export Preparation

Locked Decision: APC-A001-002

------------------------------------------------------------------------

## Domain Models

-   PromptTemplate
-   PromptVersion
-   PromptExecution
-   PromptContext
-   AudienceProfile
-   EditorialProfile
-   TokenBudget
-   AIRequest
-   AIResponse

------------------------------------------------------------------------

## Folder Structure

src/ - engines/prompt/ - builders/ - validators/ - templates/ -
injectors/ - routing/ - parsers/ - providers/ - services/ -
interfaces/ - models/

------------------------------------------------------------------------

## API

POST /prompt/execute

Request: - promptType - templateVersion - contextId - modelPreference

Response: - executionId - modelUsed - tokensUsed - output - warnings

------------------------------------------------------------------------

## Configuration

-   Default Provider
-   Routing Rules
-   Token Limits
-   Temperature
-   Retry Policy
-   Timeout
-   Prompt Version

------------------------------------------------------------------------

## Error Handling

-   Missing variables
-   Invalid template
-   Context overflow
-   Provider failure
-   Timeout
-   Retry
-   Audit logging

------------------------------------------------------------------------

## Testing

-   Unit
-   Routing
-   Validation
-   Token budget
-   Mock provider
-   End-to-end

------------------------------------------------------------------------

## Sprint Plan

A1.1 PromptTemplateManager

A1.2 ContextBuilder

A1.3 Validator & TokenBudgetManager

A1.4 ModelRouter & ProviderAdapter

A1.5 ResponseParser & Integration

------------------------------------------------------------------------

## Traceability

Implements: - APC-R-001 → APC-R-007 - APC-G-001 → APC-G-005 -
APC-Editorial-Engine-Architecture

------------------------------------------------------------------------

## Next

APC-A-002 --- AI Generation Engine Architecture
