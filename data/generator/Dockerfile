FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /app
COPY requirements.txt .
RUN pip install -r requirements.txt

COPY market_seed ./market_seed

RUN useradd --create-home --uid 1000 seeder && mkdir -p /seed && chown seeder /seed
USER seeder

ENTRYPOINT ["python", "-m", "market_seed.seed_postgres"]
