# Сервер системы медосмотров. Сборка из корня папки medosmotr:
#   docker build -f deploy/server/Dockerfile -t medosmotr-server .
FROM python:3.12-slim

# openssl нужен для проверки электронной подписи заключений.
RUN apt-get update \
    && apt-get install -y --no-install-recommends openssl \
    && rm -rf /var/lib/apt/lists/*

RUN useradd --system --create-home --uid 10001 medosmotr \
    && mkdir -p /var/lib/medosmotr/media \
    && chown -R medosmotr:medosmotr /var/lib/medosmotr

COPY server /src/server
RUN pip install --no-cache-dir /src/server && rm -rf /src

USER medosmotr
WORKDIR /var/lib/medosmotr
ENV MEDOSMOTR_MEDIA_DIR=/var/lib/medosmotr/media \
    PYTHONUNBUFFERED=1

EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
    CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8000/api/health', timeout=4).status == 200 else 1)"

# Число процессов — по числу ядер. События между процессами разносит PostgreSQL.
CMD ["medosmotr-server", "serve", "--host", "0.0.0.0", "--port", "8000", "--workers", "2"]
