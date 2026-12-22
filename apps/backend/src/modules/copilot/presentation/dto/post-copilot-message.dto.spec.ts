import { validate } from 'class-validator';
import { CreateGuidedDraftDto } from './guided-reminder.dto';
import { PostCopilotMessageDto } from './post-copilot-message.dto';

describe('PostCopilotMessageDto', () => {
  it('rejects content longer than 10000 characters', async () => {
    const dto = Object.assign(new PostCopilotMessageDto(), {
      content: 'x'.repeat(10_001),
    });

    await expect(validate(dto)).resolves.not.toHaveLength(0);
  });

  it.each([
    [undefined, 0],
    [[], 0],
    [['tone', 'language'], 0],
    [['tone', 'tone'], 1],
    [['role'], 1],
    ['tone', 1],
  ])('validates organizationDefaultFields %j', async (fields, errors) => {
    const base = { organizationDefaultFields: fields };
    const message = Object.assign(new PostCopilotMessageDto(), {
      content: 'x',
      ...base,
    });
    const id = '6f1f3a52-0b0f-4c39-9a0b-2f8f5f8f1a01';
    const guided = Object.assign(new CreateGuidedDraftDto(), {
      flowId: id,
      customerId: id,
      receivableId: id,
      ...base,
    });
    await expect(validate(message)).resolves.toHaveLength(errors);
    await expect(validate(guided)).resolves.toHaveLength(errors);
  });
});
