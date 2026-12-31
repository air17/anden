import unittest
from datetime import datetime
from unittest.mock import patch, MagicMock

import extra_sources as es

NOW = datetime.fromisoformat('2026-12-17T16:11:40+01:00')
CAT = {'metro': [{'lines': ['10', '1', 'ML1']}], 'renfe': [{'lines': ['C5', 'C9']}]}


def board(title, items=''):
    return (f'<h2 class="titu1">Avisos {title}</h2><b>Estado del sistema de transporte</b>'
            f'<span>&nbsp;17/12/26 16:11 h</span><div class="contAvisosInfo">{items}</div>')


def notice(start, title, body):
    return f'<div><span><h3 id="{start} {title}">{title}</h3></span><p>{body}</p></div>'


class Sources(unittest.TestCase):
    def test_scoped_live_board(self):
        c5 = notice('19_12_2026', 'Obras Cercan&#xED;as C5', 'Los días 19 y 20 de diciembre<strong>, </strong>los trenes no prestarán servicio.<script>spam</script>')
        c9 = notice('06_05_2024', 'Obras C-9', 'El servicio quedará interrumpido durante la duración de las obras.')
        old = notice('02_05_2025', 'Obras C5', 'Servicio interrumpido el 2 de mayo de 2025.')
        page = board('Cercanías', c5 + c9 + old + c5) + '<p>Noticias</p>'
        rows = es._crtm('<h3 id="news">News</h3>' + page, 'Cercanías', NOW)
        self.assertEqual(len(rows), 2)
        self.assertEqual(rows[0], ('Obras Cercanías C5', 'Los días 19 y 20 de diciembre, los trenes no prestarán servicio.', '19_12_2026 Obras Cercanías C5'))
        self.assertEqual(es._crtm(board('Metro Ligero'), 'Metro Ligero', NOW), [])
        for bad in [page.replace('17/12', '16/12'), page.replace('contAvisosInfo', 'changed'), page.replace('Avisos Cercanías', 'Avisos Metro'), page[:-25]]:
            with self.assertRaises(ValueError):
                es._crtm(bad, 'Cercanías', NOW)

    def test_anchor_date_formats_and_unrecognized_dates_do_not_drop_notices(self):
        formats=['19_12_2026','19/12/2026','19-12-2026','19.12.26','2026-12-19','19 de diciembre de 2026']
        rows=[notice(f,'Cierre Metro L1 '+str(i),'Cierre el 19 de diciembre.') for i,f in enumerate(formats)]
        rows.append(notice('sin-fecha','Cierre Metro L1 sin fecha','Cierre de estación.'))
        rows.append(notice('31/02/2026','Cierre Metro L1 fecha inválida','Cierre de estación.'))
        rows.append(notice('01/12/2026','Cierre Metro L1 anterior','Cierre el 1 de diciembre.'))
        page=board('Metro',''.join(rows))
        self.assertEqual(len(es._crtm(page,'Metro',NOW)),8)
        with patch.object(es,'_fetch',return_value=page),patch.object(es,'_now',return_value=NOW):
            collected,states=es.collect(CAT)
        self.assertEqual(len(collected),8)
        self.assertEqual(sum(r.get('serviceDate')=='2026-12-19T00:00:00+01:00' for r in collected),6)
        self.assertEqual(sum('serviceDate' not in r for r in collected),2)
        self.assertTrue(all(r.get('sourceDateText') for r in collected if 'serviceDate' not in r))
        for value in formats:self.assertEqual(es._crtm_date(value+' aviso'),es.date(2026,12,19))
        self.assertIsNone(es._crtm_date('31/02/2026 aviso'))

    def test_operator_notices(self):
        banners = ''.join(f'<rf-promo-banner title-text="{title}" subtitle-text="{subtitle}" button-link="https://example.org">{body}</rf-promo-banner>'
                          for title, subtitle, body in [
                              ('Abonos C5', '20 de diciembre', 'Promoción'),
                              ('Circulación interrumpida en la línea C-5', '19 y 20 de diciembre', 'Autobuses de la EMT.'),
                              ('Circulación interrumpida en la línea C-9', 'Desde el 6 de mayo de 2024', 'Alternativa por carretera.'),
                              ('Circulación interrumpida en la línea C-5', '5 de diciembre', 'Otra obra.')])
        self.assertEqual(es._renfe(banners, NOW), [('Circulación interrumpida en la línea C-5', '19 y 20 de diciembre. Autobuses de la EMT.', '')])
        works = ('<a href="#panel0">Línea 10. Cuzco</a><div class="tabs-panel" id="panel0">'
                 '<h2>Fecha</h2><p>Del 28 de marzo hasta el 10 de enero.</p><h2>Tramo afectado</h2>'
                 '<p>Cuzco.</p><h3>Servicio sustitutivo de transporte</h3><p>Refuerzo en L1.</p>Descarga PDF</div>')
        self.assertEqual(es._works(works, NOW, {}), [])
        self.assertEqual(es._works(works, NOW, {'10': es.date(2026, 3, 28)})[0][1],
                         'Fecha Del 28 de marzo hasta el 10 de enero. Tramo afectado Cuzco. Servicio sustitutivo de transporte Refuerzo en L1.')
        self.assertEqual(es._works(works, NOW, {'10': es.date(2025, 3, 28)}), [])

    def test_collect(self):
        page = board('Cercanías', ''.join(notice('19_12_2026', f'Obras {i} C-5', 'Los trenes no prestarán servicio el 19 de diciembre.') for i in range(40)))
        with patch.object(es, '_fetch', return_value=page), patch.object(es, '_now', return_value=NOW):
            rows, statuses = es.collect(CAT)
            self.assertEqual(rows, es.collect(CAT)[0])
        self.assertEqual(len(rows), 30)
        self.assertEqual(sum(s['count'] for s in statuses if s['ok']), 30)
        self.assertEqual(sum(s['ok'] for s in statuses), 1)
        self.assertEqual(len({r['id'] for r in rows}), 30)
        for r in rows:
            self.assertTrue(r['id'].startswith('extra:'))
            self.assertNotIn(':', r['text'])  # parent treats colons as clock times
            self.assertEqual(r['network'], 'renfe')
            self.assertEqual(r['lines'], ['C5'])
            self.assertIsNone(r['publishedAt'])
            self.assertTrue(r['url'].startswith('https://www.crtm.es/'))

    def test_partial_failure(self):
        def fetch(url):
            if url == es.CRTM + 'metro/':
                return board('Metro', notice('28_03_2026', 'Suspensión Metro L10',
                                              'Servicio interrumpido hasta el 11 de enero de 2027.'))
            raise TimeoutError('deadline')

        with patch.object(es, '_fetch', side_effect=fetch), patch.object(es, '_now', return_value=NOW):
            rows, statuses = es.collect(CAT)
        self.assertEqual([r['lines'] for r in rows], [['10']])
        self.assertEqual([s['name'] for s in statuses if s['ok']], ['CRTM Metro'])
        self.assertEqual(sum(s['count'] for s in statuses), 1)

    def test_reject_redirect_or_oversize(self):
        response = MagicMock()
        response.__enter__.return_value = response
        response.headers = {'Content-Type': 'text/html'}
        with patch.object(es.requests, 'get', return_value=response) as get:
            response.status_code = 302
            with self.assertRaises(ValueError):
                es._fetch(es.RENFE)
            self.assertFalse(get.call_args.kwargs['allow_redirects'])
            response.status_code = 200
            response.iter_content.return_value = [b'x' * 1000000]
            with self.assertRaises(ValueError):
                es._fetch(es.RENFE)
