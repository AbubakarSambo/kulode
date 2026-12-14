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

describe('isShownOnline', () => {
  const { isShownOnline } = jest.requireActual('./online-ordering.rules');
  const cat = (showOnline: boolean, isActive = true) => ({ category: { showOnline, isActive } });

  it('shows a dish with no category, or in any category that is online', () => {
    expect(isShownOnline([])).toBe(true);
    expect(isShownOnline([cat(false), cat(true)])).toBe(true);
  });

  it('hides a dish whose categories are all hidden, even after one is deleted', () => {
    expect(isShownOnline([cat(false)])).toBe(false);
    expect(isShownOnline([cat(false, false)])).toBe(false);
    expect(isShownOnline([cat(false), cat(true, false)])).toBe(false);
  });

  it('keeps showing a dish whose ordinary category was deleted', () => {
    expect(isShownOnline([cat(true, false)])).toBe(true);
  });
});
