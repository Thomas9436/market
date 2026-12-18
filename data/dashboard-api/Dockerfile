FROM python:3.12-slim

# Conteneur non-root (consigne du projet) : l'API ne lit que des objets MinIO.
RUN useradd --create-home --uid 10001 dashboard

WORKDIR /app
COPY data/dashboard-api/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Le contrat est la source unique des droits : il est copié dans l'image, pas
# recopié à la main dans le code (data/dashboard-api/contract.py le lit).
COPY contracts/openapi/dashboard.v1.yaml /app/contracts/dashboard.v1.yaml
COPY data/dashboard-api/*.py ./

USER dashboard
EXPOSE 8010

# /health ne touche à rien : le conteneur est « healthy » dès qu'il répond.
HEALTHCHECK --interval=10s --timeout=3s --start-period=20s --retries=5 \
  CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8010/health', timeout=2).status == 200 else 1)"

CMD ["python", "-m", "uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8010"]
