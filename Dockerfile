FROM python:3.12-slim-bookworm
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app

# tzdata provides the Europe/Madrid DST rules used by the timetable.
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends ca-certificates tzdata \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --gid 10001 anden && useradd --uid 10001 --gid anden --no-create-home anden \
    && install -d -m 0700 -o anden -g anden /var/lib/anden
COPY requirements.txt .
RUN python -m pip install --no-cache-dir -r requirements.txt
COPY *.py ./
COPY data/ data/
COPY public/ public/
USER 10001:10001
EXPOSE 8788
# Only a local static resource: does not poll operators or generate usage events.
HEALTHCHECK --interval=30s --timeout=4s --start-period=5s \
    CMD ["python", "-c", "from urllib.request import Request,urlopen; urlopen(Request('http://127.0.0.1:8788/',method='HEAD'),timeout=2).close()"]
CMD ["python", "server.py", "--host", "0.0.0.0", "--port", "8788"]
