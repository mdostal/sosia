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
