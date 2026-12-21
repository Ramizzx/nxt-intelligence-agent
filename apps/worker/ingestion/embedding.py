import math
from dataclasses import dataclass
from typing import Protocol

import httpx

from .config import IngestionSettings
from .http import IngestFailure

DIMENSIONS = 384


@dataclass(frozen=True)
class Embedding:
    space: str
    values: tuple[float, ...]

    def vector(self) -> str:
        if (
            len(self.values) != DIMENSIONS
            or not any(self.values)
            or not all(math.isfinite(value) and abs(value) <= 1e10 for value in self.values)
        ):
            raise IngestFailure(
                "embedding_shape", f"The embedder must return {DIMENSIONS} finite, nonzero values"
            )
        return "[" + ",".join(map(str, self.values)) + "]"


class Embedder(Protocol):
    async def embed(self, text: str) -> Embedding: ...


class CompatibleEmbedder:
    def __init__(self, settings: IngestionSettings, client: httpx.AsyncClient):
        if not settings.embedding_model:
            raise ValueError("An embedding model is required")
        self.client = client
        base = settings.embedding_base_url.rstrip("/")
        self.url = base + "/embeddings"
        self.model = settings.embedding_model
        self.space = settings.embedding_space or f"{base}/{self.model}:{DIMENSIONS}"
        self.token = settings.embedding_api_key

    async def embed(self, text: str) -> Embedding:
        headers = {"Authorization": f"Bearer {self.token.get_secret_value()}"} if self.token else {}
        try:
            response = await self.client.post(
                self.url,
                headers=headers,
                follow_redirects=False,
                timeout=30,
                json={
                    "model": self.model,
                    "input": text,
                    "dimensions": DIMENSIONS,
                    "encoding_format": "float",
                },
            )
        except httpx.HTTPError as error:
            raise IngestFailure(
                "embedding_transport", "The embedding provider could not be reached", retry=True
            ) from error
        if not response.is_success:
            code = response.status_code
            raise IngestFailure(
                "embedding_http",
                f"The embedding provider returned HTTP {code}",
                retry=code in (408, 429) or code >= 500,
            )
        try:
            values = response.json()["data"][0]["embedding"]
            if not isinstance(values, list) or any(
                type(value) not in (float, int) for value in values
            ):
                raise ValueError("Unexpected vector")
            vector = Embedding(self.space, tuple(float(value) for value in values))
            vector.vector()
            return vector
        except (ValueError, KeyError, IndexError, TypeError, OverflowError) as error:
            raise IngestFailure(
                "embedding_shape", "The embedding provider returned an invalid vector"
            ) from error
