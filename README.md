# Sambalpur Assist

An AI powered admissions and student support web chatbot for IIM Sambalpur. It identifies the question's intent and context, retrieves passages from approved PDFs, synthesizes an answer with page citations, and directs unresolved questions to a verified office when a contact is available.

## Current source status

No Group Project File, reference PDFs, or official contact directory were present in the supplied workspace when this project was created. The application therefore starts with an empty knowledge base and an empty contact directory. The example prompts in the interface are questions, not assertions of institutional policy. **Do not treat the app as an institutional information service until the approved PDFs and official contacts are supplied and indexed.**

## Stack

- Python 3.11+; FastAPI and Uvicorn for the API and static web client.
- `pypdf` for page aware PDF text extraction.
- OpenRouter for chat with a configurable model ID. FastEmbed generates PDF embeddings locally, plus SQLite FTS5 for an exact term boost. SQLite stores vectors, text, document names, and page numbers locally; this is suitable for a modest project document set.
- HTML, CSS, and plain JavaScript for a responsive, accessible chat interface without a frontend build step.

PDF passages are embedded locally. Your question and up to eight retrieved excerpts are sent to the selected OpenRouter model for the answer. Choose only approved documents you are permitted to send to the model provider.

## Setup

From this folder:

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
```

Create an OpenRouter key at [openrouter.ai/keys](https://openrouter.ai/keys). Set `OPENROUTER_API_KEY` in `.env` and keep that file private. `OPENROUTER_MODEL=openrouter/free` uses an available free chat model. You can replace it with any chat model ID available to **your OpenRouter account**, including paid models if you have credits. An OpenAI, Groq, or Gemini key cannot be used in this setting; the key must be issued by OpenRouter. Free models have rate limits and availability can change.

The first indexing run downloads the local embedding model selected by `LOCAL_EMBEDDING_MODEL`, which needs an internet connection and disk space. No Ollama installation is required. If you change the embedding model, rerun the indexer.

1. Add only approved, text extractable PDFs to `data/approved/`. Keep the Group Project File separate unless it is explicitly authorized as answer content; read it for project requirements.
2. Add official contacts to `data/contacts.json` using the schema below. Leave unknown fields out; never invent contact details.
3. Build or rebuild the search index:

```powershell
python -m app.ingest
```

4. Start the server and open `http://127.0.0.1:8000`:

```powershell
uvicorn app.main:app --host 127.0.0.1 --port 8000
```

To add more approved PDFs later, put them in `data/approved/` and rerun `python -m app.ingest`. Reindex after changing or removing any PDF. The app detects a changed PDF set and pauses answers until reindexing succeeds. A scanned, image only PDF needs OCR first; the ingestion command stops if no text can be extracted.

## Contact directory

`data/contacts.json` is an array of objects. Use entries like this **shape**, replacing all example values with verified official information before use:

```json
[
  {
    "id": "unique-office-id",
    "office": "Verified office name",
    "person": "Verified name if supplied",
    "topics": ["responsibility or topic"],
    "description": "Scope of this office's responsibility",
    "email": "verified-address@example.invalid",
    "phone": "verified-number",
    "extension": "verified-extension"
  }
]
```

These are schema placeholders, **not** IIM Sambalpur contacts. Omit fields that are not verified. A contact appears only when the model selects an ID from this directory. The app does not send a message or create a support ticket; the visitor contacts the office via the displayed mail or phone link. If no contact matches, it explains that no verified contact was supplied.

The structured directory includes **112**, India's national emergency number, as a separate emergency-only contact verified against the Ministry of Home Affairs. It also includes the girls' and boys' hostel warden numbers and selected student support numbers from official IIM Sambalpur contact and committee pages, each with a source link. These pages list the wardens as committee members; they do not state that those numbers are staffed around the clock. For immediate safety or medical emergencies in India, the interface offers 112 even when a policy answer is available or the model service fails. The supplied `contact_database.csv` and available official pages do not give a verified Health Centre phone. Add it from the institute's contact book once that file is supplied. Institutional policy answers remain limited to the approved PDFs.

## How it works

```mermaid
flowchart TD
  Q[User question] --> I[Intent and context]
  I --> R[Semantic and keyword retrieval]
  R --> K[Approved PDF passages]
  K --> A[Grounded synthesis and answerability]
  A -->|Supported| C[Answer with document and page citations]
  A -->|Unresolved| D[Verified contact directory]
  D --> H[Human support route]
```

The system indexes passages within individual pages. The model receives up to eight retrieved passages with source IDs and must cite the ones it uses. The server checks that cited IDs exist in the retrieved set and appear in the answer. If the answer is unsupported or lacks citations, it follows the unresolved path. Citations are evidence pointers, not proof of perfect factual accuracy; verify important details against the linked PDF page.

The intent step extracts likely user type, programme, topic, and requested information. For a parent asking about an MBA student's movement after dinner, the assistant should seek the campus movement policy and only answer the timing question if an approved passage actually states the rule. It must not infer a curfew from a general hostel description.

Immediate medical and safety phrases (including "fainted", "collapsed", "passed out", and "not breathing") are classified locally before any AI or document retrieval request. Other messages are classified by the configured language model for emergency, urgent, or routine intent using recent conversation context before PDF retrieval. The model is asked to recognize indirect descriptions of danger and distinguish present danger from hypothetical policy questions. An emergency response shows a red call panel with India's 112 number, a location and campus staff instruction, and matching verified hostel contacts when applicable. If the model service is unavailable, only the local phrase rules can catch emergencies. This is assistance routing, not a medical diagnosis; no automated classifier can recognize every possible emergency. Keep the emergency directory current and add a verified Health Centre number when supplied.

### Why this differs from a traditional chatbot

| Traditional chatbot | This project |
| --- | --- |
| Matches keywords to canned answers | Interprets intent and conversational context |
| Returns a predefined response | Retrieves approved passages and synthesizes a contextual answer |
| Often omits evidence | Gives document and page references with supporting excerpts |
| Has a fixed fallback | Checks answerability and routes unresolved questions using a structured contact directory |

## Deployment

This version is intended to run locally. A public deployment needs an OpenRouter key configured on the server, a persistent index, and appropriate authentication, rate limits, and access controls. Never expose the key to browser code.

## Limitations

- Source material and official contact details were unavailable, so real institutional answers and contact routing cannot yet be demonstrated.
- PDF extraction handles embedded text. Tables with complex layouts and scanned pages may require manual review or OCR.
- Answerability is assessed by a model plus citation validation; citations should be reviewed for high consequence decisions.
- Human escalation is a contact handoff, not an integrated helpdesk ticket.
- Free OpenRouter models have limited request quotas; the app may receive rate limit errors when the daily allowance is exhausted.
- Conversations are saved in this browser's local storage. The first question becomes the conversation title; New conversation creates a blank chat and previous chats remain in the sidebar. Chats are available after refreshing on the same browser and origin, but they are not synchronized across browsers or devices. Clearing browser site data removes them. Conversations from versions before this feature were never stored and cannot be recovered automatically.
