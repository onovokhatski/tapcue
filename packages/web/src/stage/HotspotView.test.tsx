import type { Hotspot, PressEffect } from '@tapcue/shared';
import { act, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fillColor, GLOW_MIN_MS, HotspotView } from './HotspotView';

const hotspot: Hotspot = {
  id: 'h_test00',
  name: 'Test',
  x: 100,
  y: 200,
  width: 400,
  height: 200,
  shape: { type: 'rect', cornerRadius: 24 },
  style: { fill: null, border: null, opacity: 1 },
  pressEffect: 'highlight',
  action: { goTo: null, commands: [] },
};

function renderHotspot(pressEffect: PressEffect = 'highlight') {
  const onTap = vi.fn();
  const { container } = render(<HotspotView hotspot={{ ...hotspot, pressEffect }} onTap={onTap} />);
  const el = container.querySelector<HTMLElement>('[data-hotspot]')!;
  return { el, onTap };
}

/** The faded group of a hotspot with this style: fill, image, text and border. */
const styleLayer = (style: Hotspot['style']) =>
  render(<HotspotView hotspot={{ ...hotspot, style }} />).container.querySelector<HTMLElement>(
    '.hotspot-style',
  )!;

const finger = (pointerId: number) => ({ pointerId, pointerType: 'touch', button: 0 });

describe('HotspotView', () => {
  describe('tap gesture (spec ACT-2)', () => {
    it('is pressed while the finger is down and taps on release, once', () => {
      const { el, onTap } = renderHotspot();
      fireEvent.pointerDown(el, finger(1));
      expect(el).toHaveAttribute('data-pressed');
      expect(onTap).not.toHaveBeenCalled(); // not on touch-down

      fireEvent.pointerUp(el, finger(1));
      expect(el).not.toHaveAttribute('data-pressed');
      expect(onTap).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 'h_test00' }));
    });

    it('cancels when the finger slides off: no tap, and a release outside does nothing', () => {
      const { el, onTap } = renderHotspot();
      fireEvent.pointerDown(el, finger(1));
      fireEvent.pointerLeave(el, finger(1));
      expect(el).not.toHaveAttribute('data-pressed');

      fireEvent.pointerUp(el, finger(1));
      expect(onTap).not.toHaveBeenCalled();
    });

    it('cancels when the browser takes the pointer over', () => {
      const { el, onTap } = renderHotspot();
      fireEvent.pointerDown(el, finger(1));
      fireEvent.pointerCancel(el, finger(1));
      fireEvent.pointerUp(el, finger(1));
      expect(el).not.toHaveAttribute('data-pressed');
      expect(onTap).not.toHaveBeenCalled();
    });

    it('does not tap when a finger that went down elsewhere is lifted here', () => {
      const { el, onTap } = renderHotspot();
      fireEvent.pointerUp(el, finger(1));
      expect(onTap).not.toHaveBeenCalled();
    });

    it('follows only the first finger: a second one neither taps nor cancels', () => {
      const { el, onTap } = renderHotspot();
      fireEvent.pointerDown(el, finger(1));
      fireEvent.pointerDown(el, finger(2));
      fireEvent.pointerLeave(el, finger(2));
      fireEvent.pointerUp(el, finger(2));
      expect(el).toHaveAttribute('data-pressed');
      expect(onTap).not.toHaveBeenCalled();

      fireEvent.pointerUp(el, finger(1));
      expect(onTap).toHaveBeenCalledTimes(1);
    });

    it('can be tapped again after a tap', () => {
      const { el, onTap } = renderHotspot();
      for (const id of [1, 2]) {
        fireEvent.pointerDown(el, finger(id));
        fireEvent.pointerUp(el, finger(id));
      }
      expect(onTap).toHaveBeenCalledTimes(2);
    });

    it('ignores the right mouse button', () => {
      const { el, onTap } = renderHotspot();
      fireEvent.pointerDown(el, { pointerId: 1, pointerType: 'mouse', button: 2 });
      fireEvent.pointerUp(el, { pointerId: 1, pointerType: 'mouse', button: 2 });
      expect(el).not.toHaveAttribute('data-pressed');
      expect(onTap).not.toHaveBeenCalled();
    });
  });

  describe('frosted backdrop (spec HS-8)', () => {
    it('blurs what lies under the hotspot, in canvas pixels, on a layer under the fill', () => {
      const layer = styleLayer({ fill: '#FFFFFF', border: null, opacity: 0.3, backdropBlur: 24 });
      const backdrop = layer.previousElementSibling as HTMLElement;
      expect(backdrop).toHaveClass('hotspot-backdrop');
      expect(backdrop.getAttribute('style')).toContain('backdrop-filter: blur(24px)');
      // Faded like the rest; outside the faded group, which would hide the page from the blur.
      expect(backdrop.style.opacity).toBe('0.3');
      expect(layer.getAttribute('style')).not.toContain('backdrop');
    });

    it('draws no blur without the field', () => {
      expect(styleLayer(hotspot.style).previousElementSibling).toBeNull();
    });
  });

  describe('text (spec HS-10)', () => {
    const text = {
      content: 'Play\nthe reel',
      size: 48,
      weight: 'bold' as const,
      color: '#FFEE00',
      align: 'right' as const,
      verticalAlign: 'bottom' as const,
      padding: 24,
    };

    it('draws the label in canvas pixels, above the image and below the border', () => {
      const { container } = render(
        <HotspotView
          hotspot={{
            ...hotspot,
            style: {
              ...hotspot.style,
              image: 'assets/a.png',
              border: { color: '#000000', width: 2 },
            },
            text,
          }}
        />,
      );
      const group = container.querySelector<HTMLElement>('.hotspot-style')!;
      expect([...group.children].map((el) => el.className)).toEqual([
        'hotspot-image',
        'hotspot-text',
        'hotspot-border',
      ]);
      const layer = group.querySelector<HTMLElement>('.hotspot-text')!;
      expect(layer.textContent).toBe('Play\nthe reel'); // line breaks kept, shown by pre-wrap
      expect(layer.style.fontSize).toBe('48px');
      expect(layer.style.fontWeight).toBe('700');
      expect(layer.style.color).toBe('#FFEE00');
      expect(layer.style.textAlign).toBe('right');
      expect(layer.style.justifyContent).toBe('flex-end');
      expect(layer.style.padding).toBe('24px');
    });

    it.each([
      ['regular', 'top', '400', 'flex-start'],
      ['medium', 'middle', '500', 'center'],
    ] as const)('maps %s and %s', (weight, verticalAlign, fontWeight, justify) => {
      const { container } = render(
        <HotspotView hotspot={{ ...hotspot, text: { ...text, weight, verticalAlign } }} />,
      );
      const layer = container.querySelector<HTMLElement>('.hotspot-text')!;
      expect(layer.style.fontWeight).toBe(fontWeight);
      expect(layer.style.justifyContent).toBe(justify);
    });

    it('draws no text layer without the field', () => {
      const { container } = render(<HotspotView hotspot={hotspot} />);
      expect(container.querySelector('.hotspot-text')).toBeNull();
    });
  });

  describe('fader (spec FD-1, FD-2)', () => {
    const fader = {
      ...hotspot,
      kind: 'fader' as const,
      pressEffect: 'none' as const,
      fader: {
        orientation: 'vertical' as const,
        min: 0,
        max: 100,
        step: 10,
        start: 20,
        value: { at: 0, as: 'i' as const },
      },
    };

    function renderFader(
      props: { faderValue?: number; orientation?: 'vertical' | 'horizontal' } = {},
    ) {
      const onValue = vi.fn<(h: Hotspot, value: number, final: boolean) => void>();
      const onTap = vi.fn();
      const settings = { ...fader.fader, orientation: props.orientation ?? 'vertical' };
      const { container } = render(
        <HotspotView
          hotspot={{ ...fader, fader: settings }}
          faderValue={props.faderValue}
          onValue={onValue}
          onTap={onTap}
        />,
      );
      const el = container.querySelector<HTMLElement>('[data-hotspot]')!;
      // On screen: 100 px wide, 200 px tall, at (0, 0).
      el.getBoundingClientRect = () =>
        ({ left: 0, top: 0, width: 100, height: 200, right: 100, bottom: 200 }) as DOMRect;
      const knob = () => el.querySelector<HTMLElement>('.fader-knob')!;
      const level = () => el.querySelector<HTMLElement>('.fader-level')!;
      return { el, onValue, onTap, knob, level };
    }

    it.each(['pop', 'glow'] as const)(
      'is dragged, so a %s effect left on it draws no light (#292)',
      (effect) => {
        const { container } = render(<HotspotView hotspot={{ ...fader, pressEffect: effect }} />);
        const el = container.querySelector<HTMLElement>('[data-hotspot]')!;
        fireEvent.pointerDown(el, finger(1));
        expect(container.querySelector('.hotspot-aura, .effect-light')).toBeNull();
        expect(el).not.toHaveAttribute('data-lit');
      },
    );

    it('draws a level and a knob at the value, from the bottom of a vertical fader', () => {
      // The 400 × 200 hotspot is a vertical fader 200 tall: the knob travels 200 - 24 px.
      const { el, knob, level } = renderFader({ faderValue: 50 });
      expect(el).toHaveAttribute('data-kind', 'fader');
      expect(knob()).toHaveAttribute('data-value', '50');
      expect(knob().style.bottom).toBe('88px');
      expect(knob().style.height).toBe('24px');
      expect(level().style.top).toBe('50%');
      expect(el.querySelector('.press-layer')).toBeNull();
    });

    it('draws from the left of a horizontal fader, and at the start value with none held', () => {
      const { knob, level } = renderFader({ orientation: 'horizontal' });
      expect(knob()).toHaveAttribute('data-value', '20');
      expect(knob().style.left).toBe(`${(400 - 24) * 0.2}px`);
      expect(level().style.right).toBe('80%');
    });

    it('reports values while dragged, each step once, then the last as final; never a tap', () => {
      const { el, onValue, onTap } = renderFader();
      fireEvent.pointerDown(el, { pointerId: 1, button: 0, clientX: 50, clientY: 100 });
      fireEvent.pointerMove(el, { pointerId: 1, clientX: 50, clientY: 98 }); // still 50
      fireEvent.pointerMove(el, { pointerId: 1, clientX: 50, clientY: 40 });
      fireEvent.pointerUp(el, { pointerId: 1, button: 0 });
      expect(onValue.mock.calls.map(([, value, final]) => [value, final])).toEqual([
        [50, false],
        [80, false],
        [80, true],
      ]);
      expect(onTap).not.toHaveBeenCalled();
    });

    it('follows only the finger that holds it, and ends with a cancel too', () => {
      const { el, onValue, knob } = renderFader({ faderValue: 0 });
      fireEvent.pointerDown(el, { pointerId: 1, button: 0, clientX: 50, clientY: 180 });
      fireEvent.pointerDown(el, { pointerId: 2, button: 0, clientX: 50, clientY: 20 });
      fireEvent.pointerMove(el, { pointerId: 2, clientX: 50, clientY: 0 });
      expect(knob()).toHaveAttribute('data-value', '10');
      fireEvent.pointerCancel(el, { pointerId: 1 });
      expect(onValue.mock.calls.map(([, value, final]) => [value, final])).toEqual([
        [10, false],
        [10, true],
      ]);
      expect(knob()).toHaveAttribute('data-value', '0'); // back to the held value
    });

    it('ignores the right mouse button', () => {
      const { el, onValue } = renderFader();
      fireEvent.pointerDown(el, { pointerId: 1, button: 2, clientX: 50, clientY: 100 });
      fireEvent.pointerUp(el, { pointerId: 1, button: 2 });
      expect(onValue).not.toHaveBeenCalled();
    });
  });

  describe('fill opacity (spec HS-4)', () => {
    it('fades only the fill, so the group stays at the hotspot opacity', () => {
      const layer = styleLayer({ fill: '#FF8000', border: null, opacity: 1, fillOpacity: 0.3 });
      expect(layer.style.backgroundColor).toBe('rgba(255, 128, 0, 0.3)');
      expect(layer.style.opacity).toBe('1');
    });

    it('keeps a solid fill as it is written', () => {
      expect(fillColor('#3A7BFF')).toBe('#3A7BFF');
      expect(fillColor('#3A7BFF', 1)).toBe('#3A7BFF');
      expect(fillColor('#0a0b0c', 0)).toBe('rgba(10, 11, 12, 0)');
    });
  });

  describe('image (spec HS-9)', () => {
    it('draws the image from the assets above the fill and below the border', () => {
      const { container } = render(
        <HotspotView
          hotspot={{
            ...hotspot,
            style: {
              fill: '#000000',
              border: { color: '#FFFFFF', width: 2 },
              opacity: 0.8,
              image: 'assets/card.png',
            },
          }}
        />,
      );
      const group = container.querySelector<HTMLElement>('.hotspot-style')!;
      expect([...group.children].map((el) => el.className)).toEqual([
        'hotspot-image',
        'hotspot-border',
      ]);
      const img = group.querySelector('img')!;
      expect(img.getAttribute('src')).toBe('/assets/card.png');
      expect(img).toHaveAttribute('alt', '');
      expect(group.style.opacity).toBe('0.8'); // the group fades as one
    });

    it('says when its image is decoded, or failed', async () => {
      const onImageReady = vi.fn();
      const { container } = render(
        <HotspotView
          hotspot={{ ...hotspot, style: { ...hotspot.style, image: 'assets/card.png' } }}
          onImageReady={onImageReady}
        />,
      );
      const img = container.querySelector('img')!;
      img.decode = () => Promise.resolve();
      fireEvent.load(img);
      await act(() => Promise.resolve());
      expect(onImageReady).toHaveBeenCalledWith('assets/card.png');
      fireEvent.error(img);
      expect(onImageReady).toHaveBeenCalledTimes(2);
    });
  });

  describe('press effects (spec HS-5)', () => {
    it.each(['highlight', 'press'] as const)('%s: a press layer in the hotspot shape', (effect) => {
      const { el } = renderHotspot(effect);
      expect(el).toHaveAttribute('data-effect', effect);
      expect(el.querySelector('.press-layer')).toBeInTheDocument();
    });

    it('none: no press layer and no ripple', () => {
      const { el } = renderHotspot('none');
      fireEvent.pointerDown(el, finger(1));
      expect(el.querySelector('.press-layer, .ripple')).toBeNull();
    });

    it('ripple: a circle centred on the touch point in canvas pixels, reaching the farthest corner', () => {
      const { el } = renderHotspot('ripple');
      // On screen the 400 × 200 hotspot is drawn at half size, at (50, 100).
      el.getBoundingClientRect = () => new DOMRect(50, 100, 200, 100);
      // Touch 25 px right, 25 px down of its top-left corner = (50, 50) in canvas pixels.
      fireEvent.pointerDown(el, { ...finger(1), clientX: 75, clientY: 125 });

      const ripple = el.querySelector<HTMLElement>('.ripple');
      expect(el.querySelector('.press-layer')).toBeNull();
      // Farthest corner (400, 200): hypot(350, 150) = 380.79…
      const radius = Math.hypot(350, 150);
      expect(parseFloat(ripple!.style.width)).toBeCloseTo(radius * 2);
      expect(parseFloat(ripple!.style.left)).toBeCloseTo(50 - radius);
      expect(parseFloat(ripple!.style.top)).toBeCloseTo(50 - radius);
    });

    it('ripple: each touch adds a circle, removed when its animation ends', () => {
      const { el } = renderHotspot('ripple');
      fireEvent.pointerDown(el, finger(1));
      fireEvent.pointerUp(el, finger(1));
      fireEvent.pointerDown(el, finger(2));
      expect(el.querySelectorAll('.ripple')).toHaveLength(2);

      fireEvent.animationEnd(el.querySelector('.ripple')!);
      expect(el.querySelectorAll('.ripple')).toHaveLength(1);
    });

    it('pop: plays after a tap, not on touch-down, and stops when its own animation ends', () => {
      const { el } = renderHotspot('pop');
      const aura = el.previousElementSibling!;
      expect(el.querySelector('.press-layer, .ripple')).toBeNull();
      fireEvent.pointerDown(el, finger(1));
      expect(el).not.toHaveAttribute('data-popping');
      fireEvent.pointerUp(el, finger(1));
      // The hotspot, and the aura beside it, pop together.
      expect(el).toHaveAttribute('data-popping');
      expect(aura).toHaveAttribute('data-popping');

      // An animation inside the hotspot ending, such as its light's, is not the pop ending.
      fireEvent.animationEnd(el.querySelector('.effect-light')!);
      expect(el).toHaveAttribute('data-popping');
      fireEvent.animationEnd(el);
      expect(el).not.toHaveAttribute('data-popping');
      expect(aura).not.toHaveAttribute('data-popping');
    });

    it('pop: a finger that slides off is not a tap and does not pop', () => {
      const { el, onTap } = renderHotspot('pop');
      fireEvent.pointerDown(el, finger(1));
      fireEvent.pointerLeave(el, finger(1));
      expect(onTap).not.toHaveBeenCalled();
      expect(el).not.toHaveAttribute('data-popping');
    });

    it.each(['pop', 'glow'] as const)(
      '%s: draws a light of its own, inside the shape and around it, seen on a hotspot with no fill (#292)',
      (effect) => {
        const { container } = render(
          <HotspotView hotspot={{ ...hotspot, shape: { type: 'ellipse' }, pressEffect: effect }} />,
        );
        const el = container.querySelector<HTMLElement>('[data-hotspot]')!;
        expect(el.querySelector('.effect-light')).toBeInTheDocument();
        const aura = container.querySelector<HTMLElement>('.hotspot-aura')!;
        // Beside the hotspot, not in it, which would clip it; before it, so drawn under it.
        expect(aura.nextElementSibling).toBe(el);
        expect(aura.style).toMatchObject({
          left: '100px',
          top: '200px',
          width: '400px',
          height: '200px',
          borderRadius: '50%',
        });
        expect(el.querySelector('.press-layer')).toBeNull();
      },
    );

    describe('glow', () => {
      afterEach(() => vi.useRealTimers());

      it('lights up on touch-down, and stays lit while pressed', () => {
        vi.useFakeTimers();
        const { el } = renderHotspot('glow');
        const aura = el.previousElementSibling!;
        expect(aura).not.toHaveAttribute('data-lit');
        fireEvent.pointerDown(el, finger(1));
        expect(aura).toHaveAttribute('data-lit');
        expect(el).toHaveAttribute('data-lit');
        act(() => void vi.advanceTimersByTime(1000));
        expect(aura).toHaveAttribute('data-lit');
        // Held past the minimum: it goes out on release.
        fireEvent.pointerUp(el, finger(1));
        expect(aura).not.toHaveAttribute('data-lit');
        expect(el).not.toHaveAttribute('data-lit');
        expect(el).not.toHaveAttribute('data-popping');
      });

      it(`stays lit for ${GLOW_MIN_MS} ms after a tap however quick, so it is seen`, () => {
        vi.useFakeTimers();
        expect(GLOW_MIN_MS).toBe(150);
        const { el } = renderHotspot('glow');
        const aura = el.previousElementSibling!;
        fireEvent.pointerDown(el, finger(1));
        fireEvent.pointerUp(el, finger(1));
        expect(aura).toHaveAttribute('data-lit');
        act(() => void vi.advanceTimersByTime(149));
        expect(aura).toHaveAttribute('data-lit');
        act(() => void vi.advanceTimersByTime(1));
        expect(aura).not.toHaveAttribute('data-lit');
      });
    });

    it.each(['none', 'highlight', 'press', 'ripple'] as const)(
      '%s: neither lights nor pops',
      (effect) => {
        const { el } = renderHotspot(effect);
        fireEvent.pointerDown(el, finger(1));
        expect(el).not.toHaveAttribute('data-lit');
        fireEvent.pointerUp(el, finger(1));
        expect(el).not.toHaveAttribute('data-popping');
        expect(el.parentElement!.querySelector('.hotspot-aura')).toBeNull();
        expect(el.querySelector('.effect-light')).toBeNull();
      },
    );
  });
});
