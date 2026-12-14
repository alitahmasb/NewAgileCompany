# Product vision and scope

## Vision

**Enterprise IT Project Intelligence Copilot** is an enterprise IT Project Intelligence Platform that maintains an independent **Digital Brain** for each project. It brings project knowledge, documents, contracts, actions, meetings, correspondence context, risks and decisions together so leaders and delivery teams can ask questions, understand evidence and make timely decisions. It is more than project administration: it preserves, analyzes and connects organizational project knowledge.

The system should answer questions such as: “What is the current state of Agrino?”, “What are the most important risks?”, “Which actions are overdue?”, “What decisions were made in meetings?”, “Which contracts are nearing expiry?”, “Which contractor has the weakest performance?”, “Why is the project delayed?”, and “Which documents contradict one another?” Answers must provide source citations and honor access permissions.

## Strategic goals

| ID | Goal |
| --- | --- |
| GOAL-01 | Create a 360-degree view of projects. |
| GOAL-02 | Create an organizational project knowledge base. |
| GOAL-03 | Reduce dependence of knowledge on individuals. |
| GOAL-04 | Automate intelligent management-report production. |
| GOAL-05 | Discover risks automatically. |
| GOAL-06 | Provide an AI-based management assistant. |
| GOAL-07 | Continuously monitor projects. |
| GOAL-08 | Increase expert productivity. |

## Current-phase scope

Included: Project Management; Document Intelligence; Contract Management; Meeting Intelligence; Action Management; Outlook Integration; RAG; Chat; Reporting; Background AI; PowerPoint Generation; Blueprint Generation; Risk Detection; and Smart Worklist.

Also specified as platform subsystems and capabilities: Email Intelligence (Outlook source), Organization Knowledge, Project Knowledge Graph, Executive Copilot, Folder Intelligence, Speech Intelligence, dashboards, and output generation.

Excluded from this phase: an organizational correspondence system, enterprise BPM, ERP, financial system, and HR system. Do not treat Outlook email intelligence as authorization to build a separate correspondence-management system.

## Specified outputs

The platform must be capable of producing Word, PDF, Excel, PowerPoint, Architecture Diagram, Flow Diagram, Blueprint, Dashboard, Executive Summary and Comparative Report. Presentation Generator (SUB-12) additionally names Word, PDF, PowerPoint, Blueprint, Diagram and Timeline. These are output requirements; template, export fidelity, ownership and per-report format availability remain to be defined.

## Project types

| Type | Characteristics |
| --- | --- |
| **Project Type A — Internal Project** | No contract; may have multiple Jira projects; internal team; internal budget. |
| **Project Type B — Outsourced Project** | Contract, contractor, amendments, guarantees, and payments. |

These are source-defined characteristics, not validation rules. Confirm whether optionality or exceptions apply before enforcing them in data validation.

## Personas

Personas below are role-oriented interpretations of the specified users and access levels; job titles and organization-specific roles require confirmation.

| Persona | Need |
| --- | --- |
| Project member / expert | Find project evidence, manage actions, contribute documents and meeting knowledge. |
| Project manager | See project status, schedule, KPIs, risks, delayed actions, meetings and contracts in one view. |
| Department manager | Monitor department projects and resolve worklist items within department authority. |
| Executive / senior manager | Compare project health, contractor performance, risks and management reports across authorized scope. |
| System administrator | Configure system-level access and operations without bypassing audit or content authorization. |

## Success measures

Use these as measures to instrument and baseline; the SPS provides no numerical adoption or quality targets beyond the NFRs below.

- Project coverage and completeness of the Project 360 view.
- Share of supported document/meeting/email items successfully extracted, classified, linked, and cited.
- Action ownership and overdue-action visibility; reduction in time spent gathering project status.
- Citation correctness, answer usefulness, and rate of contradictions surfaced for review.
- Risk detection precision/recall and proportion of findings accepted or dismissed by reviewers.
- Reporting turnaround time and expert productivity.
- Zero unauthorized content in retrieval/model context or returned citations in security tests.
- NFR achievement: chat response <= 5 seconds; RAG retrieval <= 3 seconds; availability 99.9%; and stated scale of 10,000+ projects, 50,000,000+ documents and 100,000,000+ RAG chunks.

Metric formulas, baselines, measurement windows, dataset labels, and acceptance thresholds (other than explicit NFRs) are open product decisions; do not invent them.

## Product principles

1. Each project has a distinct, permission-scoped Digital Brain.
2. Evidence and citations accompany AI-generated insights.
3. Human review resolves missing or conflicting data and approves consequential records.
4. Authorization happens before retrieval and model use.
5. Outputs should support decisions, not conceal uncertainty or substitute generated content for authoritative records.

## Explicit non-goals and open decisions

This is not a replacement for the excluded enterprise systems, a fully autonomous decision-maker, or a commitment to a specific LLM, embedding model, vector database, graph database, identity provider, or deployment environment. Clarify project/department hierarchy, organization boundaries, Jira ingestion details, required output formats per report, retention, legal handling, and business definitions of “overdue,” “near expiry,” “weakest contractor,” and “project health” before making them hard validation or scoring rules.
