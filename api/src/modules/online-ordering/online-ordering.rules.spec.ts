import { onlineDocketHeading } from './online-ordering.rules';

describe('onlineDocketHeading', () => {
  it('puts the guest note under the name so the kitchen sees it', () => {
    expect(onlineDocketHeading('PICKUP', 'Ada', null, 'No ice, allergic to nuts')).toBe(
      'ONLINE PICKUP - Ada\nNOTE: No ice, allergic to nuts',
    );
  });

  it('keeps the delivery area and leaves out the note line when there is none', () => {
    expect(onlineDocketHeading('DELIVERY', 'Ada', 'Gwarinpa', '  ')).toBe('ONLINE DELIVERY - Ada\nGwarinpa');
  });

  it('flattens line breaks and characters a thermal printer cannot print', () => {
    expect(onlineDocketHeading('PICKUP', 'Ada', null, 'extra\nspicy \u{1F336}')).toBe('ONLINE PICKUP - Ada\nNOTE: extra spicy ??');
  });
});
