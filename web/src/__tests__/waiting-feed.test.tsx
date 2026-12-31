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

it('sends the explicit record choice for an ambiguous source',async()=>{
 const {calls}=fakeServer({'/api/status':{body:{twin:{...STATUS,mode:'own'}}},'/api/facts':{body:{items:[],next:null}},'/api/waiting':{body:{items:[{...item(),matches:[{link:'sosia:fact/11',name:'Kiln',employer:'Northwind',from:'2018',to:null,summary:'Owner words',confirmed:true},{link:'sosia:fact/12',name:'Kiln',employer:'Southwind',from:'2019',to:null}]}],next:null}},'/api/suggestions/accept':{body:{id:1,fact:'sosia:fact/11',state:'yes',refused:[]}}});
 render(<Waiting onSessionEnded={()=>{}}/>);await screen.findByRole('heading',{name:'Kiln upgrade 1'});
 expect((screen.getByRole('button',{name:/^Yes, Kiln upgrade 1/}) as HTMLButtonElement).disabled).toBe(true);
 await userEvent.click(screen.getByRole('button',{name:'Yes, for Kiln at Northwind'}));expect(JSON.parse(String(calls.find(c=>c.url.pathname==='/api/suggestions/accept')!.init.body)).target).toBe(11);
});
