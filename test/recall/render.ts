import assert from 'node:assert/strict';
import {test} from 'node:test';

import type {Theme} from '@earendil-works/pi-coding-agent';

import {renderCall, renderResult} from '../../app/recall/render.ts';

const theme = {fg: (_: string, s: string) => s, bold: (s: string) => s} as Theme;

for (const [args, label, expanded] of [
  [{range: [1, 3]}, '#1–#3', false],
  [{expand: [2, 4]}, '#2, #4', true],
  [{query: 'abc'}, '"abc"'],
  [{query: '#1:file'}, '#1:file'],
] as const) {
  test(`labels the recall call ${label}`, () => {
    const ctx = {expanded: false, isError: false} as Parameters<typeof renderCall>[2];

    assert.equal(
      renderCall({...args} as Parameters<typeof renderCall>[0], theme, {
        ...ctx,
        expanded: expanded ?? true,
      })
        .render(60)
        .join('')
        .trim(),
      `recall ${label}`,
    );
  });
}

test('keeps the ellipsis in the accent color of a shortened recall query', t => {
  t.mock.method(theme, 'fg', (color: string, value: string) =>
    color === 'accent' ? `[${value}]` : value,
  );

  const ctx = {expanded: false} as Parameters<typeof renderCall>[2];

  const call = renderCall({query: 'x'.repeat(120)}, theme, ctx);

  assert.equal(call.render(150).join('').trim(), `recall ["${'x'.repeat(98)}…]`);
});

test('removes terminal escapes from expanded output', () => {
  const ctx = {expanded: false, isError: false} as Parameters<typeof renderCall>[2];

  const data = {
    content: [
      {type: 'text' as const, text: '\u001B[31mhello'},
      {type: 'image' as const, data: '', mimeType: 'image/png'},
    ],
    details: {status: '1 match'},
  };

  assert.equal(
    renderResult(data, {expanded: true, isPartial: false}, theme, ctx).render(60).join('').trim(),
    'hello',
  );
});

for (const [expanded, isPartial, expected] of [
  [false, true, '…'],
  [false, false, '1 match'],
  [true, false, 'hello'],
] as const) {
  test(`renders ${expected} for expanded=${expanded}, partial=${isPartial}`, () => {
    const ctx = {expanded: false, isError: false} as Parameters<typeof renderCall>[2];

    const data = {
      content: [
        {type: 'text' as const, text: '\u001B[31mhello'},
        {type: 'image' as const, data: '', mimeType: 'image/png'},
      ],
      details: {status: '1 match'},
    };

    const rendered = renderResult(data, {expanded, isPartial}, theme, {...ctx, isError: expanded});
    assert.equal(rendered.render(60).join('').trim(), expected);
  });
}
