import * as Sentry from '@sentry/nestjs';
import { AiService } from './ai.service';

jest.mock('@sentry/nestjs', () => ({ captureMessage: jest.fn() }));

describe('AiService presenter retries', () => {
  const good = JSON.stringify({ summary: 'Sales are up.', layout: [] });

  function run(...replies: string[]) {
    const create = jest.fn();
    for (const content of replies) create.mockResolvedValueOnce({ choices: [{ message: { content } }] });
    const service: any = new (AiService as any)();
    service._client = { chat: { completions: { create } } };
    jest.spyOn(service.logger, 'warn').mockImplementation(() => {});
    jest.spyOn(service.logger, 'error').mockImplementation(() => {});
    return { create, reply: service.getPresenterReply([]) };
  }

  beforeEach(() => jest.clearAllMocks());

  it('tries again after an empty reply', async () => {
    const { create, reply } = run('', good);
    await expect(reply).resolves.toEqual({ summary: 'Sales are up.', layout: [] });
    expect(create).toHaveBeenCalledTimes(2);
    expect(Sentry.captureMessage).not.toHaveBeenCalled();
  });

  it('after three bad replies, keeps a recovered summary and reports it', async () => {
    const { create, reply } = run('{"summary":"Partial","layout":[', '', '');
    await expect(reply).resolves.toEqual({ summary: 'Partial', layout: null });
    expect(create).toHaveBeenCalledTimes(3);
    expect(Sentry.captureMessage).toHaveBeenCalledTimes(1);
  });

  it('apologises when nothing can be recovered', async () => {
    const { reply } = run('', '', '');
    await expect(reply).resolves.toMatchObject({ summary: expect.stringContaining('Sorry'), layout: null });
  });
});
