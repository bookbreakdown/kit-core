"""Render each .phone frame in mockups.html to its own PNG at phone width (412 CSS px, 2x). Usage: python3 render.py"""
import pathlib
from playwright.sync_api import sync_playwright

HERE = pathlib.Path(__file__).resolve().parent
NAMES = {
    'm01': '01-menu-canon', 'm02': '02-menu-genesis', 'm03': '03-menu-genesis-skip-summaries',
    'm04': '04-menu-extended-canon-only', 'm05': '05-menu-daniel-extended', 'm06': '06-reader-player',
    'm07': '07-player-expanded', 'm08': '08-chapter-end-next', 'm09': '09-book-end-continue',
    'm10': '10-book-boundary-notice-extended', 'm11': '11-summary-tip-one-tap', 'm12': '12-home-ethiopian-bible',
    'a13': '13-aquinas-menu-parts', 'a14': '14-aquinas-menu-treatises', 'a15': '15-aquinas-menu-question',
    'a16': '16-home-aquinas',
}
with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page(viewport={'width': 1800, 'height': 1000}, device_scale_factor=2)
    page.goto((HERE / 'mockups.html').as_uri())
    page.wait_for_timeout(300)
    for el_id, name in NAMES.items():
        page.locator(f'#{el_id}').screenshot(path=str(HERE / f'{name}.png'))
        print('wrote', name)
    browser.close()
