"""Explicit, offline indexing of approved PDFs. Run: python -m app.ingest."""
import os
import hashlib
import json
import re
import sqlite3
from pathlib import Path

from dotenv import load_dotenv
from pypdf import PdfReader

from .ai import embed_many

ROOT = Path(__file__).resolve().parents[1]
APPROVED = ROOT / 'data' / 'approved'
DB = ROOT / 'data' / 'index.sqlite3'
load_dotenv(ROOT / '.env')


def connect():
    DB.parent.mkdir(exist_ok=True)
    db = sqlite3.connect(DB)
    db.row_factory = sqlite3.Row
    db.execute('CREATE TABLE IF NOT EXISTS chunks (id INTEGER PRIMARY KEY, document TEXT NOT NULL, page INTEGER NOT NULL, text TEXT NOT NULL, embedding TEXT NOT NULL)')
    db.execute('CREATE VIRTUAL TABLE IF NOT EXISTS chunks_fts USING fts5(text, content="chunks", content_rowid="id")')
    db.execute('CREATE TABLE IF NOT EXISTS metadata (key TEXT PRIMARY KEY, value TEXT)')
    return db


def current_fingerprint():
    digest = hashlib.sha256()
    for path in sorted(APPROVED.glob('*.pdf')):
        digest.update(path.name.encode())
        digest.update(path.read_bytes())
    return digest.hexdigest()


def split_text(text, limit=1100, overlap=180):
    text = re.sub(r'\s+', ' ', text).strip()
    if not text:
        return []
    pieces = []
    start = 0
    while start < len(text):
        end = min(start + limit, len(text))
        if end < len(text):
            cut = text.rfind('. ', start + limit // 2, end)
            if cut > start:
                end = cut + 1
        pieces.append(text[start:end].strip())
        if end == len(text):
            break
        start = max(start + 1, end - overlap)
    return pieces


def main():
    pdfs = sorted(APPROVED.glob('*.pdf'))
    if not pdfs:
        raise SystemExit('No approved PDFs found in data/approved. Index left untouched.')
    rows = []
    for path in pdfs:
        reader = PdfReader(str(path))
        for page_number, page in enumerate(reader.pages, 1):
            for passage in split_text(page.extract_text() or ''):
                rows.append((path.name, page_number, passage))
    if not rows:
        raise SystemExit('PDFs contain no extractable text. OCR scanned documents before indexing.')
    vectors = []
    model = os.getenv('LOCAL_EMBEDDING_MODEL', 'BAAI/bge-small-en-v1.5')
    for start in range(0, len(rows), 64):
        batch = rows[start:start + 64]
        vectors.extend(embed_many([r[2] for r in batch], model))
    db = connect()
    try:
        with db:
            db.execute('DELETE FROM chunks')
            db.executemany('INSERT INTO chunks(document,page,text,embedding) VALUES(?,?,?,?)',
                           [(name, page, text, json.dumps(vector)) for (name, page, text), vector in zip(rows, vectors)])
            db.execute('INSERT INTO chunks_fts(chunks_fts) VALUES("rebuild")')
            db.execute('INSERT OR REPLACE INTO metadata(key,value) VALUES("fingerprint",?)', (current_fingerprint(),))
            db.execute('INSERT OR REPLACE INTO metadata(key,value) VALUES("embedding_model",?)', (model,))
    finally:
        db.close()
    print(f'Indexed {len(rows)} passages from {len(pdfs)} approved PDFs.')


if __name__ == '__main__':
    main()
