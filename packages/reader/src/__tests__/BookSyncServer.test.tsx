/** @jest-environment node */
import {BookSyncReader} from '../BookSyncReader';
jest.mock('react-native',()=>require('react-native-web'));
const {renderToString}=require('react-dom/server');
const theme={name:'t',colors:{background:'#fff',text:'#000',muted:'#777',accent:'#264',surface:'#eee',border:'#ddd'},fonts:{serif:'serif',sans:'sans'}};
test('the narrated reader can be drawn on a server',()=>{
 expect(renderToString(<BookSyncReader theme={theme} verses={[{anchor:'1:1',source_label:'1',text:'In heaven.'}]} tokens={[['In',0,1,1,1,0]]} positionSeconds={0} sources={[]} sourceKey="a" chapters={[1]} chapter={1} notes={[]} playing={false} onSourceChange={()=>{}} onNavigate={()=>{}} onSeek={()=>{}} onTogglePlayback={()=>{}} onNotePlay={()=>{}} onNoteClose={()=>{}}/>)).toContain('heaven');
});
