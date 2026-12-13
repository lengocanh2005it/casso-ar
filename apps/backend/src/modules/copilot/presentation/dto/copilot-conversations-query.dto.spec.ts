import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CopilotConversationsQueryDto } from './copilot-conversations-query.dto';

describe('CopilotConversationsQueryDto', () => {
  it('defaults pagination and accepts a search term', async () => {
    const dto = plainToInstance(CopilotConversationsQueryDto, {
      search: 'công nợ',
    });

    await expect(validate(dto)).resolves.toHaveLength(0);
    expect(dto).toMatchObject({ page: 1, limit: 20, search: 'công nợ' });
  });

  it('trims the search term so a blank one is no filter', async () => {
    const dto = plainToInstance(CopilotConversationsQueryDto, {
      search: '   ',
    });

    expect(dto.search).toBe('');
  });

  it('rejects a search term past the max length', async () => {
    const dto = plainToInstance(CopilotConversationsQueryDto, {
      search: 'x'.repeat(101),
    });

    await expect(validate(dto)).resolves.not.toHaveLength(0);
  });
});
