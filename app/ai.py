"""OpenRouter chat and local PDF embeddings."""
import json
import os
import re
from functools import lru_cache

try:
    from fastembed import TextEmbedding
except ImportError:
    TextEmbedding = None
from openai import OpenAI


@lru_cache(maxsize=2)
def embedding_model(name):
    if TextEmbedding is None:
        return None
    return TextEmbedding(model_name=name)


def embed_many(texts, model=None):
    model = model or os.getenv('LOCAL_EMBEDDING_MODEL', 'BAAI/bge-small-en-v1.5')
    embedder = embedding_model(model)
    if embedder is None:
        return None
    return [vector.tolist() for vector in embedder.embed(texts)]


def chat_text(messages):
    key = os.getenv('OPENROUTER_API_KEY')
    if not key:
        raise RuntimeError('Set OPENROUTER_API_KEY in .env to enable chat.')
    client = OpenAI(api_key=key, base_url='https://openrouter.ai/api/v1', timeout=90)
    response = client.chat.completions.create(
        model=os.getenv('OPENROUTER_MODEL', 'openrouter/free'),
        messages=messages,
        temperature=0,
    )
    content = response.choices[0].message.content or ''
    if isinstance(content, list):
        content = '\n'.join(part.get('text', '') for part in content if isinstance(part, dict))
    return content.strip()


def chat_json(messages):
    content = chat_text(messages)
    try:
        parsed = json.loads(content)
        if isinstance(parsed, dict):
            return parsed
    except json.JSONDecodeError:
        pass
    # Models may wrap JSON in Markdown fences or add prose around it.
    fenced = re.search(r'```(?:json)?\s*(\{.*?\})\s*```', content, re.I | re.S)
    candidates = [fenced.group(1)] if fenced else []
    candidates += re.findall(r'\{[^{}]*\}', content, re.S)
    for candidate in candidates:
        try:
            parsed = json.loads(candidate)
            if isinstance(parsed, dict):
                return parsed
        except json.JSONDecodeError:
            continue
    # Plain text is a valid fallback; callers can display it without crashing.
    return {'answer': content or 'I could not generate a readable answer.', 'answerable': False,
            'citations': re.findall(r'\[S\d+\]', content)}
