"""Loopback-only test server: real public PWA + real parsers, no operator requests."""
from datetime import datetime
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import sys
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

import renfe_provider as renfe
import server
from test_renfe import board, row, FETCHED
from test_server import payload

METRO = {'id': '410', 'name': 'Almendrales', 'lines': ['3']}
RENFE = {'id': '35702', 'name': 'Doce de Octubre', 'lines': ['C5']}
METRO_URL = 'https://www.metromadrid.es/en/metro_next_trains/modal/410'
RENFE_URL = renfe.ORIGIN + renfe.BOARD_PATH + '35702.json'


def metro_rows(scenario):
    # Reuse the Drupal envelope, selectors, and label forms verified by test_server.
    # These are trimmed reconstructions, not verbatim captures.
    forecast = 'Train entering in the station' if scenario == 'entering' else '2 min'
    html = (
        '<div class="next-trains-last-update"><span>Last update:</span>12:00:00</div>'
        '<span class="tiempo-espera__destino color__linea-3">Direction Moncloa - Andén 1</span>'
        f'<span class="tiempo-espera__minutos"><strong>1st train:</strong>{forecast}</span>'
        '<span class="tiempo-espera__minutos"><strong>2nd train:</strong>7 min</span>'
        '<span class="tiempo-espera__destino color__linea-3">Direction El Casar</span>'
        '<span class="tiempo-espera__minutos"><strong>1st train:</strong>No forecast</span>'
    )
    return payload(html)


def metro_board(scenario):
    # Only the parser sees the simulated clock; timestamp the API fixture itself explicitly.
    with patch('server.datetime', wraps=datetime) as clock:
        clock.now.return_value = FETCHED
        data = server.parse_arrivals(metro_rows(scenario), METRO, METRO_URL)
    data['fetchedAt'] = FETCHED.isoformat()
    return data


def renfe_board(scenario):
    # Reuse the recorded field names/date format encoded in test_renfe. The second
    # row, empty response and expired timestamp are controlled test variants.
    rows = [row(), row(horaSalidaReal=None, horaSalida='03-12-2026 12:11:00',
                       horaSalidaPlanificada='03-12-2026 12:11:00',
                       destinoNombre='Móstoles El Soto', tripId='fixture-2', via=None)]
    data = board([] if scenario == 'empty' else rows)
    if scenario == 'stale':
        data['fechaActualizacion'] = '03-12-2026 11:54:59'
    return renfe.parse_arrivals(data, RENFE, RENFE_URL, FETCHED)


class Handler(SimpleHTTPRequestHandler):
    def json(self, data, status=200):
        body = json.dumps(data, ensure_ascii=False).encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        target = urlsplit(self.path)
        path = target.path
        scenario = parse_qs(target.query).get('fixture', ['default'])[0]
        if path == '/api/stations':
            return self.json({'stations': [METRO]})
        if path == '/api/renfe/stations':
            return self.json({'stations': [RENFE]})
        if path == '/api/incidents':
            return self.json({'alerts': [], 'updatedAt': FETCHED.isoformat(), 'stale': False})
        if path == '/api/arrivals':
            if scenario == 'unavailable':
                return self.json({'error': 'Metro Madrid is temporarily unavailable; no predictions were invented.'}, 502)
            return self.json(metro_board(scenario))
        if path == '/api/renfe/arrivals':
            return self.json(renfe_board(scenario))
        if path == '/api/bus/map-config':
            version=self.headers.get('X-Anden-Test-Map-Version','2.0.0-beta.6')
            return self.json({'version':version})
        if path.startswith('/api/'):
            return self.json({}, 404)
        if path=='/metro':
            self.send_response(308);self.send_header('Location','/metro/'+('?' + target.query if target.query else ''));self.send_header('Content-Length','0');self.end_headers();return
        if path=='/metro/':self.path='/index.html'+('?' + target.query if target.query else '')
        return super().do_GET()


if __name__ == '__main__':
    import argparse
    cli = argparse.ArgumentParser()
    cli.add_argument('--host', default='127.0.0.1')
    cli.add_argument('--port', type=int, default=8787)
    args = cli.parse_args()
    with ThreadingHTTPServer((args.host, args.port), partial(Handler, directory=str(ROOT / 'public'))) as http:
        http.serve_forever()
