import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { Waiting } from '../screens/Waiting.tsx';
import { fakeServer, STATUS } from './fake-server.ts';
const change = { do: 'fact', kind: 'project', name: 'Kiln upgrade', employer: 'Northwind', summary: 'Feed words', from: '2019', to: '2022' };
const item = (id = 1) => ({ id, link: `sosia:suggestion/${id}`, type: 'suggestion', kind: 'project', label: `Kiln upgrade ${id}`, date: '2026-12-31', from: 'sosia:document/1#line=1', fromName: 'notes.txt, line 1', passage: 'Made-up work.', place: 'GigRadar', held: null, change, against: [] });
beforeEach(() => sessionStorage.setItem('sosia-key', 'test-key'));
afterEach(() => vi.unstubAllGlobals());
it('pages Waiting with Show more and names the employer group', async () => {
  const { calls } = fakeServer({ '/api/status': { body: { twin: { ...STATUS, mode: 'own' } } }, '/api/facts': { body: { items: [], next: null } }, '/api/waiting': url => ({ body: url.searchParams.has('after') ? { items: [item(2)], next: null } : { items: [item()], next: 's1' } }) });
  render(<Waiting onSessionEnded={() => {}} />);
  await screen.findByRole('heading', { name: 'Kiln upgrade 1' });
  expect(screen.getByRole('heading', { name: 'Northwind' })).toBeTruthy();
  await userEvent.click(screen.getByRole('button', { name: 'Show more' }));
  expect(await screen.findByRole('heading', { name: 'Kiln upgrade 2' })).toBeTruthy();
  expect(calls.some(c => c.url.searchParams.get('after') === 's1')).toBe(true);
});
it('shows current dates and words, every alias range, and explicit date editing', async () => {
  const { calls } = fakeServer({ '/api/status': { body: { twin: { ...STATUS, mode: 'own' } } }, '/api/facts': { body: { items: [], next: null } }, '/api/waiting': { body: { items: [{ ...item(), existing: { name: 'Kiln upgrade', summary: 'Owner own words', from: '2019-03', to: '2021-06' }, sources: [{ source: 'sosia:document/1#line=1', passage: 'Made-up work.', place: 'GigRadar', held: null, sourceName: 'notes.txt', change: { ...change, name: 'Northwind GmbH', from: '2021', to: '2023' } }] }], next: null } }, '/api/suggestions/accept': { body: { id: 1, fact: 'sosia:fact/1', state: 'yes', refused: [] } } });
  render(<Waiting onSessionEnded={() => {}} />);
  await screen.findByRole('heading', { name: 'Kiln upgrade 1' });
  expect(screen.getByText(/You said 2019-03 to 2021-06; this file says 2019 to 2022/)).toBeTruthy();
  expect(screen.getByText(/Owner own words/)).toBeTruthy();
  expect(screen.getByText(/Northwind GmbH.*2021.*2023/)).toBeTruthy();
  await userEvent.click(screen.getByRole('button', { name: 'Change it first, Kiln upgrade 1' }));
  const from = screen.getByLabelText('From'); await userEvent.clear(from); await userEvent.type(from, '2018-02');
  await userEvent.click(screen.getByRole('button', { name: 'Yes, as changed' }));
  expect(JSON.parse(String(calls.find(c => c.url.pathname === '/api/suggestions/accept')!.init.body)).change.from).toBe('2018-02');
});

it('keeps announcing the remaining pages after the loaded page is answered', async () => {
  fakeServer({ '/api/status': { body: { twin: { ...STATUS, mode: 'own' } } }, '/api/facts': { body: { items: [], next: null } }, '/api/waiting': { body: { items: [item()], next: 's1' } }, '/api/suggestions/accept': { body: { id: 1, fact: 'sosia:fact/1', state: 'yes', refused: [] } } });
  render(<Waiting onSessionEnded={() => {}} />);
  await screen.findByRole('heading', { name: 'Kiln upgrade 1' });
  await userEvent.click(screen.getByRole('button', { name: /^Yes, Kiln upgrade 1/ }));
  expect(await screen.findByRole('heading', { name: 'More things wait for your yes' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Show more' })).toBeTruthy();
});

it('starts name edits from the record and allows the full summary limit',async()=>{
 const {calls}=fakeServer({'/api/status':{body:{twin:{...STATUS,mode:'own'}}},'/api/facts':{body:{items:[],next:null}},'/api/waiting':{body:{items:[{...item(),existing:{name:'Owner kiln',summary:'Long '.repeat(150),from:'2019',to:null}}],next:null}},'/api/suggestions/accept':{body:{id:1,fact:'sosia:fact/1',state:'yes'}}});
 render(<Waiting onSessionEnded={()=>{}}/>);await screen.findByRole('heading',{name:'Kiln upgrade 1'});await userEvent.click(screen.getByRole('button',{name:'Change it first, Kiln upgrade 1'}));
 expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('Owner kiln');expect((screen.getByLabelText('In a line') as HTMLInputElement).maxLength).toBe(4000);
 await userEvent.click(screen.getByRole('button',{name:'Yes, as changed'}));expect(JSON.parse(String(calls.find(c=>c.url.pathname==='/api/suggestions/accept')!.init.body)).change.summary.length).toBeGreaterThan(400);
});
it('shows both ambiguous records and marks unconfirmed on-file details honestly',async()=>{
 fakeServer({'/api/status':{body:{twin:{...STATUS,mode:'own'}}},'/api/facts':{body:{items:[],next:null}},'/api/waiting':{body:{items:[{...item(),existing:{name:'Kiln',summary:'Old inference',from:'2018',to:null,confirmed:false},matches:[{link:'sosia:fact/1',name:'Kiln',employer:'Northwind',from:'2018',to:null},{link:'sosia:fact/2',name:'Kiln',employer:'Southwind',from:'2019',to:null}]}],next:null}}});
 render(<Waiting onSessionEnded={()=>{}}/>);await screen.findByRole('heading',{name:'Kiln upgrade 1'});expect(screen.getByText(/Which fact is this/)).toBeTruthy();expect(screen.getAllByRole('link',{name:'Kiln'})).toHaveLength(2);expect(screen.getByText(/On file, unconfirmed/)).toBeTruthy();
});

it('says not shown, and never not on file, for what only a held paper says', async () => {
  const gaps = { summary: null, from: null, to: null, employer: null }, routes = (more: object) => ({ '/api/status': { body: { twin: { ...STATUS, mode: 'own' } } }, '/api/facts': { body: { items: [], next: null } }, '/api/waiting': { body: { items: [{ ...item(), existing: { name: 'Kiln', confirmed: true, ...gaps, ...more } }, { ...item(2), matches: [{ link: 'sosia:fact/1', name: 'Kiln', ...gaps, ...more }] }], next: null } } });
  fakeServer(routes({ notShown: true }));
  const held = render(<Waiting onSessionEnded={() => {}} />);
  expect(await screen.findByText(/On file, with years that are not shown; this file says 2019 to 2022/)).toBeTruthy();
  expect(screen.getByText(/On file: not shown\./)).toBeTruthy();
  expect(screen.getByText(/Employer not shown · Start not shown to end not shown/)).toBeTruthy();
  expect(screen.getByText('Summary not shown')).toBeTruthy();
  expect(held.container.textContent).not.toMatch(/unknown|not on file|No summary on file/i);
  held.unmount();
  fakeServer(routes({}));
  render(<Waiting onSessionEnded={() => {}} />);
  expect(await screen.findByText(/You said unknown to unknown; this file says 2019 to 2022/)).toBeTruthy();
  expect(screen.getByText('No summary on file')).toBeTruthy();
  expect(screen.queryByText(/not shown/)).toBeNull();
});
it('sends the explicit record choice for an ambiguous source',async()=>{
 const {calls}=fakeServer({'/api/status':{body:{twin:{...STATUS,mode:'own'}}},'/api/facts':{body:{items:[],next:null}},'/api/waiting':{body:{items:[{...item(),matches:[{link:'sosia:fact/11',name:'Kiln',employer:'Northwind',from:'2018',to:null,summary:'Owner words',confirmed:true},{link:'sosia:fact/12',name:'Kiln',employer:'Southwind',from:'2019',to:null}]}],next:null}},'/api/suggestions/accept':{body:{id:1,fact:'sosia:fact/11',state:'yes',refused:[]}}});
 render(<Waiting onSessionEnded={()=>{}}/>);await screen.findByRole('heading',{name:'Kiln upgrade 1'});
 expect((screen.getByRole('button',{name:/^Yes, Kiln upgrade 1/}) as HTMLButtonElement).disabled).toBe(true);
 await userEvent.click(screen.getByRole('button',{name:'Yes, for Kiln at Northwind'}));expect(JSON.parse(String(calls.find(c=>c.url.pathname==='/api/suggestions/accept')!.init.body)).target).toBe(11);
});
it('lets the owner say that an unclear one is new, or change it first with its employer',async()=>{
 const {employer:_none,...unscoped}=change;
 const row={...item(),change:unscoped,matches:[{link:'sosia:fact/11',name:'Kiln',employer:'Northwind',from:null,to:null}]};
 const routes={'/api/status':{body:{twin:{...STATUS,mode:'own'}}},'/api/facts':{body:{items:[],next:null}},'/api/waiting':{body:{items:[row],next:null}},'/api/suggestions/accept':{body:{id:1,fact:'sosia:fact/9',state:'yes',refused:[]}}};
 const first=fakeServer(routes);
 const {unmount}=render(<Waiting onSessionEnded={()=>{}}/>);
 await userEvent.click(await screen.findByRole('button',{name:'No, it is a new one'}));
 expect(JSON.parse(String(first.calls.find(c=>c.url.pathname==='/api/suggestions/accept')!.init.body))).toEqual({id:1,target:'new'});
 unmount();
 const second=fakeServer(routes);
 render(<Waiting onSessionEnded={()=>{}}/>);
 await userEvent.click(await screen.findByRole('button',{name:'Change it first, Kiln upgrade 1'}));
 await userEvent.type(screen.getByLabelText('Employer'),'Eastwind');
 await userEvent.click(screen.getByRole('button',{name:'Yes, as changed'}));
 expect(JSON.parse(String(second.calls.find(c=>c.url.pathname==='/api/suggestions/accept')!.init.body)).change.employer).toBe('Eastwind');
});
it('the form shows the employer on file, and an emptied one is sent as none',async()=>{
 const row={...item(1),existing:{confirmed:true,name:'Kiln',summary:null,from:null,to:null,employer:'Southwind'}};
 const {calls}=fakeServer({'/api/status':{body:{twin:{...STATUS,mode:'own'}}},'/api/facts':{body:{items:[],next:null}},'/api/waiting':{body:{items:[row],next:null}},'/api/suggestions/accept':{body:{id:1,fact:'sosia:fact/9',state:'yes',refused:[]}}});
 render(<Waiting onSessionEnded={()=>{}}/>);
 await userEvent.click(await screen.findByRole('button',{name:'Change it first, Kiln upgrade 1'}));
 const field=screen.getByLabelText('Employer');expect((field as HTMLInputElement).value).toBe('Southwind');
 await userEvent.clear(field);
 await userEvent.click(screen.getByRole('button',{name:'Yes, as changed'}));
 expect(JSON.parse(String(calls.find(c=>c.url.pathname==='/api/suggestions/accept')!.init.body)).change.employer).toBeNull();
});
it('picking one side of a dispute gives no answer to the same name at another employer',async()=>{
 const side=(id:number,stance:'affirms'|'denies')=>({link:`sosia:suggestion/${id}`,suggestion:id,source:`fiction:${id}`,sourceName:null,says:`Words ${id}`,held:null,stance});
 const denial={...item(3),change:{do:'evidence',kind:'project',name:'Kiln upgrade',stance:'denies'},against:[side(1,'affirms'),side(2,'affirms')]};
 const north={...item(1),against:[side(3,'denies')]}, south={...item(2),change:{...change,employer:'Southwind'},against:[side(3,'denies')]};
 const {calls}=fakeServer({'/api/status':{body:{twin:{...STATUS,mode:'own'}}},'/api/facts':{body:{items:[],next:null}},'/api/waiting':{body:{items:[denial,north,south],next:null}},'/api/suggestions/accept':{body:{id:1,fact:'sosia:fact/9',state:'yes',refused:[3]}}});
 const {container}=render(<Waiting onSessionEnded={()=>{}}/>);await screen.findByRole('heading',{name:'Kiln upgrade 3'});
 const buttons=[...container.querySelectorAll('li.ask')][0]!.querySelectorAll('button');
 const pick=[...buttons].filter(b=>/right/i.test(b.textContent??''))[1]!;
 await userEvent.click(pick);
 expect(JSON.parse(String(calls.find(c=>c.url.pathname==='/api/suggestions/accept')!.init.body))).toEqual({id:1,refuse:[3]});
});

it('says in plain words that a recording is not in the twin, and keeps "Held" for what somebody held', async () => {
  const from = (source: string, held: string) => ({ source, passage: null, place: null, held, sourceName: source, change });
  fakeServer({ '/api/status': { body: { twin: { ...STATUS, mode: 'own' } } }, '/api/facts': { body: { items: [], next: null } }, '/api/waiting': { body: { items: [{ ...item(), sources: [from('sosia:recording/4#turn=1', 'its recording cannot be found'), from('sosia:evidence/9', 'its original cannot be found'), from('sosia:recording/5#turn=1', 'held by the owner')] }], next: null } } });
  render(<Waiting onSessionEnded={() => {}} />);
  expect(await screen.findByText('Its recording is not in the twin.')).toBeTruthy();
  expect(screen.getByText('The piece it was copied from is not in the twin.')).toBeTruthy();
  expect(screen.getByText('Held: held by the owner.')).toBeTruthy();
  expect(screen.queryByText(/Held: its/)).toBeNull();
});
