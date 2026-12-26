"""Keep source guides readable without scripting and linked to the right board."""
from html.parser import HTMLParser
from pathlib import Path
import unittest
from scripts.build_about_pages import COPY, LANGS, ORIGIN, ROOT, TAG, page


class Tags(HTMLParser):
    def __init__(self, text):
        super().__init__()
        self.tags = []
        self.feed(text)

    def handle_starttag(self, tag, attrs):
        self.tags.append((tag, dict(attrs)))

    def matching(self, tag, **conditions):
        return [attrs for key, attrs in self.tags if key == tag and
                all(attrs.get(k) == v for k, v in conditions.items())]


class AboutPages(unittest.TestCase):
    def test_six_complete_pages(self):
        titles, descriptions = set(), set()
        for locale in LANGS:
            with self.subTest(locale=locale):
                address = f"/{locale}/about/"
                html = (ROOT / address.strip("/") / "index.html").read_text(encoding="utf-8")
                self.assertEqual(html, page(locale))
                tags = Tags(html)
                self.assertTrue(tags.matching("html", lang=TAG[locale]))
                self.assertEqual(len(tags.matching("h1")), 1)
                self.assertEqual(len(tags.matching("h2")), 5)
                self.assertTrue(tags.matching("link", rel="canonical", href=ORIGIN+address))
                self.assertEqual({(a["hreflang"], a["href"]) for a in tags.matching("link", rel="alternate")},
                                 {(TAG[l], ORIGIN+f"/{l}/about/") for l in LANGS} |
                                 {("x-default", ORIGIN+"/es/about/")})
                for board in ["metro", "renfe", "bus"]:
                    self.assertTrue(tags.matching("a", href=f"/{locale}/{board}/"))
                for l in LANGS:
                    self.assertTrue(tags.matching("a", href=f"/{l}/about/"))
                self.assertEqual([a["src"] for a in tags.matching("script")], ["/theme.js?v=98"])
                self.assertTrue(tags.matching("a", href=f"/api/guide/{locale}/"))
                self.assertFalse("/api/" in html.replace(f"/api/guide/{locale}/", ""))
                self.assertIn(COPY[locale][0], html)
                self.assertIn("OKTransit", html)
                self.assertIn("MobilityLabs", html)
                titles.add(COPY[locale][0])
                descriptions.add(tags.matching("meta", name="description")[0]["content"])
        self.assertEqual((len(titles), len(descriptions)), (6, 6))
