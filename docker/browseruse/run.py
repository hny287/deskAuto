"""One browser-use run against an existing Chromium. Reads {task, llm, cdp, maxSteps, timeout} on stdin and prints
one JSON line: {result, success, steps, errors} or {error}. The model key is never printed."""
import json
import sys

spec = json.load(sys.stdin)
llm_spec = spec.get('llm') or {}
key = llm_spec.get('apiKey') or ''


def out(obj):
    text = json.dumps(obj)
    print(text.replace(key, '[secret]') if key else text, flush=True)


def make_llm(s: dict):
    from browser_use import ChatAnthropic, ChatGoogle, ChatOpenAI
    p, m, base = s.get('provider'), s.get('model'), (s.get('baseURL') or '').strip() or None
    if p == 'anthropic':
        return ChatAnthropic(m, api_key=key)
    if p == 'google':
        return ChatGoogle(m, api_key=key)
    if p == 'openai':
        return ChatOpenAI(m, api_key=key, **({'base_url': base} if base else {}))
    if p == 'compatible':
        return ChatOpenAI(m, api_key=key or 'none', base_url=base)
    if p == 'ollama':  # Ollama Cloud's OpenAI-compatible API is /v1 beside its native /api
        root = (base or 'https://ollama.com/api').rstrip('/')
        return ChatOpenAI(m, api_key=key, base_url=(root[:-4] if root.endswith('/api') else root) + '/v1')
    if p == 'azure':
        from pydantic_ai.models.openai import OpenAIChatModel
        from pydantic_ai.providers.azure import AzureProvider
        return OpenAIChatModel(m, provider=AzureProvider(azure_endpoint=s.get('endpoint'), api_version=s.get('apiVersion') or '2024-10-21', api_key=key))
    raise ValueError(f'browser_use cannot use {p} models: pick an Anthropic, OpenAI, Gemini, Azure OpenAI, Ollama Cloud or OpenAI-compatible model for this session.')


try:
    from browser_use import Agent, Browser
    agent = Agent(spec['task'], llm=make_llm(llm_spec), browser=Browser(cdp_url=spec['cdp']), judge=False)
    h = agent.run_sync(max_steps=spec.get('maxSteps') or 30, timeout=spec.get('timeout') or 900)
    out({'result': h.final_result(), 'success': h.is_successful(), 'steps': h.number_of_steps(), 'errors': [e for e in h.errors() if e][-3:]})
except Exception as e:  # noqa: BLE001
    out({'error': f'{type(e).__name__}: {e}'})
