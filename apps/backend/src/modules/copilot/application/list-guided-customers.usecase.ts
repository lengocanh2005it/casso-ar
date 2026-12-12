import { Inject, Injectable } from '@nestjs/common';
import { AppError } from '../../../common/errors/app-error';
import { ErrorCode } from '../../../common/errors/error-code';
import { TenantContextService } from '../../../common/tenancy/tenant-context';
import { Role } from '../../organizations/domain/membership';
import {
  GUIDED_REMINDER_REPOSITORY,
  type GuidedReminderCustomer,
  type GuidedReminderPage,
  type IGuidedReminderRepository,
} from './guided-reminder-repository.port';

export interface ListGuidedCustomersInput {
  search?: string;
  page: number;
  limit: number;
}

@Injectable()
export class ListGuidedCustomersUseCase {
  constructor(
    @Inject(GUIDED_REMINDER_REPOSITORY)
    private readonly guidedReminderRepo: IGuidedReminderRepository,
    private readonly tenantContext: TenantContextService,
  ) {}

  async execute(
    input: ListGuidedCustomersInput,
  ): Promise<GuidedReminderPage<GuidedReminderCustomer>> {
    const user = this.tenantContext.getCurrentUser();
    if (!user) {
      throw new AppError(ErrorCode.UNAUTHORIZED, 'Yêu cầu đăng nhập.');
    }

    return this.guidedReminderRepo.listCustomers({
      organizationId: user.organizationId,
      salesRepresentativeId:
        user.role === Role.SALES_REP ? user.userId : undefined,
      search: input.search,
      page: input.page,
      limit: input.limit,
    });
  }
}
