# Revision-bound chapter fixtures

Real-book fixtures preserve the complete source heading sequence and short paragraphs from
each section. source-manifest.json records the original complete-body byte hashes. These
are parser fixtures, not replacements for the full published books.

Pride and Prejudice has 62 H2 headings: one book title and 61 narrative chapters I–LXI.
V2 removes only the proven matching book title and retains its byline as Front matter,
therefore 62 reading sections. Frankenstein retains Front matter, Introduction, Preface
and 28 H3 sections (31 total). Alice retains Front matter, Contents and 12 H3 chapters.
Mixed verifies structural H2 parts parent H3 chapters without empty phantom chapters,
while prose under a part heading remains readable. First-H2 and sole-H2 fixtures prevent
silent deletion of a real opening section or a poem. Legacy fixture expectations stay fixed.

PHP, website JS and kit-core test the same Markdown and expected section records. A body
revision explicitly selects legacy-h3-v1 or hierarchical-v2; heading inspection never changes
the contract of an existing download or saved reading position.
