import { expect, it, vi } from 'vitest';
import { answerConfirmation, confirmAction, confirmThen, currentConfirmation, subscribeConfirmation } from './confirm';

const remove = { title: 'Excluir?', action: 'Excluir', danger: true };

it('resolves with the answer and closes the question', async () => {
  const seen = vi.fn();
  const stop = subscribeConfirmation(seen);
  const answer = confirmAction(remove);
  expect(currentConfirmation()).toEqual(remove);
  answerConfirmation(currentConfirmation(), true);
  expect(await answer).toBe(true);
  expect(currentConfirmation()).toBeNull();
  expect(seen).toHaveBeenCalledTimes(2);
  stop();
});

it('cancels the open question when another one arrives, and ignores a late answer to it', async () => {
  const first = confirmAction(remove);
  const stale = currentConfirmation();
  const second = confirmAction(remove);
  expect(await first).toBe(false);
  answerConfirmation(stale, true);
  expect(currentConfirmation()).toEqual(remove);
  answerConfirmation(currentConfirmation(), false);
  expect(await second).toBe(false);
});

it('runs the action only when accepted', async () => {
  const run = vi.fn();
  confirmThen(remove, run);
  answerConfirmation(currentConfirmation(), false);
  await Promise.resolve();
  expect(run).not.toHaveBeenCalled();
  confirmThen(remove, run);
  answerConfirmation(currentConfirmation(), true);
  await vi.waitFor(() => { expect(run).toHaveBeenCalledOnce(); });
});
