# Aquinas liturgical calendar

The app ships a civil-date calendar for 2026 through 2030. It follows the
General Roman Calendar and the Proper Calendar for the Dioceses of the United
States, with Epiphany, Ascension, and Corpus Christi on Sundays. Some U.S.
provinces observe Ascension on Thursday. Diocesan and parish propers vary.
The label represents the primary observance for the civil day. Optional
memorials and civic Masses leave the weekday or obligatory memorial as the
primary observance. The Triduum label on Holy Thursday refers to the evening
Mass and the Holy Saturday color to the Easter Vigil. Rose and violet are each
permitted on Gaudete and Laetare Sundays. The app uses rose on those Sundays,
and violet for All Souls and the U.S. Day of Prayer in January.

The annual USCCB publications cover 2026–2028. The 2029–2030 entries are
projections from the same rules, checked against the Aquinas content calendar.
Refresh them when the USCCB publishes the annual editions. The lookup uses a
device-local civil-date string from its caller and returns null outside the
shipped range. It makes no network calls.

## Regenerating

Use the generated year files in the Aquinas content repository's
`calendar` directory. In a separate download directory, save the annual PDFs
as `2026.pdf`, `2027.pdf`, and `2028.pdf`. Save each Civil-year Liturgical
Calendar API response as `lit-YYYY.json` with the header
`Accept-Language: en-US`. Run the generator with those two directories:

```sh
python3 scripts/generate-aquinas-calendar.py /var/www/aquinas-content/calendar /path/to/downloads
npm run test -w @libraryofages/shell -- --runInBand aquinasCalendar
```

The generator requires `pdftotext` and checks complete date coverage,
season boundaries, key major observances and transfers, and daily colors in
the published years.

- [USCCB annual editions](https://www.usccb.org/resources/liturgical-calendar-dioceses-united-states-america)
- [Liturgical Calendar API v5, U.S., civil year example](https://litcal.johnromanodorazio.com/api/v5/calendar/nation/US/2026?year_type=CIVIL)
- [Liturgical Calendar API source](https://github.com/Liturgical-Calendar/LiturgicalCalendarAPI)
