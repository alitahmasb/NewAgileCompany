#!/usr/bin/env python3
"""
Python LLM Tools for Enterprise IT Project Intelligence Copilot (ADR-004).

Zero-dependency Python 3.11 CLI & library invoked by the API Gateway / .NET Core
LLM Runtime via stdin/stdout JSON (or wrapped via app.py FastAPI service).

Capabilities:
  - hash_and_chunk: SHA-256 deduplication (ADR-010) + semantic overlapping chunks
  - analyze_meeting: Transcript & meeting note parser for decisions, candidate
    actions, and Smart Worklist flags (Unknown Attendees, Unknown Meeting Time,
    Missing Action Owner)
  - detect_contradictions_and_risks: Background AI scanner for the 7 SPS risk
    categories and Data Conflict / Missing Contract Data worklist items
  - build_knowledge_graph: Builds Project Knowledge Graph (SUB-08) nodes/edges
    strictly over pre-authorized entities supplied by the API policy layer
"""

from __future__ import annotations

import hashlib
import json
import re
import sys
from datetime import datetime, timezone
from typing import Any


def compute_sha256(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def hash_and_chunk(payload: dict[str, Any]) -> dict[str, Any]:
    content = str(payload.get("content", "")).strip()
    max_chars = int(payload.get("maxChars", 650))
    overlap = int(payload.get("overlap", 100))

    sha256_hash = compute_sha256(content)
    byte_size = len(content.encode("utf-8"))

    # Normalize whitespace while preserving paragraph structure
    paragraphs = [p.strip() for p in re.split(r"\n{2,}", content) if p.strip()]
    chunks: list[dict[str, Any]] = []
    buffer = ""
    chunk_index = 0

    for para in paragraphs:
        if len(buffer) + len(para) + 2 <= max_chars:
            buffer = f"{buffer}\n\n{para}".strip() if buffer else para
        else:
            if buffer:
                chunks.append(
                    {
                        "chunkIndex": chunk_index,
                        "content": buffer,
                        "charCount": len(buffer),
                    }
                )
                chunk_index += 1
                tail = buffer[-overlap:].strip() if overlap > 0 and len(buffer) > overlap else ""
                buffer = f"{tail}\n\n{para}".strip() if tail else para
            else:
                # Single long paragraph fallback
                start = 0
                while start < len(para):
                    end = min(start + max_chars, len(para))
                    piece = para[start:end].strip()
                    if piece:
                        chunks.append(
                            {
                                "chunkIndex": chunk_index,
                                "content": piece,
                                "charCount": len(piece),
                            }
                        )
                        chunk_index += 1
                    if end >= len(para):
                        break
                    start = max(end - overlap, start + 1)
                buffer = ""

    if buffer:
        chunks.append(
            {
                "chunkIndex": chunk_index,
                "content": buffer,
                "charCount": len(buffer),
            }
        )

    # Auto-tag & classify heuristics
    lower = content.lower()
    tags: list[str] = []
    classification = "Technical"
    if any(k in lower for k in ["contract", "amendment", "guarantee", "sla", "penalty", "قرارداد", "تضمین"]):
        classification = "Contractual"
        tags.append("contract")
    elif any(k in lower for k in ["meeting", "minutes", "attendees", "decision", "جلسه", "مصوبه"]):
        classification = "MeetingMinutes"
        tags.append("meeting")
    elif any(k in lower for k in ["risk", "delay", "blocker", "mitigation", "ریسک", "تاخیر"]):
        classification = "RiskReport"
        tags.append("risk")
    elif any(k in lower for k in ["architecture", "api", "database", "security", "معماری", "امنیت"]):
        classification = "Architecture"
        tags.append("architecture")

    for kw in ["jira", "outlook", "security", "budget", "milestone", "vendor", "compliance", "delivery"]:
        if kw in lower and kw not in tags:
            tags.append(kw)

    return {
        "sha256Hash": sha256_hash,
        "byteSize": byte_size,
        "classification": classification,
        "tags": ",".join(tags) if tags else "general",
        "chunks": chunks,
    }


def analyze_meeting(payload: dict[str, Any]) -> dict[str, Any]:
    title = str(payload.get("title", "")).strip()
    meeting_date = str(payload.get("meetingDate", "")).strip()
    attendees_raw = str(payload.get("attendees", "")).strip()
    transcript = str(payload.get("transcript", "")).strip()

    worklist_items: list[dict[str, str]] = []
    if not attendees_raw or attendees_raw.lower() in {"tbd", "unknown", "n/a"}:
        worklist_items.append(
            {
                "reason": "Unknown Attendees",
                "summary": f"Meeting '{title}' has missing or unresolved attendee list.",
            }
        )
    if not meeting_date or meeting_date.lower() in {"tbd", "unknown"}:
        worklist_items.append(
            {
                "reason": "Unknown Meeting Time",
                "summary": f"Meeting '{title}' does not include a confirmed date/time.",
            }
        )

    lines = [ln.strip() for ln in transcript.splitlines() if ln.strip()]
    decisions: list[str] = []
    candidate_actions: list[dict[str, Any]] = []
    candidate_risks: list[dict[str, str]] = []

    decision_pat = re.compile(r"^(?:decision|decided|agreed|مصوبه|تصمیم)\s*[:\-–]\s*(.+)$", re.IGNORECASE)
    action_pat = re.compile(r"^(?:action|todo|task|اقدام)\s*[:\-–]\s*(.+)$", re.IGNORECASE)
    risk_pat = re.compile(r"^(?:risk|blocker|warning|ریسک|خطر)\s*[:\-–]\s*(.+)$", re.IGNORECASE)
    owner_pat = re.compile(r"\((?:owner|assignee|مسئول)\s*[:=]\s*([^,)]+)(?:,\s*(?:due|موعد)\s*[:=]\s*([^)]+))?\)", re.IGNORECASE)

    for ln in lines:
        dm = decision_pat.match(ln)
        if dm:
            decisions.append(dm.group(1).strip())
            continue
        am = action_pat.match(ln)
        if am:
            body = am.group(1).strip()
            om = owner_pat.search(body)
            owner = om.group(1).strip() if om and om.group(1) else ""
            due = om.group(2).strip() if om and om.group(2) else ""
            clean_title = owner_pat.sub("", body).strip(" -–")
            candidate_actions.append(
                {
                    "title": clean_title or body,
                    "ownerName": owner,
                    "dueDate": due,
                }
            )
            if not owner or owner.lower() in {"tbd", "unknown", "unassigned"}:
                worklist_items.append(
                    {
                        "reason": "Missing Action Owner",
                        "summary": f"Candidate action '{clean_title or body}' from meeting '{title}' has no confirmed owner.",
                    }
                )
            continue
        rm = risk_pat.match(ln)
        if rm:
            candidate_risks.append(
                {
                    "title": rm.group(1).strip()[:120],
                    "category": "Schedule" if "delay" in ln.lower() or "تاخیر" in ln else "Governance",
                    "severity": "High",
                    "description": rm.group(1).strip(),
                }
            )

    summary_sentences = [ln for ln in lines if not decision_pat.match(ln) and not action_pat.match(ln)][:3]
    summary = " ".join(summary_sentences)[:500] or f"Meeting '{title}' recorded with {len(decisions)} decision(s) and {len(candidate_actions)} candidate action(s)."

    return {
        "summary": summary,
        "decisions": decisions,
        "candidateActions": candidate_actions,
        "candidateRisks": candidate_risks,
        "worklistItems": worklist_items,
    }


def detect_contradictions_and_risks(payload: dict[str, Any]) -> dict[str, Any]:
    project = payload.get("project", {})
    contracts = payload.get("contracts", [])
    actions = payload.get("actions", [])
    documents = payload.get("documents", [])
    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%d")

    candidate_risks: list[dict[str, str]] = []
    worklist_items: list[dict[str, str]] = []

    # 1. Check overdue or blocked actions -> Schedule / Dependency risk
    delayed_or_blocked = [
        a for a in actions if a.get("status") in ("Delayed", "Blocked") or (
            a.get("dueDate") and a.get("dueDate") < now_iso and a.get("status") not in ("Completed", "Cancelled")
        )
    ]
    if delayed_or_blocked:
        titles = ", ".join(a.get("title", "Action") for a in delayed_or_blocked[:3])
        candidate_risks.append(
            {
                "title": f"{len(delayed_or_blocked)} action(s) delayed or past due",
                "category": "Schedule",
                "severity": "High" if len(delayed_or_blocked) >= 2 else "Medium",
                "description": f"Delayed/blocked actions impacting schedule: {titles}.",
                "sourceReference": "SUB-05 Actions Analysis",
            }
        )

    # Check missing action owners -> Smart Worklist
    for a in actions:
        if not str(a.get("ownerName", "")).strip():
            worklist_items.append(
                {
                    "reason": "Missing Action Owner",
                    "sourceEntityType": "Action",
                    "sourceEntityId": a.get("id"),
                    "summary": f"Action '{a.get('title')}' lacks an assigned owner.",
                }
            )

    # 2. Contract expiry & missing contract data (Type B Outsourced)
    if project.get("projectType") == "Outsourced":
        if not contracts:
            worklist_items.append(
                {
                    "reason": "Missing Contract Data",
                    "sourceEntityType": "Project",
                    "sourceEntityId": project.get("id"),
                    "summary": f"Outsourced project '{project.get('name')}' has no registered contract record.",
                }
            )
            candidate_risks.append(
                {
                    "title": "Outsourced project missing contract record",
                    "category": "Contract",
                    "severity": "High",
                    "description": "Type B outsourced project does not have an active contract linked for deliverable/expiry governance.",
                    "sourceReference": "SUB-03 Contract Completeness Check",
                }
            )
        for c in contracts:
            expiry = str(c.get("expiryDate", ""))
            if expiry and expiry <= "2027-02-28":
                candidate_risks.append(
                    {
                        "title": f"Contract {c.get('contractNumber')} nearing expiry ({expiry})",
                        "category": "Contract",
                        "severity": "High",
                        "description": f"Contract with {c.get('contractorName')} expires on {expiry}; renewal or amendment review required.",
                        "sourceReference": f"Contract #{c.get('contractNumber')}",
                    }
                )
            if not c.get("guaranteeExpiry"):
                worklist_items.append(
                    {
                        "reason": "Missing Contract Data",
                        "sourceEntityType": "Contract",
                        "sourceEntityId": c.get("id"),
                        "summary": f"Contract '{c.get('contractNumber')}' is missing bank guarantee expiry date.",
                    }
                )
            total_del = int(c.get("deliverablesTotal") or 0)
            done_del = int(c.get("deliverablesCompleted") or 0)
            if total_del > 0 and done_del / total_del < 0.5:
                candidate_risks.append(
                    {
                        "title": f"Vendor delivery lag on {c.get('contractNumber')}",
                        "category": "Vendor",
                        "severity": "Medium",
                        "description": f"{c.get('contractorName')} has completed {done_del}/{total_del} deliverables.",
                        "sourceReference": f"Contract #{c.get('contractNumber')}",
                    }
                )

    # 3. Cross-document date/milestone contradiction check
    date_mentions: list[tuple[str, str]] = []
    date_regex = re.compile(r"\b(202[5-9]-\d{2}-\d{2}|Q[1-4]\s*202[5-9])\b")
    for doc in documents:
        txt = str(doc.get("contentText", ""))
        found = set(date_regex.findall(txt))
        for dt in found:
            date_mentions.append((doc.get("title", "Document"), dt))

    distinct_dates = sorted({d for _, d in date_mentions})
    if len(documents) >= 2 and len(distinct_dates) >= 2:
        doc_titles = sorted({t for t, _ in date_mentions})
        if len(doc_titles) >= 2:
            worklist_items.append(
                {
                    "reason": "Data Conflict",
                    "sourceEntityType": "Document",
                    "sourceEntityId": documents[0].get("id"),
                    "summary": f"Conflicting target dates ({', '.join(distinct_dates[:3])}) detected across {', '.join(doc_titles[:2])}.",
                }
            )
            candidate_risks.append(
                {
                    "title": "Cross-document milestone date contradiction",
                    "category": "Knowledge",
                    "severity": "Medium",
                    "description": f"Documents ({', '.join(doc_titles[:2])}) reference differing milestone dates: {', '.join(distinct_dates[:3])}.",
                    "sourceReference": ", ".join(doc_titles[:2]),
                }
            )

    return {
        "candidateRisks": candidate_risks,
        "worklistItems": worklist_items,
        "analyzedAt": datetime.now(timezone.utc).isoformat(),
    }


def build_knowledge_graph(payload: dict[str, Any]) -> dict[str, Any]:
    project = payload.get("project", {})
    nodes: list[dict[str, Any]] = [
        {
            "id": f"project-{project.get('id')}",
            "type": "Project",
            "label": project.get("name", "Project"),
            "meta": project.get("projectType", ""),
        }
    ]
    edges: list[dict[str, str]] = []
    root_id = f"project-{project.get('id')}"

    for c in payload.get("contracts", []):
        nid = f"contract-{c['id']}"
        nodes.append({"id": nid, "type": "Contract", "label": c.get("contractNumber", c.get("title", "Contract")), "meta": c.get("contractorName", "")})
        edges.append({"from": root_id, "to": nid, "relation": "GOVERNED_BY"})

    for d in payload.get("documents", []):
        nid = f"doc-{d['id']}"
        nodes.append({"id": nid, "type": "Document", "label": d.get("title", "Document"), "meta": d.get("accessScope", "Project")})
        edges.append({"from": root_id, "to": nid, "relation": "EVIDENCED_BY"})

    for m in payload.get("meetings", []):
        nid = f"meeting-{m['id']}"
        nodes.append({"id": nid, "type": "Meeting", "label": m.get("title", "Meeting"), "meta": m.get("meetingDate", "")})
        edges.append({"from": root_id, "to": nid, "relation": "DISCUSSED_IN"})

    for a in payload.get("actions", []):
        nid = f"action-{a['id']}"
        nodes.append({"id": nid, "type": "Action", "label": a.get("title", "Action"), "meta": a.get("status", "Open")})
        edges.append({"from": root_id, "to": nid, "relation": "TRACKS_ACTION"})

    for r in payload.get("risks", []):
        nid = f"risk-{r['id']}"
        nodes.append({"id": nid, "type": "Risk", "label": r.get("title", "Risk"), "meta": r.get("category", "Schedule")})
        edges.append({"from": root_id, "to": nid, "relation": "HAS_RISK"})

    return {"nodes": nodes, "edges": edges}


def main() -> None:
    if len(sys.argv) < 2:
        print(json.dumps({"error": "Missing command argument"}))
        sys.exit(1)

    command = sys.argv[1]
    raw_input = sys.stdin.read().strip()
    payload = json.loads(raw_input) if raw_input else {}

    handlers = {
        "hash_and_chunk": hash_and_chunk,
        "analyze_meeting": analyze_meeting,
        "detect_contradictions_and_risks": detect_contradictions_and_risks,
        "build_knowledge_graph": build_knowledge_graph,
    }

    handler = handlers.get(command)
    if not handler:
        print(json.dumps({"error": f"Unknown command: {command}"}))
        sys.exit(1)

    result = handler(payload)
    print(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    main()
