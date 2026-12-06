"""स्थानिक Chromium मध्ये प्रत्यक्ष Browser history चाचण्या; बाह्य सेवा नाहीत."""
import pathlib
import os
import unittest
import base64
from playwright.sync_api import sync_playwright, expect

ROOT = pathlib.Path(__file__).resolve().parents[2] / 'dist/navigation-demo'

def module_url(source):
    return 'data:text/javascript;base64,' + base64.b64encode(source.encode()).decode()

def load_fixture(page):
    # Network व HTTP server शिवाय compiled ES modules प्रत्यक्ष Chromium मध्ये चालवा.
    core = module_url((ROOT / 'navigation/core.js').read_text())
    adapter = module_url((ROOT / 'navigation/browser.js').read_text().replace("'./core.js'", repr(core)))
    demo = (ROOT / 'demo/main.js').read_text().replace("'../navigation/core.js'", repr(core)).replace("'../navigation/browser.js'", repr(adapter))
    page.set_content('<html lang="mr"><body><div id="app"></div></body></html>')
    page.add_style_tag(content=(ROOT / 'style.css').read_text())
    page.evaluate('(url) => import(url)', module_url(demo))

class BrowserTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch(executable_path=os.environ.get('VYAJ_TEST_CHROMIUM', '/usr/bin/chromium'), args=['--no-sandbox'])

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()

    def setUp(self):
        self.context = self.browser.new_context(viewport={'width': 390, 'height': 844})
        self.page = self.context.new_page()
        self.errors = []
        self.external = []
        self.page.on('pageerror', lambda error: self.errors.append(str(error)))
        self.page.on('request', lambda req: self.external.append(req.url) if req.url.startswith(('http:', 'https:')) else None)
        load_fixture(self.page)
        expect(self.page.get_by_test_id('open-demo')).to_be_visible()
        self.click('open-demo')

    def tearDown(self):
        self.context.close()
        self.assertEqual(self.errors, [])
        self.assertEqual(self.external, [])

    def click(self, name):
        self.page.get_by_test_id(name).click()

    def screen(self, name):
        expect(self.page.get_by_test_id('screen')).to_have_attribute('data-screen', name)

    def test_real_back_after_many_root_changes(self):
        length = self.page.evaluate('history.length')
        for _ in range(15):
            self.click('bottom-months')
            self.click('bottom-cashbook')
            self.click('bottom-collection')
        self.assertEqual(self.page.evaluate('history.length'), length)
        self.page.go_back()
        self.screen('home')
        self.page.go_forward()
        self.screen('home')

    def test_manual_overlay_close_no_history_growth(self):
        length = self.page.evaluate('history.length')
        for _ in range(20):
            self.click('menu')
            self.click('close-overlay')
        self.assertEqual(self.page.evaluate('history.length'), length)
        self.page.go_back()
        self.screen('home')
        expect(self.page.locator('dialog')).to_have_count(0)

    def test_customer_overlay_back_chain(self):
        self.click('route-customers')
        self.click('customer-demo')
        for tab in ('principal', 'promises', 'accounts', 'tools'):
            self.click('tab-' + tab)
            expect(self.page.get_by_test_id('tab-' + tab)).to_have_attribute('aria-pressed', 'true')
        self.click('customer-tools')
        self.page.go_back()
        self.screen('customer')
        expect(self.page.locator('dialog')).to_have_count(0)
        self.page.go_back()
        self.screen('customers')
        self.page.go_back()
        self.screen('home')

    def test_escape_closes_dialog(self):
        self.click('notifications')
        self.page.keyboard.press('Escape')
        expect(self.page.locator('dialog')).to_have_count(0)
        self.screen('home')
        expect(self.page.get_by_test_id('notifications')).to_be_focused()

    def test_all_layouts(self):
        for layout, ids in [('advanced', ['home','customers','collection','reports','more']), ('business', ['home','day','new','udhaari','cashbook']), ('classic', ['home','months','new','cashbook','collection'])]:
            self.click('menu')
            self.page.locator('dialog').get_by_test_id('route-more').click()
            self.click('layout-' + layout)
            self.screen('home')
            self.assertEqual(self.page.locator('nav button').count(), 5)
            for id in ids:
                expect(self.page.get_by_test_id('bottom-' + id)).to_be_visible()

    def test_lock_clears_view_and_history_cannot_unlock(self):
        self.click('route-customers')
        self.click('customer-demo')
        self.click('lock')
        expect(self.page.get_by_test_id('screen')).to_have_count(0)
        self.page.go_back()
        expect(self.page.get_by_test_id('open-demo')).to_be_visible()
        self.page.go_forward()
        expect(self.page.get_by_test_id('open-demo')).to_be_visible()
        self.click('open-demo')
        self.screen('home')

    def test_fresh_document_starts_locked(self):
        self.click('bottom-cashbook')
        fresh = self.context.new_page()
        try:
            load_fixture(fresh)
            expect(fresh.get_by_test_id('open-demo')).to_be_visible()
        finally:
            fresh.close()

    def test_inactivity_timer(self):
        self.page.clock.install()
        self.click('bottom-months')
        self.page.clock.fast_forward(61_000)
        expect(self.page.get_by_test_id('open-demo')).to_be_visible()
        expect(self.page.get_by_test_id('screen')).to_have_count(0)

    def test_pagehide_event_locks_demo(self):
        self.click('route-customers')
        self.click('customer-demo')
        self.page.evaluate("window.dispatchEvent(new PageTransitionEvent('pagehide'))")
        expect(self.page.get_by_test_id('open-demo')).to_be_visible()
        expect(self.page.get_by_test_id('screen')).to_have_count(0)

    def test_mobile_and_desktop_no_horizontal_overflow(self):
        for width in (320, 390, 1280):
            self.page.set_viewport_size({'width': width, 'height': 844})
            self.assertTrue(self.page.evaluate('document.documentElement.scrollWidth <= innerWidth'))
        self.screen('home')

    def test_back_reaches_prior_history_entry(self):
        prior = self.context.new_page()
        try:
            prior.evaluate("history.replaceState({outside:true}, ''); history.pushState(null, '')")
            load_fixture(prior)
            prior.get_by_test_id('open-demo').click()
            prior.get_by_test_id('bottom-months').click()
            prior.go_back()
            expect(prior.get_by_test_id('screen')).to_have_attribute('data-screen', 'home')
            prior.go_back()
            self.assertTrue(prior.evaluate('history.state.outside'))
            expect(prior.get_by_test_id('open-demo')).to_be_visible()
        finally:
            prior.close()

    def test_nine_menu_groups_and_all_routes(self):
        self.click('menu')
        self.assertEqual(self.page.locator('dialog details').count(), 9)
        ids = self.page.locator('dialog button[data-testid^="route-"]').evaluate_all('(els)=>els.map(e=>e.dataset.testid)')
        self.assertEqual(len(set(ids)), 10)
        self.assertEqual(len(ids), 10)
        self.click('close-overlay')

    def test_amount_mask_across_routes(self):
        self.click('privacy')
        expect(self.page.get_by_test_id('screen')).not_to_contain_text('₹65,000')
        self.click('route-customers')
        self.click('customer-demo')
        expect(self.page.get_by_test_id('screen')).not_to_contain_text('₹6,500')
        self.click('tab-principal')
        expect(self.page.get_by_test_id('screen')).not_to_contain_text('₹65,000')
        self.click('privacy')
        expect(self.page.get_by_test_id('screen')).to_contain_text('₹65,000')

if __name__ == '__main__':
    unittest.main(verbosity=2)
