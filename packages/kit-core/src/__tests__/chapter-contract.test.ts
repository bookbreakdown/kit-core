import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseBook, splitChapters } from '../parse-book';
const dir = join(__dirname, '../../fixtures/chapter-contract-v2');
const cases: {id:string;title:string}[] = JSON.parse(readFileSync(join(dir,'cases.json'),'utf8'));
it.each(cases)('v2 preserves sections: $id', ({id,title}) => {
 const raw=readFileSync(join(dir,id+'.md'),'utf8');
 expect(splitChapters(raw,'hierarchical-v2',title)).toEqual(JSON.parse(readFileSync(join(dir,id+'.json'),'utf8')).chapters);
 expect(parseBook(raw,title,'hierarchical-v2').chapterContract).toBe('hierarchical-v2');
});
it('keeps first real H2, sole title poem, preface and structural parents',()=>{
 const sections=splitChapters(readFileSync(join(dir,'mixed.md'),'utf8'),'hierarchical-v2','Mixed');
 expect(sections.map(c=>c.title)).toEqual(['Front matter','Preface','First real chapter','Second','Part Two','Third']);
 expect(sections[2].part_title).toBe('Part One');expect(sections[5].part_title).toBe('Part Two');
 expect(splitChapters('## First real chapter\n\nFirst prose','hierarchical-v2','Book')[0].title).toBe('First real chapter');
});
