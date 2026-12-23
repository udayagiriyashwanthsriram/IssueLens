"""Transparent issue triage and local TF-IDF similarity helpers."""
from __future__ import annotations

import re
from typing import Any

from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity

TYPE_RULES = [
    ("Documentation", ("documentation", "docs", "readme", "typo", "guide", "tutorial", "instructions")),
    ("Question", ("how do i", "how can i", "question", "clarify", "why does", "is it possible")),
    ("Feature", ("add ", "allow ", "support ", "enable ", "implement", "feature", "export", "integration", "filter")),
    ("Bug", ("bug", "error", "exception", "crash", "fails", "failed", "broken", "not working", "does not", "cannot", "unable", "incorrect", "500", "timeout")),
]

TEAM_RULES = [
    ("Infrastructure", ("deployment", "server", "docker", "pipeline", "ci/cd", "database", "connection", "timeout", "performance", "latency")),
    ("Security", ("security", "permission", "authentication", "authorization", "token", "vulnerability", "privacy", "access control")),
    ("Data & ML", ("model", "prediction", "dataset", "training", "inference", "embedding", "vector", "classifier", "machine learning")),
    ("Frontend", ("button", "layout", "dashboard", "browser", "css", "javascript", "form", "screen", "ui", "visual")),
    ("Backend", ("api", "endpoint", "request", "response", "server", "database", "query", "authentication", "backend")),
]

HIGH_SIGNALS = ("production down", "data loss", "security breach", "critical", "blocks all", "all users", "payment failure", "cannot log in", "login unavailable")
MEDIUM_HIGH_SIGNALS = ("crash", "exception", "500", "fails", "failed", "broken", "not working", "incorrect", "timeout", "regression")
LOW_SIGNALS = ("typo", "spacing", "minor", "cosmetic", "suggestion", "documentation", "wording")


def _normalise(text: str) -> str:
    return re.sub(r"\s+", " ", (text or "").lower()).strip()


def triage_issue(title: str, description: str) -> dict[str, Any]:
    text = _normalise(f"{title} {description}")
    reasons: list[str] = []

    issue_type = "Bug"
    for candidate, keywords in TYPE_RULES:
        matches = [word for word in keywords if word in text]
        if matches:
            issue_type = candidate
            reasons.append(f"Classified as {candidate.lower()} from terms: {', '.join(matches[:3])}.")
            break
    if not reasons:
        reasons.append("Defaulted to bug because no stronger issue-type signal was found.")

    if any(signal in text for signal in HIGH_SIGNALS):
        priority = "High"
        reasons.append("High priority: critical service, security, data-loss or broad-impact language detected.")
    elif any(signal in text for signal in MEDIUM_HIGH_SIGNALS):
        priority = "High"
        reasons.append("High priority: failure, crash or regression language detected.")
    elif any(signal in text for signal in LOW_SIGNALS):
        priority = "Low"
        reasons.append("Low priority: wording suggests a minor or cosmetic improvement.")
    else:
        priority = "Medium"
        reasons.append("Medium priority: default pending human impact assessment.")

    assigned_team = "Product"
    for team, keywords in TEAM_RULES:
        if any(word in text for word in keywords):
            assigned_team = team
            reasons.append(f"Suggested {team} team from issue context.")
            break
    if assigned_team == "Product":
        reasons.append("Suggested Product team because no specialist ownership signal was found.")

    return {
        "issue_type": issue_type,
        "priority": priority,
        "assigned_team": assigned_team,
        "reasons": reasons,
        "method": "Transparent keyword triage; review before acting.",
    }


def find_similar_issues(title: str, description: str, issues: list[dict[str, Any]], limit: int = 3) -> list[dict[str, Any]]:
    """Rank existing issues using TF-IDF cosine similarity (no external API)."""
    if not issues:
        return []
    candidate = _normalise(f"{title} {description}")
    corpus = [candidate] + [_normalise(f"{item.get('title', '')} {item.get('description', '')}") for item in issues]
    if not candidate.strip():
        return []
    try:
        matrix = TfidfVectorizer(stop_words="english", ngram_range=(1, 2), max_features=5000).fit_transform(corpus)
        scores = cosine_similarity(matrix[0:1], matrix[1:]).ravel()
    except ValueError:
        return []
    ranked = sorted(zip(issues, scores), key=lambda pair: float(pair[1]), reverse=True)
    results = []
    for item, score in ranked[:limit]:
        value = round(float(score), 4)
        if value >= 0.08:
            results.append({"id": item["id"], "issue_key": item["issue_key"], "title": item["title"], "status": item["status"], "priority": item["priority"], "similarity": value})
    return results
