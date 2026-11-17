import { fireEvent, render } from '@testing-library/react-native';
import { Artwork } from '../ui/Artwork';

test('artwork retries the supplied fallback then stops, and a changed source resets the error', () => {
  const props = { style: { width: 220, height: 220 }, backgroundColor: '#ddd', testID: 'art' };
  const ui = render(<Artwork {...props} uri="cdn://art.jpg" fallbackUri="cdn://fallback.jpg" />);
  expect(ui.getByTestId('art-image').props.resizeMode).toBe('contain');
  fireEvent(ui.getByTestId('art-image'), 'error', {});
  expect(ui.getByTestId('art-image').props.source.uri).toBe('cdn://fallback.jpg');
  fireEvent(ui.getByTestId('art-image'), 'error', {});
  expect(ui.queryByTestId('art-image')).toBeNull();
  ui.rerender(<Artwork {...props} uri="cdn://new.jpg" fallbackUri="cdn://fallback.jpg" />);
  expect(ui.getByTestId('art-image').props.source.uri).toBe('cdn://new.jpg');
});
