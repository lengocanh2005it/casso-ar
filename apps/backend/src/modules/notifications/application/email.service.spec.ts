import { ReceivableStatus } from '@casso-ar/shared-types';
import { Customer } from '../../customers/domain/customer';
import { CustomerGroup } from '../../customers/domain/customer-group';
import { EmailTemplate } from '../../email-templates/domain/email-template';
import { Organization } from '../../organizations/domain/organization';
import { Receivable } from '../../receivables/domain/receivable';
import { EmailService } from './email.service';

describe('EmailService', () => {
  it('delegates reminder delivery recovery to the email queue', async () => {
    const queue = {
      recoverReminderDelivery: jest.fn().mockResolvedValue('RETRIED'),
    };
    const service = new EmailService(
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      queue as any,
      {} as any,
      {} as any,
    );

    await expect(service.recoverReminderDelivery('exec-1')).resolves.toBe(
      'RETRIED',
    );
    expect(queue.recoverReminderDelivery).toHaveBeenCalledWith('exec-1');
  });

  it('renders a reminder from tenant-scoped data and enqueues it with retry settings', async () => {
    const receivable = new Receivable({
      id: 'rec-1',
      organizationId: 'org-1',
      customerId: 'cust-1',
      invoiceId: 'inv-1',
      originalAmount: 30_000_000,
      paidAmount: 10_000_000,
      dueDate: new Date('2026-08-01'),
      status: ReceivableStatus.PARTIALLY_PAID,
      salesRepresentativeId: 'user-1',
      createdAt: new Date('2026-07-01'),
      closedAt: null,
      version: 1,
    });
    const customer: Customer = {
      id: 'cust-1',
      organizationId: 'org-1',
      name: 'Company B',
      taxCode: '0312345678',
      email: 'ap@congtyb.vn',
      phone: '0900000000',
      defaultPaymentTermDays: 30,
      creditLimit: 0,
      priority: 1,
      customerGroup: CustomerGroup.REGULAR,
      createdAt: new Date('2026-01-01'),
    };
    const organization = new Organization({
      id: 'org-1',
      name: 'Casso AR',
      createdAt: new Date('2026-01-01'),
    });
    const template = new EmailTemplate({
      id: 'tpl-1',
      organizationId: 'org-1',
      name: 'Overdue reminder',
      subject: 'Invoice {{invoiceNumber}} — {{organizationName}}',
      bodyHtml: '<p>{{customerName}}, outstanding {{remainingAmount}}</p>',
      reminderStage: null,
      isDefault: false,
      createdAt: new Date('2026-01-01'),
      updatedAt: new Date('2026-01-01'),
      version: 1,
    });
    const queue = { add: jest.fn().mockResolvedValue(undefined) };
    const deps = {
      templateRepo: { findById: jest.fn().mockResolvedValue(template) },
      receivableRepo: { findById: jest.fn().mockResolvedValue(receivable) },
      customerRepo: { findById: jest.fn().mockResolvedValue(customer) },
      organizationRepo: { findById: jest.fn().mockResolvedValue(organization) },
      invoiceRepo: {
        findById: jest.fn().mockResolvedValue({ invoiceNumber: 'INV-1' }),
      },
      membershipRepo: {
        findOwnerByOrganization: jest
          .fn()
          .mockResolvedValue({ userId: 'owner-1' }),
      },
      userRepo: {
        findById: jest.fn().mockResolvedValue({ email: 'owner@congtyb.vn' }),
      },
      bankConnectionRepo: {
        findPrimaryActiveByOrganization: jest.fn().mockResolvedValue({
          accountNumber: '007100001234567',
          bankName: 'Vietcombank',
          accountHolderName: 'CONG TY AN TAM',
        }),
      },
      queue,
      tenantContext: { getOrganizationId: jest.fn().mockReturnValue('org-1') },
      renderUseCase: {
        render: jest.fn().mockReturnValue({
          subject: 'Invoice INV-1 — Casso AR',
          bodyHtml: '<p>Company B, outstanding 20000000</p>',
          text: 'Company B, outstanding 20000000',
        }),
      },
    };

    const service = new EmailService(
      deps.templateRepo as any,
      { findAllByTemplateId: jest.fn().mockResolvedValue([]) } as any,
      deps.receivableRepo as any,
      deps.customerRepo as any,
      deps.organizationRepo as any,
      deps.invoiceRepo as any,
      deps.membershipRepo as any,
      deps.userRepo as any,
      deps.bankConnectionRepo as any,
      queue as any,
      deps.tenantContext as any,
      deps.renderUseCase as any,
    );

    await service.sendReminderEmail({
      receivableId: 'rec-1',
      templateId: 'tpl-1',
      reminderExecutionId: 'exec-1',
      minIntervalDays: 7,
    });

    // The payer needs somewhere to send the money; the primary active
    // connection supplies it.
    expect(
      deps.bankConnectionRepo.findPrimaryActiveByOrganization,
    ).toHaveBeenCalledWith('org-1');
    expect(deps.renderUseCase.render).toHaveBeenCalledWith(
      template,
      expect.objectContaining({
        bankAccount: 'Vietcombank · 007100001234567',
        // The holder on the bank account wins over the organization's
        // display name: the payer verifies the beneficiary before sending.
        bankAccountHolder: 'CONG TY AN TAM',
        // The owner can be reached at the address already used as reply-to.
        contactEmail: 'owner@congtyb.vn',
        // Raw ISO: the renderer formats it for the reader.
        dueDate: '2026-08-01',
      }),
    );

    expect(queue.add).toHaveBeenCalledWith(
      'send-reminder-email',
      expect.objectContaining({
        reminderExecutionId: 'exec-1',
        minIntervalDays: 7,
        organizationId: 'org-1',
        to: 'ap@congtyb.vn',
        replyTo: 'owner@congtyb.vn',
        subject: 'Invoice INV-1 — Casso AR',
        // The queue carries the text part too, not only the HTML.
        text: expect.any(String),
      }),
      {
        jobId: 'exec-1',
        attempts: 3,
        backoff: { type: 'exponential', delay: 5000 },
      },
    );
  });
});
