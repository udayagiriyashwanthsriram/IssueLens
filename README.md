# IssueLens — Explainable Issue Triage Workspace

IssueLens is a local-first issue intake and triage application for small engineering teams. It helps teams structure incoming work, review transparent triage suggestions, find potentially related reports and track issue status in one workspace.

## What it does

- **Structured issue intake:** create issues with a title and impact/reproduction description.
- **Explainable triage suggestions:** suggest an issue type, priority and likely owning team using visible keyword signals and show the reasons.
- **Similarity-assisted review:** use TF-IDF text features and cosine similarity to rank potentially related issues already in the local workspace.
- **Workflow tracking:** move issues through Open, In Progress, Blocked and Resolved, with guarded status transitions.
- **Activity history:** retain issue creation, status changes and team notes.
- **Operational dashboard:** summarize total, open, in-progress, blocked, resolved and active high-priority work.
- **Local-first storage:** persist workspace data in SQLite; no external API or cloud account is needed.

## Technology

Python 3.11+, FastAPI, SQLite, scikit-learn (TF-IDF and cosine similarity), Pydantic, Jinja2, HTML, CSS and vanilla JavaScript.

## Run on Windows (PowerShell)

```powershell
py -3.11 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
python -m pip install -r requirements.txt
python -m uvicorn backend.main:app --reload --port 8010
```

Open **http://127.0.0.1:8010/**. API documentation is at **http://127.0.0.1:8010/docs** and the health check is **http://127.0.0.1:8010/health**.

On first run, IssueLens creates a local SQLite database at `data/issuelens.db` and inserts five demonstration issues so the dashboard and similarity feature can be explored immediately. The database is ignored by Git and is not uploaded.

## API overview

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/` | Dashboard |
| GET | `/health` | Health check |
| GET | `/api/dashboard` | Dashboard metrics and recent issues |
| GET | `/api/issues` | Search and filter issues |
| GET | `/api/triage/preview` | Preview triage and similar issues |
| POST | `/api/issues` | Create and triage an issue |
| GET | `/api/issues/{id}` | View issue and activity history |
| PATCH | `/api/issues/{id}/status` | Update issue status |
| POST | `/api/issues/{id}/activity` | Add an activity note |

## How the assistive triage works

1. The intake text is evaluated against transparent keyword rules to suggest type, priority and team ownership.
2. Existing issue title/description text is converted into TF-IDF vectors.
3. Cosine similarity ranks the closest existing reports; the UI shows the match percentage as a review signal.
4. A human remains responsible for confirming the priority, owner and whether reports are actually duplicates.

**Important limitation:** the triage rules are heuristic, not a trained supervised classifier. TF-IDF similarity is lexical similarity, not proof that two issues are duplicates. The app does not connect to GitHub, Jira, Slack or external AI services. It is an MVP/prototype and does not provide authentication or multi-user access control.

## Project structure

```text
IssueLens/
├── backend/
│   ├── __init__.py
│   ├── database.py
│   ├── main.py
│   ├── schemas.py
│   └── triage.py
├── data/
│   └── .gitkeep
├── frontend/
│   ├── static/
│   │   ├── css/style.css
│   │   └── js/app.js
│   └── templates/index.html
├── tests/
├── docs/
├── .gitignore
└── requirements.txt
```

## Tests

Run the built-in tests with:

```powershell
python -m unittest discover -s tests -v
```

## Privacy and production notes

IssueLens stores issue descriptions locally in SQLite. Do not enter secrets, credentials, personal data or confidential customer information. For a production deployment, add authentication, role-based permissions, CSRF protections where applicable, database backups, stronger audit controls and a formal review process for automated suggestions.
## Dashboard Preview

![IssueLens Dashboard](docs/screenshots/overview.png)

<!-- ISSUELENS_SCREENSHOTS_START -->
## Screenshots

The screenshots below are captured from the running IssueLens application.

<p align="center">
  <img src="docs/screenshots/overview.png" alt="IssueLens overview dashboard" width="49%" />
  <img src="docs/screenshots/issue-register.png" alt="IssueLens issue register" width="49%" />
</p>
<p align="center">
  <img src="docs/screenshots/intake-classifier.png" alt="IssueLens intake classifier" width="49%" />
  <img src="docs/screenshots/similarity-scan.png" alt="IssueLens similarity scan" width="49%" />
</p>
<p align="center">
  <img src="docs/screenshots/human-review-queue.png" alt="IssueLens human review queue" width="49%" />
  <img src="docs/screenshots/issue-inspector.png" alt="IssueLens issue inspector" width="49%" />
</p>
<!-- ISSUELENS_SCREENSHOTS_END -->
