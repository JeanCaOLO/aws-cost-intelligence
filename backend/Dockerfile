# Imagen única del backend: API del simulador, worker live y scheduler (cambia el comando).
FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1
WORKDIR /app
COPY requirements.txt .
RUN pip install -r requirements.txt && useradd --uid 10001 --create-home finops
USER finops
# Extensiones de DuckDB para leer CUR 2.0 desde S3, precargadas en el home del usuario
RUN python -c "import duckdb; duckdb.connect().execute('INSTALL httpfs; INSTALL aws;')"
COPY --chown=finops app ./app
EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers"]
