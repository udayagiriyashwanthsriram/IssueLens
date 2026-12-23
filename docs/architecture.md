# IssueLens Architecture

## Request flow

1. The browser submits an issue title and description to FastAPI.
2. `backend.triage.triage_issue` emits a transparent type, priority and team suggestion with short reasons.
3. `find_similar_issues` compares the new report with existing SQLite records using TF-IDF and cosine similarity.
4. `backend.database` persists the issue and an initial activity event.
5. The dashboard reads aggregate metrics and issue records through the JSON API.

## Persistence

- `issues`: title, description, issue type, priority, suggested team, workflow status and timestamps.
- `activity`: creation events, status changes and team notes.
- Database: `data/issuelens.db` (local and ignored by Git).

## Design boundaries

- Triage rules are deterministic and explainable; they are not presented as a trained classifier.
- TF-IDF similarity identifies textually related reports; users decide whether they are duplicates.
- No external API, LLM, GitHub token or cloud storage is required.
- Human review remains necessary for priority and ownership decisions.
