FROM ghcr.io/astral-sh/uv:0.14.0 AS uv
FROM python:3.12-slim
WORKDIR /nxt
ENV PATH="/nxt/.venv/bin:$PATH" PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
COPY --from=uv /uv /bin/uv
COPY pyproject.toml uv.lock ./
RUN uv sync --locked --no-dev --no-install-project && useradd --system --uid 10001 nxt
COPY apps/api apps/api
COPY apps/worker apps/worker
COPY agents agents
COPY packages/schemas/demo packages/schemas/demo
COPY packages/schemas/visual-media.json packages/schemas/visual-media.json
USER nxt
EXPOSE 8000
CMD ["uvicorn", "apps.api.nxt_api.main:app", "--host", "0.0.0.0", "--port", "8000"]
