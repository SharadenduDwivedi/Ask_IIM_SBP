"""OpenRouter chat with Vercel KV model rotation and optional local PDF embeddings."""
import json
import logging
import os
import re
import urllib.request
from functools import lru_cache

try:
    from fastembed import TextEmbedding
except ImportError:
    TextEmbedding = None
from openai import OpenAI

logger = logging.getLogger(__name__)
_LOCAL_MODEL_INDEX = 0
_KV_KEY = 'openrouter:model_index'


def has_api_key():
    return bool(os.getenv('GEMINI_API_KEY') or os.getenv('OPENROUTER_API_KEY'))


def _provider_config():
    gemini_key = os.getenv('GEMINI_API_KEY', '').strip()
    openrouter_key = os.getenv('OPENROUTER_API_KEY', '').strip()
    if gemini_key:
        raw = os.getenv('GEMINI_MODELS', '').strip()
        models = [m.strip() for m in raw.split(',') if m.strip()] if raw else [
            os.getenv('GEMINI_MODEL', 'gemini-2.5-flash').strip() or 'gemini-2.5-flash',
            'gemini-2.5-flash-lite',
            'gemini-2.0-flash',
        ]
        return gemini_key, 'https://generativelanguage.googleapis.com/v1beta/openai/', models
    if openrouter_key:
        raw = os.getenv('OPENROUTER_MODELS', '').strip()
        models = [m.strip() for m in raw.split(',') if m.strip()] if raw else [
            os.getenv('OPENROUTER_MODEL', 'openrouter/free').strip() or 'openrouter/free'
        ]
        return openrouter_key, 'https://openrouter.ai/api/v1', models
    raise RuntimeError('Set GEMINI_API_KEY or OPENROUTER_API_KEY in .env to enable chat.')


def _kv_creds():
    url = (os.getenv('KV_REST_API_URL') or os.getenv('UPSTASH_REDIS_REST_URL') or '').rstrip('/')
    token = os.getenv('KV_REST_API_TOKEN') or os.getenv('UPSTASH_REDIS_REST_TOKEN') or ''
    return url, token


def _kv_get_index(total):
    url, token = _kv_creds()
    if not url or not token:
        return _LOCAL_MODEL_INDEX % total
    try:
        req = urllib.request.Request(f'{url}/get/{_KV_KEY}', headers={'Authorization': f'Bearer {token}'})
        with urllib.request.urlopen(req, timeout=2) as resp:
            data = json.loads(resp.read().decode('utf-8'))
            val = data.get('result')
            if val is not None:
                return int(val) % total
    except Exception as exc:
        logger.debug('Vercel KV read failed, using local index: %s', exc)
    return _LOCAL_MODEL_INDEX % total


def _kv_set_index(idx):
    global _LOCAL_MODEL_INDEX
    _LOCAL_MODEL_INDEX = idx
    url, token = _kv_creds()
    if not url or not token:
        return
    try:
        req = urllib.request.Request(f'{url}/set/{_KV_KEY}/{idx}', method='POST', headers={'Authorization': f'Bearer {token}'})
        urllib.request.urlopen(req, timeout=2).close()
    except Exception as exc:
        logger.debug('Vercel KV write failed: %s', exc)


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
    key, base_url, models = _provider_config()
    total = len(models)
    idx = _kv_get_index(total)
    client = OpenAI(api_key=key, base_url=base_url, timeout=8)

    last_error = None
    for attempt in range(total):
        model_name = models[(idx + attempt) % total]
        try:
            response = client.chat.completions.create(
                model=model_name,
                messages=messages,
                temperature=0,
            )
            content = response.choices[0].message.content or ''
            if isinstance(content, list):
                content = '\n'.join(part.get('text', '') for part in content if isinstance(part, dict))
            text = content.strip()
            if not text:
                raise RuntimeError(f'Empty response from {model_name}')
            if attempt > 0:
                _kv_set_index((idx + attempt) % total)
            return text
        except Exception as exc:
            last_error = exc
            logger.warning('Model %s failed (%s); rotating to next model.', model_name, exc)
            _kv_set_index((idx + attempt + 1) % total)

    raise RuntimeError(f'All {total} models in OPENROUTER_MODELS failed: {last_error}') from last_error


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
