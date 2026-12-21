from typing import Protocol

import httpx

from .settings import Settings


class ProviderError(RuntimeError):
    pass


class LLMProvider(Protocol):
    async def complete_json(self, instruction: str, evidence: str) -> str: ...


class OpenAICompatibleProvider:
    def __init__(self, settings: Settings):
        if settings.llm_api_key is None or settings.llm_model is None:
            raise ValueError("The provider requires a model and API credential")
        self.url = settings.llm_base_url.rstrip("/") + "/chat/completions"
        self.key = settings.llm_api_key
        self.model = settings.llm_model

    async def complete_json(self, instruction: str, evidence: str) -> str:
        try:
            async with httpx.AsyncClient(timeout=30) as client:
                response = await client.post(
                    self.url,
                    headers={"Authorization": f"Bearer {self.key.get_secret_value()}"},
                    json={
                        "model": self.model,
                        "response_format": {"type": "json_object"},
                        "messages": [
                            {"role": "system", "content": instruction},
                            {"role": "user", "content": evidence},
                        ],
                    },
                )
                response.raise_for_status()
                result = response.json()["choices"][0]["message"]["content"]
                if not isinstance(result, str) or len(result) > 24000:
                    raise ValueError("Invalid provider content")
                return result
        except (httpx.HTTPError, ValueError, KeyError, TypeError, IndexError) as error:
            raise ProviderError(
                "The configured model could not return a usable response"
            ) from error


def get_provider(settings: Settings) -> LLMProvider | None:
    if settings.mode == "live" and settings.llm_provider == "openai-compatible":
        return OpenAICompatibleProvider(settings)
    return None
