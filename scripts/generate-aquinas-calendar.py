#!/usr/bin/env python3
"""Build the offline Roman Rite calendar for the Aquinas app.

Pass the Aquinas content calendar directory and a directory containing USCCB
PDFs named 2026.pdf–2028.pdf plus Liturgical Calendar API Civil-year JSON
named lit-2026.json–lit-2030.json. See the app calendar source for URLs.
"""

import argparse
import collections
import datetime as dt
import json
import re
import subprocess
from pathlib import Path

YEARS = range(2026, 2031)
PUBLISHED_YEARS = range(2026, 2029)
MONTHS = {
    dt.date(2000, month, 1).strftime('%B').upper(): month
    for month in range(1, 13)
}
SEASONS = {
    'advent': 'Advent',
    'christmas': 'Christmas',
    'ordinary': 'Ordinary Time',
    'lent': 'Lent',
    'triduum': 'Easter Triduum',
    'easter': 'Easter',
}
MAJOR_EVENTS = {
    'mary-mother-of-god': 'MaryMotherOfGod',
    'epiphany': 'Epiphany',
    'baptism-of-the-lord': 'BaptismLord',
    'conversion-of-paul': 'ConversionStPaul',
    'thomas-aquinas': 'StThomasAquinas',
    'presentation': 'Presentation',
    'ash-wednesday': 'AshWednesday',
    'chair-of-peter': 'ChairStPeter',
    'joseph': 'StJoseph',
    'annunciation': 'Annunciation',
    'palm-sunday': 'PalmSun',
    'holy-thursday': 'HolyThurs',
    'good-friday': 'GoodFri',
    'easter-vigil': 'EasterVigil',
    'easter': 'Easter',
    'divine-mercy': 'Easter2',
    'ascension': 'Ascension',
    'pentecost': 'Pentecost',
    'trinity': 'Trinity',
    'corpus-christi': 'CorpusChristi',
    'sacred-heart': 'SacredHeart',
    'immaculate-heart': 'ImmaculateHeart',
    'birth-of-john-the-baptist': 'NativityJohnBaptist',
    'peter-and-paul': 'StsPeterPaulAp',
    'transfiguration': 'Transfiguration',
    'dominic': 'StDominic',
    'assumption': 'Assumption',
    'augustine': 'StAugustineHippo',
    'exaltation-of-the-cross': 'ExaltationCross',
    'archangels': 'StsArchangels',
    'rosary': 'OurLadyOfTheRosary',
    'all-saints': 'AllSaints',
    'all-souls': 'AllSouls',
    'albert-the-great': 'StAlbertGreat',
    'christ-the-king': 'ChristKing',
    'advent-1': 'Advent1',
    'immaculate-conception': 'ImmaculateConception',
    'guadalupe': 'OurLadyOfGuadalupe',
    'christmas': 'Christmas',
    'holy-family': 'HolyFamily',
}
NAME_CORRECTIONS = {
    'StThomasAquinas': 'Saint Thomas Aquinas, Priest and Doctor of the Church',
    'EasterVigil': 'Holy Saturday and the Easter Vigil',
    'HolyThurs': 'Holy Thursday (Mass of the Lord’s Supper)',
    'StMartha': 'Saints Martha, Mary, and Lazarus',
    'StKateriTekakwitha': 'Saint Kateri Tekakwitha, Virgin',
    'PrayerUnborn': 'Day of Prayer for the Legal Protection of Unborn Children',
}
OPTIONAL_CIVIC_MASSES = {'IndependenceDay', 'ThanksgivingDay'}
COLOR_PREFERENCE = {
    'Advent3': 'rose',
    'Lent4': 'rose',
    'AllSouls': 'violet',
    'PrayerUnborn': 'violet',
    # No April 11 occurrence of this memorial in the three published years.
    # Its proper is from the Common of Martyrs.
    'StStanislaus': 'red',
}
COLORS = {'green', 'red', 'rose', 'violet', 'white'}

def official_rows(path, year):
    contents = subprocess.check_output(['pdftotext', '-layout', path, '-'], text=True)
    month = None
    rows = {}
    for line in contents.splitlines():
        header = re.fullmatch(r'\s*(\w+) (\d{4})\s*', line)
        if header and header[1] in MONTHS:
            month = MONTHS[header[1]] if int(header[2]) == year else None
        if not month:
            continue
        row = re.fullmatch(
            r'\s*(\d{1,2})\s+(SUN|Mon|Tue|Wed|Thu|Fri|Sat)\s+(.+?)\s{2,}'
            r'(\w+(?:(?: or |/)\w+)*)\s*', line
        )
        if row:
            day = dt.date(year, month, int(row[1]))
            assert day.strftime('%a').lower() == row[2].lower(), (day, line)
            # The Sunday-Ascension provinces are listed last for both dates.
            rows[day.isoformat()] = (row[3], row[4])
    return rows

def candidate_events(path, year):
    raw = json.loads(path.read_text())
    assert all(raw['settings'][key] == value for key, value in {
        'year': year, 'year_type': 'CIVIL', 'national_calendar': 'US',
        'ascension': 'SUNDAY', 'corpus_christi': 'SUNDAY', 'epiphany': 'SUNDAY_JAN2_JAN8',
        'locale': 'en_US',
    }.items())
    events = collections.defaultdict(list)
    for event in raw['litcal']:
        if not event.get('is_vigil_mass'):
            events[event['date'][:10]].append(event)
    return events, raw['metadata']['version']

def primary_event(events, date, season, published):
    eligible = [
        event for event in events
        if event['grade'] not in {1, 2} and event['event_key'] not in OPTIONAL_CIVIC_MASSES
        # Ordinary memorials become optional commemorations on Lenten weekdays.
        and not (event['grade'] == 3 and season == 'Lent')
    ]
    if not eligible and {event['event_key'] for event in events} == {'StCecilia', 'ThanksgivingDay'}:
        # The optional Mass for Thanksgiving does not displace this memorial.
        return next(event for event in events if event['event_key'] == 'StCecilia')
    if not eligible:
        # Two coincident obligatory memorials are optional for that year.
        # LitCal omits the weekday when it demotes this pair.
        assert published and published[0] == 'Weekday' and len(events) > 1, (date, events)
        return {'event_key': '', 'name': 'Weekday in Ordinary Time', 'color': ['green'],
                'liturgical_season_lcl': 'Ordinary Time'}
    ranked = sorted(eligible, key=lambda event: event['grade'], reverse=True)
    assert len(ranked) == 1 or ranked[0]['grade'] > ranked[1]['grade'], (date, ranked)
    return ranked[0]

def generate(content_dir, source_dir):
    official_colors = {}
    lines = []
    for year in YEARS:
        local = json.loads((content_dir / f'{year}.json').read_text())
        events, version = candidate_events(source_dir / f'lit-{year}.json', year)
        days = local['days']
        published = official_rows(source_dir / f'{year}.pdf', year) if year in PUBLISHED_YEARS else {}
        dates = [dt.date(year, 1, 1) + dt.timedelta(days=offset)
                 for offset in range((dt.date(year + 1, 1, 1) - dt.date(year, 1, 1)).days)]
        assert [d['date'] for d in days] == [date.isoformat() for date in dates]
        assert set(events) == set(d['date'] for d in days)
        assert year not in PUBLISHED_YEARS or set(published) == set(events)
        for day in days:
            date = day['date']
            season = SEASONS[day['season']]
            event = primary_event(events[date], date, season, published.get(date))
            key = event['event_key']
            assert event['liturgical_season_lcl'] == season, (date, event, season)
            major = next((major for major in day['events'] if MAJOR_EVENTS[major['key']] == key), None)
            if day['events'] and not major:
                # Optional memorials, memorials superseded by a solemnity, and
                # feasts or memorials suppressed by the Sunday take lower priority.
                assert all(
                    item['rank'] == 'memorial'
                    or item['rank'] == 'feast' and dt.date.fromisoformat(date).weekday() == 6
                    for item in day['events']
                ), (date, day['events'], event)
            source_name = re.sub(r'^\[ USA? \] ', '', event['name'])
            major_name = re.sub(r' \(Aquinas’s teacher\)| \(founder of Aquinas’s order\)', '',
                                major['name'].replace("'", "’")) if major else source_name
            name = NAME_CORRECTIONS.get(key, major_name)
            if date in published:
                official_options = published[date][1].replace('/', ' or ').split(' or ')
                color = COLOR_PREFERENCE.get(key, official_options[0])
                assert color in official_options, (date, color, official_options)
                assert key not in official_colors or official_colors[key] == color, (date, key, color)
                official_colors[key] = color
            else:
                color = COLOR_PREFERENCE.get(key) or official_colors.get(key)
                if not color:
                    assert len(event['color']) == 1, (date, key, event['color'])
                    color = event['color'][0].replace('purple', 'violet')
            assert color in COLORS, (date, color)
            value = json.dumps([name, season, color], ensure_ascii=False)
            lines.append(f'  "{date}": {value},')
        basis = 'USCCB published colors and full civil-date coverage' if published else 'projected using checked dates, season boundaries and published observance colors'
        print(f'{year}: {len(days)} dates, Liturgical Calendar API v{version}, {basis}')
    return ('// Generated by scripts/generate-aquinas-calendar.py.\n'
            'export const calendarDays: Readonly<Partial<Record<string, readonly [string, string, string]>>> = {\n'
            + '\n'.join(lines) + '\n};\n')

if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('content_dir', type=Path)
    parser.add_argument('source_dir', type=Path)
    args = parser.parse_args()
    target = Path(__file__).resolve().parents[1] / 'packages/shell/src/aquinas/calendar.generated.ts'
    target.write_text(generate(args.content_dir, args.source_dir))
