FROM python:3.12-alpine AS assets
WORKDIR /src
COPY deploy/docker/publish.py .
COPY public/ public/
RUN python -c "from publish import render,Path; out=Path('/out'); [(p.parent.mkdir(parents=True,exist_ok=True),p.write_bytes(data)) for name,data in render(Path('public')).items() for p in [out/name]]"

FROM python:3.12-alpine
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app
COPY requirements.txt .
RUN --mount=type=cache,target=/root/.cache/pip \
    python -m pip install --only-binary=:all: --no-compile -r requirements.txt tzdata \
    && addgroup -g 10001 anden && adduser -D -H -u 10001 -G anden anden \
    && mkdir -p /var/lib/anden && chown anden:anden /var/lib/anden && chmod 0700 /var/lib/anden
COPY *.py ./
COPY data/ data/
COPY --from=assets /out/ public/
# Offline fallback used before the first Madrid 09:00 catalogue refresh.
RUN python guide_pages.py --seed
COPY scripts/state_archive.py scripts/build_bus_catalogue.py scripts/
RUN mkdir -p /requests /var/cache/anden-catalogues /var/cache/anden-gtfs \
    && mkdir -p /run/anden-proxy \
    && chown anden:anden /run/anden-proxy /requests /var/cache/anden-catalogues /var/cache/anden-gtfs
USER 10001:10001
EXPOSE 8788
# Only a local static resource: does not poll operators or generate usage events.
HEALTHCHECK --interval=30s --start-interval=2s --timeout=4s --start-period=5s \
    CMD ["python", "-c", "from urllib.request import Request,urlopen; urlopen(Request('http://127.0.0.1:8788/',method='HEAD'),timeout=2).close()"]
CMD ["python", "server.py", "--host", "0.0.0.0", "--port", "8788"]
