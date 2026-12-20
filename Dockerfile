# Basisimage per Digest gepinnt (Dependabot hält ihn aktuell, siehe .github/dependabot.yml)
FROM python:3.15-slim@sha256:65a65fc7b30b06cb6df4930fd4650697cb23f4c2698ab81fc87e4b031bc36928

# Sicherheits-Updates fürs Basis-Image (Trivy-Scan)
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get upgrade -y && rm -rf /var/lib/apt/lists/*

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /srv
COPY requirements.txt .
# pip danach entfernen: es bringt eigene Kopien von urllib3, msgpack und setuptools
# (pip/_vendor) mit, die Trivy als verwundbar meldet; zur Laufzeit wird nichts installiert.
RUN pip install --no-cache-dir -r requirements.txt \
 && pip uninstall -y pip \
 && useradd --uid 10001 --no-create-home --shell /usr/sbin/nologin fitpath \
 && mkdir /data && chown fitpath /data
COPY seed ./seed
COPY app ./app

USER fitpath
EXPOSE 8080
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8080", "--no-server-header"]
