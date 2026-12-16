import { parsePresenterReply, salvageSummary } from './presenter-reply';

const card = { component: 'KPICard', props: { title: 'Sales', value: '₦1M' } };
const good = JSON.stringify({ summary: '## Sales\n\nA "good" day {so far}.', layout: [card] });

describe('parsePresenterReply', () => {
  it('reads a valid reply', () => {
    expect(parsePresenterReply(good)).toEqual({ summary: '## Sales\n\nA "good" day {so far}.', layout: [card] });
  });

  it('ignores stray text around the object', () => {
    expect(parsePresenterReply(`${good}}\n]`)?.layout).toEqual([card]);
    expect(parsePresenterReply('```json\n' + good + '\n```')?.layout).toEqual([card]);
  });

  it.each([
    ['an empty reply', ''],
    ['whitespace', '  \n\n '],
    ['a reply cut off mid-object', good.slice(0, -10)],
    ['broken JSON', '{"summary":"Hi","layout":[1 2]}'],
    ['no summary', '{"layout":[]}'],
    ['a layout left outside the object', '{"summary":"Hi"},"layout":[]}'],
  ])('rejects %s', (_, text) => {
    expect(parsePresenterReply(text)).toBeNull();
  });
});

describe('salvageSummary', () => {
  it('recovers the summary from a broken reply', () => {
    expect(salvageSummary('{"summary":"Line one\\n\\"two\\"","layout":[{')).toBe('Line one\n"two"');
  });

  it('returns null when there is none', () => {
    expect(salvageSummary('')).toBeNull();
    expect(salvageSummary('{"summary":"cut off')).toBeNull();
  });
});
