"""Public poster data, interval semantics, 6×15 routes, ordinary links with JS off."""
import unittest
from scripts import build_metro_intervals as model
from test_about_pages import Tags


class MetroIntervals(unittest.TestCase):
    def test_poster_transcription(self):
        sections=model.DATA['sections']
        self.assertEqual(len(sections),18)
        self.assertEqual(set(sections),{k for code,sec in model.SECTIONS.values() for k,_ in sec})
        cells=0
        for line,days in sections.items():
            self.assertEqual(tuple(days),model.DAYS)
            for day,rows in days.items():
                with self.subTest(line=line,day=day):
                    self.assertEqual((rows[0][0],rows[-1][1]),(605,2600))
                    last=605
                    for start,end,raw in rows:
                        self.assertEqual(start,last)
                        self.assertGreater(end,start)
                        self.assertLess(end%100,60)
                        self.assertRegex(raw,r'^\d+(?:\.5)?(?:-\d+(?:\.5)?)?\*?$')
                        v=[float(n) for n in raw.rstrip('*').split('-')]
                        self.assertLessEqual(v[0],v[-1]);self.assertGreater(v[0],0)
                        last=end;cells+=1
        self.assertEqual(cells,461)
        self.assertIn([730,930,'2-3'],sections['3']['mon-thu'])
        self.assertIn([700,1400,'4.5-5.5'],sections['6-2']['mon-thu'])
        self.assertIn([730,930,'2.5-3.5'],sections['6-1']['mon-thu'])
        self.assertIn([700,2400,'7.5*'],sections['7b']['sat'])
        self.assertIn([605,2300,'12*'],sections['9b']['sun-holiday'])
        self.assertIn([2400,2500,'10.5*'],sections['10a']['fri'])
        self.assertIn([2200,2600,'16.5-17.5'],sections['ML1']['sun-holiday'])

    def test_pages(self):
        titles=set();descriptions=set()
        for lang in model.NATIVE:
            for slug in [None,*model.SECTIONS]:
                with self.subTest(lang=lang,slug=slug):
                    href=model.url(lang,slug)
                    html=(model.ROOT/'public'/href.strip('/')/'index.html').read_text(encoding='utf-8')
                    self.assertEqual(html,model.render(lang,slug))
                    dom=Tags(html)
                    self.assertEqual(len(dom.matching('h1')),1)
                    self.assertTrue(dom.matching('link',rel='canonical',href=model.ORIGIN+href))
                    self.assertEqual({(a['hreflang'],a['href']) for a in dom.matching('link',rel='alternate')},
                                     {(model.tag(l),model.ORIGIN+model.url(l,slug)) for l in model.NATIVE}
                                     |{('x-default',model.ORIGIN+model.url('es',slug))})
                    self.assertTrue(dom.matching('a',**{'class':'interval-cta','href':f'/{lang}/metro/'}))
                    self.assertTrue(dom.matching('a',href=f'/api/guide/{lang}/metro/incidents/'))
                    self.assertTrue(dom.matching('a',href=model.DATA['sourcePDF']))
                    self.assertTrue(dom.matching('a',href=model.DATA['sourcePage']))
                    self.assertIn('Powered by CRTM',html)
                    self.assertIn('26-27.A',html)
                    if slug:
                        self.assertEqual(len(dom.matching('table')),4*len(model.SECTIONS[slug][1]))
                        self.assertTrue(dom.matching('a',href=model.url(lang)))
                    else:
                        for s in model.SECTIONS:self.assertTrue(dom.matching('a',href=model.url(lang,s)))
                    titles.add(dom.matching('meta',property='og:title')[0]['content'])
                    descriptions.add(dom.matching('meta',name='description')[0]['content'])
        self.assertEqual((len(titles),len(descriptions)),(90,90))
