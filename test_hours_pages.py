"""Public hours guides must be useful and navigable without JavaScript."""
from unittest import TestCase

from scripts import build_hours_pages as hours
from test_about_pages import Tags


class HoursPages(TestCase):
    def test_published_pages_match_source_and_link_to_the_localized_board(self):
        titles, descriptions = set(), set()
        for lang in hours.LANGS:
            for network in hours.NETWORKS:
                with self.subTest(lang=lang, network=network):
                    href = hours.path(lang, network)
                    html = (hours.BASE / 'public' / href.strip('/') / 'index.html').read_text(encoding='utf-8')
                    self.assertEqual(html, hours.page(lang, network))
                    dom = Tags(html)
                    self.assertTrue(dom.matching('html', lang=hours.tag(lang)))
                    self.assertEqual(len(dom.matching('h1')), 1)
                    self.assertTrue(dom.matching('link', rel='canonical', href=hours.ORIGIN + href))
                    self.assertEqual({(a['hreflang'],a['href']) for a in dom.matching('link', rel='alternate')},
                                     {(hours.tag(l), hours.ORIGIN + hours.path(l,network)) for l in hours.LANGS}
                                     | {('x-default',hours.ORIGIN + hours.path('es',network))})
                    self.assertTrue(dom.matching('a', **{'class':'hours-open','href':f'/{lang}/{network}/'}))
                    self.assertTrue(dom.matching('a', href=f'/api/guide/{lang}/{network}/incidents/'))
                    self.assertEqual([x['src'] for x in dom.matching('script')], ['/theme.js?v=98'])
                    self.assertNotIn('fetch(',html)
                    for _,source in hours.SOURCES[network]:
                        self.assertTrue(dom.matching('a',href=source))
                    for other in hours.NETWORKS:
                        if other != network:
                            self.assertTrue(dom.matching('a',href=hours.path(lang,other)))
                    descriptions.add(dom.matching('meta',name='description')[0]['content'])
                    titles.add(dom.matching('meta',property='og:title')[0]['content'])
        self.assertEqual((len(titles),len(descriptions)), (18,18))
