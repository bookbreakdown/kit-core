import { fireEvent, render } from '@testing-library/react-native';
import { VerseReader,readerTextChunks } from '../VerseReader';

const verses=[{anchor:'1:1',source_label:'1',text:'In the beginning God made the heaven and the earth.'},{anchor:'1:2',source_label:'2',text:'But the earth was unsightly and unfurnished.'}];
const sources=[{key:'v1-brenton',label:'Lancelot Charles Lee Brenton (1851)'},{key:'v1-kjv',label:'King James translators (1611)'}];
const theme={name:'test',colors:{background:'#fbf8f0',text:'#2d3029',muted:'#746d5d',accent:'#264c3d',surface:'#f5efe2',border:'#ded7c8'},fonts:{serif:'serif',sans:'sans-serif'}};
const props={verses,sources,sourceKey:'v1-brenton',chapters:[1,2],chapter:1,onSourceChange:jest.fn(),onNavigate:jest.fn(),theme};

beforeEach(()=>jest.clearAllMocks());

test('renders original verse labels, text and stable anchors',()=>{
 const screen=render(<VerseReader {...props}/>);
 expect(screen.getByTestId('verse-1:1')).toBeTruthy();expect(screen.getByText(verses[0].text)).toBeTruthy();
});
test('source picker emits the selected source key',()=>{
 const screen=render(<VerseReader {...props}/>);
 fireEvent.press(screen.getByTestId('source-switcher'));fireEvent.press(screen.getByRole('button',{name:sources[1].label}));
 expect(props.onSourceChange).toHaveBeenCalledWith('v1-kjv');
});
test('the chapter picker opens a grid of chapters and a tap navigates at once',()=>{
 const screen=render(<VerseReader {...props} chapters={[1,2,3]}/>);
 expect(screen.queryByLabelText('Chapter')).toBeNull();expect(screen.queryByLabelText('Verse or paragraph')).toBeNull();
 expect(screen.getByTestId('chapter-picker')).toHaveTextContent(/Chapter 1/);
 fireEvent.press(screen.getByTestId('chapter-picker'));
 expect(screen.getByTestId('chapter-picker-3')).toBeTruthy();
 fireEvent.press(screen.getByTestId('chapter-picker-3'));
 expect(props.onNavigate).toHaveBeenCalledWith(3,'');expect(screen.queryByTestId('chapter-options')).toBeNull();
});
test('tapping the current chapter only closes the picker',()=>{
 const screen=render(<VerseReader {...props}/>);
 fireEvent.press(screen.getByTestId('chapter-picker'));fireEvent.press(screen.getByTestId('chapter-picker-1'));
 expect(props.onNavigate).not.toHaveBeenCalled();expect(screen.queryByTestId('chapter-options')).toBeNull();
});
test('a deep-linked verse that is missing is reported; a present one is not',()=>{
 const missing=render(<VerseReader {...props} initialVerse="99"/>);
 expect(missing.getByText('That verse or paragraph is not present in this source chapter.')).toBeTruthy();missing.unmount();
 const present=render(<VerseReader {...props} initialVerse="2"/>);
 expect(present.queryByRole('alert')).toBeNull();
});
test('afterText renders after the last verse',()=>{
 const {Text}=require('react-native');
 const screen=render(<VerseReader {...props} afterText={<Text testID="after">The free part ends here</Text>}/>);
 expect(screen.getByTestId('after')).toBeTruthy();
});

test('a long source list remains scrollable and the final option can be selected',()=>{
 const many=Array.from({length:9},(_,i)=>({key:`source-${i}`,label:`Historical translator, recension ${i} (1904)`}));
 const screen=render(<VerseReader {...props} sources={many} sourceKey={many[0].key}/>);
 fireEvent.press(screen.getByTestId('source-switcher'));
 fireEvent.scroll(screen.getByTestId('source-options'),{nativeEvent:{contentOffset:{y:500}}});
 fireEvent.press(screen.getByRole('button',{name:many[8].label}));
 expect(props.onSourceChange).toHaveBeenCalledWith('source-8');
});

test('source chapter labels select the original book and chapter without exposing storage numbering',()=>{
 const screen=render(<VerseReader {...props} chapterLabels={{'1':'Book I, Chapter 1','2':'Book II, Chapter 1'}}/>);
 fireEvent.press(screen.getByRole('button',{name:'Chapter: Book I, Chapter 1'}));fireEvent.press(screen.getByRole('button',{name:'Book II, Chapter 1'}));
 expect(props.onNavigate).toHaveBeenCalledWith(2,'');
});


test('paragraph labels retain accessible source identity and a concise display number',()=>{
 const screen=render(<VerseReader {...props} verses={[{anchor:'1:1',source_label:'Chapter 1, paragraph 1',display_number:'1',text:'The complete first paragraph of the source.'}]} numberingLabel="Paragraph"/>);
 expect(screen.getByLabelText('Paragraph Chapter 1, paragraph 1')).toBeTruthy();expect(screen.getByText('1')).toBeTruthy();
 expect(screen.queryByText('Chapter 1, paragraph 1')).toBeNull();
});


test('long continuous source units keep every character without inventing source units',()=>{
 const body=('A source page can end halfway through a sentence. '+String.fromCodePoint(0x1d400)+' ').repeat(2000);
 const chunks=readerTextChunks(body);
 expect(chunks.length).toBeGreaterThan(20);expect(chunks.join('')).toBe(body);
 expect(chunks.every(chunk=>chunk.length<=1801)).toBe(true);
 const screen=render(<VerseReader {...props} verses={[{anchor:'11:1',source_label:'Alexander narrative',display_number:'1',text:body}]}/>);
 expect(screen.getAllByTestId('verse-11:1')).toHaveLength(1);expect(screen.getAllByText('1')).toHaveLength(1);
});

test('every colour comes from the host theme; optional tokens fall back to base tokens',()=>{
 const {StyleSheet}=require('react-native');
 const six=render(<VerseReader {...props} title="Chapter 1" headingActive/>);
 expect(StyleSheet.flatten(six.getByTestId('verse-reader').props.style).backgroundColor).toBe(theme.colors.background);
 const heading=StyleSheet.flatten(six.getByTestId('sync-current-heading').props.style);
 expect(heading.backgroundColor).toBe(theme.colors.surface);expect(heading.color).toBe(theme.colors.text);
 const rich={...theme,colors:{...theme.colors,highlight:'#ecd28b',onHighlight:'#1c382c'}};
 const full=render(<VerseReader {...props} theme={rich} title="Chapter 1" headingActive/>);
 const h2=StyleSheet.flatten(full.getByTestId('sync-current-heading').props.style);
 expect(h2.backgroundColor).toBe('#ecd28b');expect(h2.color).toBe('#1c382c');
});

test('iOS has no "serif" family: the text is set in Georgia',()=>{
 const {Platform,StyleSheet}=require('react-native');
 const os=jest.replaceProperty(Platform,'OS','ios');
 const screen=render(<VerseReader {...props}/>);
 expect(StyleSheet.flatten(screen.getByText(verses[0].text).props.style).fontFamily).toBe('Georgia');
 os.restore();
});
