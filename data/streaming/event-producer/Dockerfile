FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /app
COPY requirements.txt .
RUN pip install -r requirements.txt

COPY market_events ./market_events

RUN useradd --create-home --uid 1000 producer
USER producer

ENTRYPOINT ["python", "-m", "market_events.clicks"]
